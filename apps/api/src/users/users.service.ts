/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { requireTenantId } from '../common/tenant.util';
import { parsePagination } from '../common/pagination.util';
import { ROLE_RANKS, isPlatformOwner, ALL_ROLES, UserRole } from '../auth/roles';
import {
  isTenantAdminRole,
  normalizeRole,
  getDefaultHomePageForRole,
  normalizeCompanyPageKey,
  sanitizeCompanyPageKeys,
  ROLE_NORMALIZATION_MAP,
} from '../common/roles-permissions';
import { getEffectivePagesForUser, getLegacyPagesForRole, invalidateUserAccessCache } from '../auth/effective-page-access';
import { ALL_COMPANY_PAGE_KEYS, isPlatformPageKey, isValidCompanyPageKey } from '../auth/page-registry';
import { runUserPageAccessMigration } from '../auth/migration-helper';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { decryptAtRest } from '../common/encryption.util';
import { verifyTotpToken } from '../common/totp.util';
import { PRODUCT_NAME } from '../common/brand';

export { CreateUserDto, UpdateUserDto };

export const ADMIN_PAGES = [
  'users',
  'teams',
  'access_templates',
  'audit_logs',
  'branding',
  'mail_settings',
];

export function generateSecurePassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*';
  const all = upper + lower + digits + special;

  let pass = '';
  pass += upper[crypto.randomInt(0, upper.length)];
  pass += lower[crypto.randomInt(0, lower.length)];
  pass += digits[crypto.randomInt(0, digits.length)];
  pass += special[crypto.randomInt(0, special.length)];

  for (let i = pass.length; i < length; i++) {
    pass += all[crypto.randomInt(0, all.length)];
  }

  const arr = pass.split('');
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.join('');
}

const ROLE_CODE_MAP: Record<string, string> = {
  platform_super_admin: 'PSA',
  platform_admin: 'PSA',
  tenant_admin: 'ADM',
  administrator: 'ADM',
  admin: 'ADM',
  sub_administrator: 'SUB',
  sub_admin: 'SUB',
  project_manager: 'PM',
  developer_lead: 'LEAD',
  store_inventory_manager: 'STM',
  store_manager: 'STM',
  finance_specialist: 'FIN',
  finance: 'FIN',
  accountant: 'ACC',
  sales_representative: 'EMP',
  employee: 'EMP',
  developer: 'DEV',
};

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private auditService: AuditService,
  ) {}

  generateTempPassword(): string {
    return generateSecurePassword(14);
  }

  async generateEmployeeCode(tenantId: string | null, role: string, tx?: any): Promise<string> {
    const db = tx || this.prisma;
    if (role === 'platform_super_admin') {
      const users = await db.user.findMany({
        where: { role: 'platform_super_admin' },
        select: { employeeCode: true },
      });
      let maxSeq = 0;
      for (const u of users) {
        const match = u.employeeCode.match(/PSA-(\d+)$/);
        if (match) {
          const num = parseInt(match[1], 10);
          if (!isNaN(num) && num > maxSeq) maxSeq = num;
        }
      }
      return `PSA-${String(maxSeq + 1).padStart(3, '0')}`;
    }

    const tenant = tenantId
      ? await db.tenant.findUnique({
          where: { id: tenantId },
          select: { code: true },
        })
      : null;

    const rawCode = (tenant?.code || 'DEFAULT').toUpperCase();
    const cleanTenantCode = rawCode.trim();
    const roleCode = ROLE_CODE_MAP[role] || 'EMP';
    const standardPrefix = `${cleanTenantCode}-${roleCode}`;

    const users = await db.user.findMany({
      where: {
        tenantId,
        employeeCode: { contains: `${cleanTenantCode}-${roleCode}` },
      },
      select: { employeeCode: true },
    });

    let maxSeq = 0;
    for (const u of users) {
      const match = u.employeeCode.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }

    return `${standardPrefix}-${String(maxSeq + 1).padStart(3, '0')}`;
  }

  async createUser(dto: CreateUserDto, creator: ScopedUser) {
    const emailClean = dto.email.trim().toLowerCase();
    const isPlatform = isPlatformOwner(creator);

    // Platform Super Admin Creation
    if (dto.role === 'platform_super_admin') {
      if (!isPlatform) {
        throw new ForbiddenException('Only Platform Super Admins can create platform administrators.');
      }
      const existing = await this.prisma.user.findFirst({
        where: { email: emailClean, deletedAt: null },
      });
      if (existing) {
        throw new BadRequestException(`A user with email "${emailClean}" already exists.`);
      }

      const tempPassword = generateSecurePassword(14);
      const passwordHash = await bcrypt.hash(tempPassword, 10);

      let newUser: any = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const employeeCode = await this.generateEmployeeCode(null, 'platform_super_admin');
          newUser = await this.prisma.user.create({
            data: {
              tenantId: null,
              employeeCode,
              name: dto.name.trim(),
              email: emailClean,
              phone: dto.phone?.trim() || null,
              passwordHash,
              role: 'platform_super_admin',
              isActive: true,
              mustResetPassword: true,
              createdById: creator.id,
            },
            select: {
              id: true,
              tenantId: true,
              employeeCode: true,
              name: true,
              email: true,
              phone: true,
              role: true,
              isActive: true,
              mustResetPassword: true,
              lastLoginAt: true,
              createdAt: true,
            },
          });
          break;
        } catch (err: any) {
          if (err.code === 'P2002' && attempt < 4) continue;
          throw err;
        }
      }

      return {
        user: newUser,
        tempPassword,
        message: 'Platform administrator account created successfully.',
      };
    }

    // Role Hierarchy Check
    const creatorRank = ROLE_RANKS[creator.role] || 0;
    const targetRank = ROLE_RANKS[dto.role] || 0;
    const isCompanyAdmin = creator.role === 'administrator' || creator.role === 'tenant_admin' || creator.role === 'admin';

    if (!isPlatform) {
      if ((dto.role as string) === 'platform_super_admin' || dto.role === 'platform_admin') {
        throw new ForbiddenException('Only Platform Super Admins can create platform administrators.');
      }
      if (isCompanyAdmin) {
        if (targetRank > creatorRank) {
          throw new ForbiddenException(`You cannot create a user with a higher role rank than your own.`);
        }
      } else {
        if (targetRank >= creatorRank) {
          throw new ForbiddenException(
            `You cannot create a user with role "${dto.role}". Your role must be strictly higher in rank.`,
          );
        }
      }
    }

    const tenantId = requireTenantId(creator);

    // License user limit check
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { maxUsers: true, name: true, code: true },
    });
    const currentUsersCount = await this.prisma.user.count({
      where: { tenantId, deletedAt: null },
    });

    if (tenant && currentUsersCount >= tenant.maxUsers) {
      throw new BadRequestException(
        `Company user license limit reached (${tenant.maxUsers} users). Upgrade plan to add more members.`,
      );
    }

    // Email uniqueness within tenant
    const existing = await this.prisma.user.findFirst({
      where: { tenantId, email: emailClean, deletedAt: null },
    });
    if (existing) {
      throw new BadRequestException(`A user with email "${emailClean}" already exists in this company.`);
    }

    // Verify teamId and warehouseId belong to same tenant
    if (dto.teamId) {
      const team = await this.prisma.team.findFirst({
        where: { id: dto.teamId, tenantId },
      });
      if (!team) {
        throw new BadRequestException('The selected team does not exist or does not belong to your organization.');
      }
    }

    if (dto.warehouseId) {
      const wh = await this.prisma.warehouse.findFirst({
        where: { id: dto.warehouseId, tenantId, deletedAt: null },
      });
      if (!wh) {
        throw new BadRequestException('The selected warehouse does not exist or does not belong to your organization.');
      }
    }

    let pagesToAssign: string[];
    if (dto.pages !== undefined && Array.isArray(dto.pages)) {
      pagesToAssign = dto.pages.filter((p) => isValidCompanyPageKey(p));
    } else {
      pagesToAssign = getLegacyPagesForRole(dto.role);
    }

    if (dto.homePage && !pagesToAssign.includes(dto.homePage)) {
      throw new BadRequestException(
        `Default landing page "${dto.homePage}" is not included in the granted pages list: ${pagesToAssign.join(', ')}`,
      );
    }

    let homePageToAssign: string | null = null;
    if (dto.homePage && pagesToAssign.includes(dto.homePage)) {
      homePageToAssign = dto.homePage;
    } else if (pagesToAssign.length > 0) {
      homePageToAssign = pagesToAssign[0];
    }

    const tempPassword = generateSecurePassword(14);
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    let newUser: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const employeeCode = await this.generateEmployeeCode(tenantId, dto.role);
        newUser = await this.prisma.$transaction(async (tx) => {
          const created = await tx.user.create({
            data: {
              tenantId,
              employeeCode,
              name: dto.name.trim(),
              email: emailClean,
              phone: dto.phone?.trim() || null,
              passwordHash,
              role: dto.role,
              teamId: dto.teamId || null,
              warehouseId: dto.warehouseId || null,
              isActive: true,
              mustResetPassword: true,
              createdById: creator.id,
            },
            select: {
              id: true,
              tenantId: true,
              employeeCode: true,
              name: true,
              email: true,
              phone: true,
              role: true,
              teamId: true,
              teamRef: { select: { id: true, name: true, allowedPages: true } },
              warehouseId: true,
              isActive: true,
              mustResetPassword: true,
              lastLoginAt: true,
              createdAt: true,
            },
          });

          await tx.userPageAccess.create({
            data: {
              userId: created.id,
              tenantId,
              pages: JSON.stringify({ pages: pagesToAssign, homePage: homePageToAssign }),
            },
          });

          await tx.auditLog.create({
            data: {
              tenantId,
              actorId: creator.id,
              actorName: creator.employeeCode || creator.id,
              action: 'USER_CREATE_WITH_ACCESS',
              entityName: 'User',
              entityId: created.id,
              afterState: JSON.stringify({
                employeeCode: created.employeeCode,
                email: created.email,
                role: created.role,
                pages: pagesToAssign,
                homePage: homePageToAssign,
              }),
            },
          });

          return created;
        });
        break;
      } catch (err: any) {
        if (err.code === 'P2002' && attempt < 4) continue;
        throw err;
      }
    }

    let emailSent = false;
    let emailError: string | undefined = undefined;
    let mailInfo: { status: string; reason: string | null; provider: string } = {
      status: 'failed',
      reason: null,
      provider: this.notificationsService.getMailProvider(),
    };

    try {
      const branding = await this.notificationsService.getBranding(tenantId);
      const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
      const loginUrl = `${frontendUrl}/login?company=${encodeURIComponent(tenant?.code || '')}&identifier=${encodeURIComponent(newUser.employeeCode)}`;
      const mailRes = await this.notificationsService.sendEmail({
        tenantId,
        to: newUser.email,
        subject: `Welcome to ${branding.companyDisplayName} - Your Login Credentials [${newUser.employeeCode}]`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 540px; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
            <h2 style="color: #0f172a; margin-top: 0;">Welcome to ${branding.companyDisplayName}</h2>
            <p style="color: #475569;">Hello <strong>${newUser.name}</strong>,</p>
            <p style="color: #475569;">Your company workspace account has been created. Below are your login credentials:</p>
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                  <td style="padding: 6px 0; color: #64748b; width: 140px; font-weight: 600;">Company Code:</td>
                  <td style="padding: 6px 0; color: #0f172a; font-weight: 700; font-family: monospace;">${tenant?.code || 'DEFAULT'}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Username / ID:</td>
                  <td style="padding: 6px 0; color: #2563eb; font-weight: 700; font-family: monospace;">${newUser.employeeCode}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Login Email:</td>
                  <td style="padding: 6px 0; color: #0f172a; font-weight: 600;">${newUser.email}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Temporary Password:</td>
                  <td style="padding: 6px 0; color: #b91c1c; font-weight: 700; font-family: monospace;">${tempPassword}</td>
                </tr>
              </table>
            </div>
            <div style="text-align: center; margin: 24px 0 16px;">
              <a href="${loginUrl}" style="background-color: #2563eb; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 14px; display: inline-block;">Log In to Your Account</a>
            </div>
            <p style="font-size: 12px; color: #64748b; margin-top: 12px;">Direct login link: <a href="${loginUrl}" style="color: #2563eb; word-break: break-all;">${loginUrl}</a></p>
            <p style="font-size: 12px; color: #94a3b8; border-top: 1px solid #f1f5f9; padding-top: 12px; margin-top: 16px;"><em>For security, you will be prompted to choose a new password upon first login.</em></p>
          </div>
        `,
        text: `Hello ${newUser.name},\n\nYour account has been created at ${branding.companyDisplayName}:\n\nCompany Code: ${tenant?.code || 'DEFAULT'}\nUsername: ${newUser.employeeCode}\nEmail: ${newUser.email}\nTemporary Password: ${tempPassword}\n\nLog in here: ${loginUrl}\n\nPlease set your password upon first login.`,
        relatedEntityType: 'user',
        relatedEntityId: newUser.id,
        purpose: 'user_invite',
        throwOnError: false,
      });
      mailInfo = {
        status: mailRes.status,
        reason: mailRes.reason,
        provider: mailRes.provider,
      };
      emailSent = mailRes.status === 'sent';
      if (!emailSent) {
        emailError = mailRes.error || `Email delivery failed (${mailRes.reason || mailRes.status})`;
      }
    } catch (emailErr: any) {
      emailError = emailErr.message || 'Email delivery failed';
      mailInfo.status = 'failed';
      mailInfo.reason = emailErr.message || 'unexpected_error';
      this.logger.warn(`Could not dispatch welcome email for ${newUser.employeeCode}: ${emailError}`);
    }

    await this.auditService.log({
      tenantId,
      actorId: creator.id,
      actorName: creator.employeeCode,
      action: 'CREATE',
      entityName: 'User',
      entityId: newUser.id,
      afterState: { employeeCode: newUser.employeeCode, email: newUser.email, role: newUser.role },
    });

    return {
      user: {
        ...newUser,
        pages: pagesToAssign,
        homePage: homePageToAssign,
        effectivePages: pagesToAssign,
      },
      tempPassword,
      emailSent,
      emailError,
      mail: {
        status: emailSent ? 'sent' : (mailInfo.status || 'failed'),
        reason: mailInfo.reason,
        provider: mailInfo.provider,
      },
      message: emailSent
        ? `User ${newUser.name} [${newUser.employeeCode}] created successfully. Credentials emailed to ${newUser.email}.`
        : `User ${newUser.name} [${newUser.employeeCode}] created, but email delivery failed (${emailError}). Please copy the temporary password below manually.`,
    };
  }

  async findAll(creator: ScopedUser, query?: { search?: string; role?: string; isActive?: string; tenantId?: string; page?: number; limit?: number }) {
    const isPlatform = isPlatformOwner(creator);
    const where: any = { deletedAt: null };

    if (!isPlatform) {
      where.tenantId = requireTenantId(creator);
    } else {
      if (query?.tenantId) {
        where.tenantId = query.tenantId;
      }
      if (query?.role === 'platform_super_admin') {
        where.role = 'platform_super_admin';
      }
    }

    if (query?.search) {
      where.AND = [
        {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
            { employeeCode: { contains: query.search, mode: 'insensitive' } },
            { phone: { contains: query.search, mode: 'insensitive' } },
          ],
        },
      ];
    }

    if (query?.role) {
      // A role filter matches every stored code for that role (e.g. administrator also finds admin / tenant_admin).
      const canonical = ROLE_NORMALIZATION_MAP[String(query.role).trim().toLowerCase()];
      if (canonical) {
        const codes = Object.keys(ROLE_NORMALIZATION_MAP).filter((code) => ROLE_NORMALIZATION_MAP[code] === canonical);
        where.role = { in: Array.from(new Set([canonical, query.role, ...codes])) };
      } else {
        where.role = query.role;
      }
    }

    if (query?.isActive !== undefined && query?.isActive !== '') {
      where.isActive = query.isActive === 'true';
    }

    const { page, limit, skip, take } = parsePagination(query, 50, 100);

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          tenantId: true,
          employeeCode: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          teamId: true,
          teamRef: { select: { id: true, name: true, allowedPages: true } },
          warehouseId: true,
          isActive: true,
          mustResetPassword: true,
          lastLoginAt: true,
          createdAt: true,
          createdBy: {
            select: {
              id: true,
              name: true,
              employeeCode: true,
            },
          },
          tenant: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
          twoFactor: {
            select: {
              enabledAt: true,
              method: true,
            },
          },
          pageAccess: {
            select: {
              pages: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const mappedItems = items.map((u: any) => {
      let pagesCount = 0;
      let configuredPages: string[] = [];
      let homePage: string | null = null;

      if (isTenantAdminRole(u.role)) {
        pagesCount = ALL_COMPANY_PAGE_KEYS.length;
        configuredPages = [...ALL_COMPANY_PAGE_KEYS];
        homePage = 'dashboard';
      } else if (u.pageAccess?.pages) {
        try {
          const parsed = JSON.parse(u.pageAccess.pages);
          const rawPages = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' && Array.isArray(parsed.pages) ? parsed.pages : []);
          configuredPages = sanitizeCompanyPageKeys(rawPages);
          if (!configuredPages.includes('daily_activities')) configuredPages.push('daily_activities');
          if (!configuredPages.includes('notifications')) configuredPages.push('notifications');
          homePage = (parsed && !Array.isArray(parsed) && parsed.homePage) ? normalizeCompanyPageKey(parsed.homePage) : null;
          pagesCount = configuredPages.length;
        } catch {}
      } else if (u.teamRef?.allowedPages) {
        try {
          const parsed = JSON.parse(u.teamRef.allowedPages);
          if (Array.isArray(parsed)) {
            configuredPages = sanitizeCompanyPageKeys(parsed);
            if (!configuredPages.includes('daily_activities')) configuredPages.push('daily_activities');
            if (!configuredPages.includes('notifications')) configuredPages.push('notifications');
            pagesCount = configuredPages.length;
          }
        } catch {}
      }

      return {
        ...u,
        pagesCount,
        configuredPages,
        homePage,
        hasZeroPages: pagesCount === 0,
      };
    });

    return { items: mappedItems, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  /**
   * Minimal active user list for assigning leads, tasks, and activities.
   * Returns ONLY id, name, email, role. Does not expose phone, passwords, sessions, or settings.
   */
  async getAssignees(creator: ScopedUser) {
    const tenantId = requireTenantId(creator);
    const users = await this.prisma.user.findMany({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
      orderBy: { name: 'asc' },
    });
    return users;
  }

  async findOne(id: string, creator: ScopedUser) {
    const isPlatform = isPlatformOwner(creator);
    const where: any = isPlatform
      ? { id, deletedAt: null }
      : { id, tenantId: requireTenantId(creator), deletedAt: null };

    const user = await this.prisma.user.findFirst({
      where,
      select: {
        id: true,
        tenantId: true,
        employeeCode: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        teamId: true,
        teamRef: { select: { id: true, name: true, allowedPages: true } },
        warehouseId: true,
        isActive: true,
        mustResetPassword: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateUser(id: string, dto: UpdateUserDto, modifier: ScopedUser) {
    const isPlatform = isPlatformOwner(modifier);
    const where: any = isPlatform
      ? { id, deletedAt: null }
      : { id, tenantId: requireTenantId(modifier), deletedAt: null };

    const user = await this.prisma.user.findFirst({ where });
    if (!user) throw new NotFoundException('User not found');

    // Rule: Nobody can change their own role
    if (user.id === modifier.id && dto.role && dto.role !== modifier.role) {
      throw new BadRequestException('You cannot change your own role.');
    }

    // Rule: Rank check for modifying users
    if (!isPlatform && user.id !== modifier.id) {
      const modifierRank = ROLE_RANKS[modifier.role] || 0;
      const targetRank = ROLE_RANKS[user.role] || 0;
      if (!isTenantAdminRole(modifier.role)) {
        if (targetRank >= modifierRank) {
          throw new ForbiddenException('You cannot modify a user with an equal or higher role rank.');
        }
      } else {
        if (targetRank > modifierRank || user.role === 'platform_super_admin') {
          throw new ForbiddenException('You cannot modify a platform administrator.');
        }
      }
    }

    // Role assignment hierarchy check
    if (dto.role && dto.role !== user.role) {
      const newRank = ROLE_RANKS[dto.role] || 0;
      const modifierRank = ROLE_RANKS[modifier.role] || 0;
      const isCompanyAdmin = modifier.role === 'administrator' || modifier.role === 'tenant_admin' || modifier.role === 'admin';
      if (!isPlatform) {
        if (dto.role === 'platform_super_admin' || dto.role === 'platform_admin') {
          throw new ForbiddenException('Only Platform Super Admins can assign platform roles.');
        }
        if (isCompanyAdmin) {
          if (newRank > modifierRank) {
            throw new ForbiddenException(`You do not have permission to assign role "${dto.role}".`);
          }
        } else {
          if (newRank >= modifierRank) {
            throw new ForbiddenException(`You do not have permission to assign role "${dto.role}".`);
          }
        }
      }
    }

    // Rule: The last active administrator/tenant_admin cannot be demoted, deactivated or deleted
    if ((user.role === 'tenant_admin' || user.role === 'administrator') && user.tenantId) {
      const isDemoting = dto.role && dto.role !== 'administrator' && (dto.role as string) !== 'tenant_admin';
      const isDeactivating = dto.isActive === false && user.isActive;
      if (isDemoting || isDeactivating) {
        const activeAdminsCount = await this.prisma.user.count({
          where: { tenantId: user.tenantId, role: { in: ['tenant_admin', 'administrator', 'admin'] }, isActive: true, deletedAt: null },
        });
        if (activeAdminsCount <= 1) {
          throw new BadRequestException('Cannot demote or deactivate the last active Company Administrator of this company.');
        }
      }
    }

    // Validate email if changed
    if (dto.email) {
      const cleanEmail = dto.email.trim().toLowerCase();
      if (cleanEmail !== user.email) {
        const duplicate = await this.prisma.user.findFirst({
          where: {
            tenantId: user.tenantId,
            email: cleanEmail,
            deletedAt: null,
            NOT: { id: user.id },
          },
        });
        if (duplicate) {
          throw new BadRequestException(`Email "${cleanEmail}" is already in use.`);
        }
      }
    }

    // Validate teamId and warehouseId
    const targetTenantId = user.tenantId;
    if (dto.teamId && targetTenantId) {
      const team = await this.prisma.team.findFirst({
        where: { id: dto.teamId, tenantId: targetTenantId },
      });
      if (!team) {
        throw new BadRequestException('The selected team does not belong to this organization.');
      }
    }

    if (dto.warehouseId && targetTenantId) {
      const wh = await this.prisma.warehouse.findFirst({
        where: { id: dto.warehouseId, tenantId: targetTenantId, deletedAt: null },
      });
      if (!wh) {
        throw new BadRequestException('The selected warehouse does not belong to this organization.');
      }
    }

    // Invalidate sessions if deactivated
    const deactivating = dto.isActive === false && user.isActive;

    const isPhoneChanged = dto.phone !== undefined && (dto.phone?.trim() || null) !== user.phone;
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        email: dto.email ? dto.email.trim().toLowerCase() : undefined,
        phone: dto.phone !== undefined ? (dto.phone?.trim() || null) : undefined,
        phoneVerified: isPhoneChanged ? false : undefined,
        phoneVerifiedAt: isPhoneChanged ? null : undefined,
        role: dto.role,
        teamId: dto.teamId !== undefined ? dto.teamId : undefined,
        warehouseId: dto.warehouseId !== undefined ? dto.warehouseId : undefined,
        isActive: dto.isActive !== undefined ? dto.isActive : undefined,
        tokenVersion: deactivating ? { increment: 1 } : undefined,
      },
      select: {
        id: true,
        tenantId: true,
        employeeCode: true,
        name: true,
        email: true,
        phone: true,
        phoneVerified: true,
        phoneVerifiedAt: true,
        role: true,
        teamId: true,
        teamRef: { select: { id: true, name: true, allowedPages: true } },
        warehouseId: true,
        isActive: true,
        mustResetPassword: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    if (dto.role && dto.role !== user.role && user.tenantId) {
      const defaultPages = getLegacyPagesForRole(dto.role);
      const defaultHomePage = defaultPages[0] || null;
      await this.prisma.userPageAccess.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          tenantId: user.tenantId,
          pages: JSON.stringify({ pages: defaultPages, homePage: defaultHomePage }),
        },
        update: {
          pages: JSON.stringify({ pages: defaultPages, homePage: defaultHomePage }),
        },
      });
    }

    invalidateUserAccessCache(user.id);

    await this.auditService.log({
      tenantId: user.tenantId || requireTenantId(modifier),
      actorId: modifier.id,
      actorName: modifier.employeeCode,
      action: 'UPDATE',
      entityName: 'User',
      entityId: user.id,
      afterState: dto,
    });

    return updated;
  }

  async resetCredentials(id: string, modifier: ScopedUser) {
    const user = await this.validateUserActionTarget(id, modifier);
    const isPlatform = isPlatformOwner(modifier);

    // Hierarchy check
    if (!isPlatform && user.id !== modifier.id) {
      const modifierRank = ROLE_RANKS[modifier.role] || 0;
      const targetRank = ROLE_RANKS[user.role] || 0;
      if (!isTenantAdminRole(modifier.role)) {
        if (targetRank >= modifierRank) {
          throw new ForbiddenException('You cannot reset credentials for a user with an equal or higher role rank.');
        }
      } else {
        if (targetRank > modifierRank || user.role === 'platform_super_admin') {
          throw new ForbiddenException('You cannot reset credentials for a platform administrator.');
        }
      }
    }

    const tempPassword = generateSecurePassword(14);
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    await this.prisma.user.update({
      where: { id },
      data: {
        passwordHash,
        mustResetPassword: true,
        failedLoginAttempts: 0,
        lockoutUntil: null,
        tokenVersion: { increment: 1 },
      },
    });

    // Clear AccountLockout rows
    const lockKeys: string[] = [user.email.toLowerCase(), user.employeeCode];
    if (user.tenantId) {
      lockKeys.push(`${user.email.toLowerCase()}:${user.tenantId}`);
      lockKeys.push(`${user.employeeCode}:${user.tenantId}`);
    }
    await this.prisma.accountLockout.deleteMany({
      where: { identityKey: { in: lockKeys } },
    });

    let emailSent = false;
    let emailError: string | undefined = undefined;
    let mailInfo: { status: string; reason: string | null; provider: string } = {
      status: 'failed',
      reason: null,
      provider: this.notificationsService.getMailProvider(),
    };

    // Send credentials email
    try {
      const tenant = user.tenantId
        ? await this.prisma.tenant.findUnique({
            where: { id: user.tenantId },
            select: { name: true, code: true },
          })
        : null;

      const branding = await this.notificationsService.getBranding(user.tenantId || undefined);
      const mailRes = await this.notificationsService.sendEmail({
        tenantId: user.tenantId || undefined,
        to: user.email,
        subject: `[${branding.companyDisplayName}] Your Credentials Have Been Reset`,
        html: `
          <h3>Credentials Reset</h3>
          <p>Hello ${user.name},</p>
          <p>Your password for ${branding.companyDisplayName} has been reset by an administrator.</p>
          <p><strong>Your Temporary Credentials:</strong></p>
          <ul>
            <li><strong>Company Code:</strong> <code>${tenant?.code || 'DEFAULT'}</code></li>
            <li><strong>Employee Code:</strong> <code>${user.employeeCode}</code></li>
            <li><strong>New Temporary Password:</strong> <code>${tempPassword}</code></li>
          </ul>
          <p>You will be required to change your password immediately upon login.</p>
        `,
        relatedEntityType: 'user',
        relatedEntityId: user.id,
        purpose: 'password_reset',
        throwOnError: false,
      });
      mailInfo = {
        status: mailRes.status,
        reason: mailRes.reason,
        provider: mailRes.provider,
      };
      emailSent = mailRes.status === 'sent';
      if (!emailSent) {
        emailError = mailRes.error || `Email delivery failed (${mailRes.reason || mailRes.status})`;
      }
    } catch (err: any) {
      emailError = err.message || 'Email delivery failed';
      mailInfo.status = 'failed';
      mailInfo.reason = err.message || 'unexpected_error';
      this.logger.warn(`Could not send password reset email to ${user.email}: ${emailError}`);
    }

    await this.auditService.log({
      tenantId: user.tenantId || requireTenantId(modifier),
      actorId: modifier.id,
      actorName: modifier.employeeCode,
      action: 'RESET_PASSWORD',
      entityName: 'User',
      entityId: user.id,
      afterState: { email: user.email, employeeCode: user.employeeCode },
    });

    return {
      message: emailSent
        ? `Password reset successfully for ${user.name}. Credentials sent to ${user.email}.`
        : `Password reset successfully for ${user.name}, but email delivery failed (${emailError}). Please copy the temporary password below manually.`,
      tempPassword,
      emailSent,
      emailError,
      mail: {
        status: emailSent ? 'sent' : (mailInfo.status || 'failed'),
        reason: mailInfo.reason,
        provider: mailInfo.provider,
      },
    };
  }

  async toggleActive(id: string, modifier: ScopedUser) {
    const isPlatform = isPlatformOwner(modifier);
    const where: any = isPlatform
      ? { id, deletedAt: null }
      : { id, tenantId: requireTenantId(modifier), deletedAt: null };

    const user = await this.prisma.user.findFirst({ where });
    if (!user) throw new NotFoundException('User not found');

    if (user.id === modifier.id) {
      throw new BadRequestException('You cannot deactivate your own account.');
    }

    if (!isPlatform) {
      const modifierRank = ROLE_RANKS[modifier.role] || 0;
      const targetRank = ROLE_RANKS[user.role] || 0;
      if (!isTenantAdminRole(modifier.role)) {
        if (targetRank >= modifierRank) {
          throw new ForbiddenException('You cannot change status for a user with an equal or higher role rank.');
        }
      } else {
        if (targetRank > modifierRank || user.role === 'platform_super_admin') {
          throw new ForbiddenException('You cannot change status for a platform administrator.');
        }
      }
    }

    // Last active administrator/tenant_admin check
    if (normalizeRole(user.role) === 'administrator' && user.isActive && user.tenantId) {
      const activeAdminsCount = await this.prisma.user.count({
        where: { tenantId: user.tenantId, role: { in: ['administrator', 'tenant_admin', 'admin'] }, isActive: true, deletedAt: null },
      });
      if (activeAdminsCount <= 1) {
        throw new BadRequestException('Cannot deactivate the last active Company Administrator of this company.');
      }
    }

    const nextActive = !user.isActive;
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        isActive: nextActive,
        tokenVersion: nextActive ? undefined : { increment: 1 },
      },
    });

    invalidateUserAccessCache(user.id);

    await this.auditService.log({
      tenantId: user.tenantId || requireTenantId(modifier),
      actorId: modifier.id,
      actorName: modifier.employeeCode,
      action: nextActive ? 'ACTIVATE' : 'DEACTIVATE',
      entityName: 'User',
      entityId: user.id,
      afterState: { isActive: nextActive },
    });

    return { id: updated.id, isActive: updated.isActive };
  }

  async deleteUser(id: string, modifier: ScopedUser) {
    const isPlatform = isPlatformOwner(modifier);
    const where: any = isPlatform
      ? { id, deletedAt: null }
      : { id, tenantId: requireTenantId(modifier), deletedAt: null };

    const user = await this.prisma.user.findFirst({ where });
    if (!user) throw new NotFoundException('User not found');

    if (user.id === modifier.id) {
      throw new BadRequestException('You cannot delete your own account.');
    }

    if (!isPlatform) {
      const modifierRank = ROLE_RANKS[modifier.role] || 0;
      const targetRank = ROLE_RANKS[user.role] || 0;
      if (!isTenantAdminRole(modifier.role)) {
        if (targetRank >= modifierRank) {
          throw new ForbiddenException('You cannot delete a user with an equal or higher role rank.');
        }
      } else {
        if (targetRank > modifierRank || user.role === 'platform_super_admin') {
          throw new ForbiddenException('You cannot delete a platform administrator.');
        }
      }
    }

    // Last active administrator/tenant_admin check
    if (normalizeRole(user.role) === 'administrator' && user.tenantId) {
      const activeAdminsCount = await this.prisma.user.count({
        where: { tenantId: user.tenantId, role: { in: ['administrator', 'tenant_admin', 'admin'] }, isActive: true, deletedAt: null },
      });
      if (activeAdminsCount <= 1) {
        throw new BadRequestException('Cannot delete the last active Company Administrator of this company.');
      }
    }

    await this.prisma.user.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isActive: false,
        tokenVersion: { increment: 1 },
      },
    });

    invalidateUserAccessCache(user.id);

    await this.auditService.log({
      tenantId: user.tenantId || requireTenantId(modifier),
      actorId: modifier.id,
      actorName: modifier.employeeCode,
      action: 'DELETE',
      entityName: 'User',
      entityId: user.id,
      afterState: { deletedAt: new Date() },
    });

    return { message: `User ${user.name} removed successfully.` };
  }

  async previewImportUsers(records: any[], creator: ScopedUser) {
    const isPlatform = isPlatformOwner(creator);
    const tenantId = requireTenantId(creator);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, code: true, name: true, maxUsers: true },
    });
    if (!tenant) throw new NotFoundException('Tenant not found');

    const maxUsers = tenant.maxUsers ?? 50;
    const currentUsersCount = await this.prisma.user.count({
      where: { tenantId, deletedAt: null },
    });

    const existingUsers = await this.prisma.user.findMany({
      where: { tenantId, deletedAt: null },
      select: { email: true, employeeCode: true },
    });
    const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));

    const creatorRank = ROLE_RANKS[creator.role] || 0;
    const valid: any[] = [];
    const errors: any[] = [];
    const seenBatchEmails = new Set<string>();

    const teams = await this.prisma.team.findMany({
      where: { tenantId },
      select: { id: true, name: true },
    });
    const teamMap = new Map(teams.map((t) => [t.name.toLowerCase().trim(), t.id]));

    let simulatedSeq = currentUsersCount + 1;

    for (let i = 0; i < (records || []).length; i++) {
      const row = records[i] || {};
      const rowNum = i + 1;
      const name = (row.name || row['Full Name'] || row['name'] || '').trim();
      const email = (row.email || row['Email Address'] || row['Email'] || row['email'] || '').trim().toLowerCase();
      const phone = (row.phone || row['Phone Number'] || row['Phone'] || row['phone'] || '').trim();
      const rawRole = (row.role || row['Role'] || row['role'] || 'employee').trim().toLowerCase();
      const teamName = (row.teamName || row['Team Name'] || row.team || '').trim();

      const rowErrors: string[] = [];
      if (!name) rowErrors.push('Full name is required');
      if (!email) {
        rowErrors.push('Email address is required');
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        rowErrors.push('Invalid email address format');
      } else if (existingEmails.has(email)) {
        rowErrors.push(`Email "${email}" already registered in this company`);
      } else if (seenBatchEmails.has(email)) {
        rowErrors.push(`Duplicate email "${email}" within import file`);
      }

      const validRoles = ['admin', 'sub_admin', 'employee', 'store_manager', 'project_manager'];
      let role = rawRole;
      if (!validRoles.includes(role)) {
        role = 'employee';
      }
      const targetRank = ROLE_RANKS[role] || 0;
      if (targetRank >= creatorRank && !isPlatform) {
        rowErrors.push(`Role "${role}" requires higher rank than creator`);
      }

      let teamId: string | null = null;
      if (teamName) {
        teamId = teamMap.get(teamName.toLowerCase()) || null;
      }

      if (rowErrors.length > 0) {
        errors.push({ row: rowNum, data: { name, email, phone, role, teamName }, errors: rowErrors });
      } else {
        seenBatchEmails.add(email);
        const roleShort = ROLE_CODE_MAP[role] || 'EMP';
        const rawCode = (tenant.code || 'DEFAULT').toUpperCase();
        const cleanTenant = rawCode.trim();
        const previewCode = `${cleanTenant}-${roleShort}-${String(simulatedSeq).padStart(3, '0')}`;
        simulatedSeq++;

        valid.push({
          row: rowNum,
          name,
          email,
          phone,
          role,
          teamId,
          teamName: teamName || null,
          previewCode,
        });
      }
    }

    const availableSlots = Math.max(0, maxUsers - currentUsersCount);
    const capacityExceeded = valid.length > availableSlots;

    return {
      totalRows: (records || []).length,
      validRows: valid.length,
      errorRows: errors.length,
      availableSlots,
      currentUsersCount,
      maxUsers,
      capacityExceeded,
      valid,
      errors,
    };
  }

  async commitImportUsers(records: any[], creator: ScopedUser) {
    const preview = await this.previewImportUsers(records, creator);
    if (preview.valid.length === 0) {
      throw new BadRequestException('No valid user records to import.');
    }
    if (preview.capacityExceeded) {
      throw new BadRequestException(
        `User license capacity exceeded (${preview.valid.length} users requested, ${preview.availableSlots} available). Upgrade plan to add more members.`,
      );
    }

    const tenantId = requireTenantId(creator);
    const createdUsers: any[] = [];

    for (const item of preview.valid) {
      const tempPassword = generateSecurePassword(14);
      const passwordHash = await bcrypt.hash(tempPassword, 10);
      const employeeCode = await this.generateEmployeeCode(tenantId, item.role);

      const user = await this.prisma.user.create({
        data: {
          tenantId,
          employeeCode,
          name: item.name,
          email: item.email,
          phone: item.phone || null,
          passwordHash,
          role: item.role,
          teamId: item.teamId || null,
          isActive: true,
          mustResetPassword: true,
          createdById: creator.id,
        },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          mustResetPassword: true,
          createdAt: true,
        },
      });

      const defaultPages = getLegacyPagesForRole(item.role);
      const defaultHomePage = defaultPages[0] || null;
      await this.prisma.userPageAccess.create({
        data: {
          userId: user.id,
          tenantId,
          pages: JSON.stringify({ pages: defaultPages, homePage: defaultHomePage }),
        },
      });

      createdUsers.push({
        user,
        tempPassword,
      });

      await this.auditService.log({
        tenantId,
        actorId: creator.id,
        actorName: creator.employeeCode,
        action: 'IMPORT_USER',
        entityName: 'User',
        entityId: user.id,
        afterState: { employeeCode: user.employeeCode, email: user.email, role: user.role },
      });
    }

    return {
      success: true,
      count: createdUsers.length,
      users: createdUsers,
      message: `Successfully imported ${createdUsers.length} users. Temporary credentials generated.`,
    };
  }

  // ─── Admin User Actions: Reset Code, Session Revocation & Unlock ────────────

  private async validateUserActionTarget(id: string, admin: ScopedUser) {
    const target = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: { tenant: true },
    });
    if (!target) {
      throw new NotFoundException('User not found');
    }

    if (isPlatformOwner(admin)) {
      if (target.tenantId) {
        throw new ForbiddenException('Platform administrators must manage company users through the platform portal.');
      }
    } else {
      if (target.role === 'platform_super_admin' || !target.tenantId) {
        throw new ForbiddenException('You cannot perform actions on a platform administrator.');
      }
      const adminTenantId = requireTenantId(admin);
      if (target.tenantId !== adminTenantId) {
        throw new ForbiddenException('Cannot perform administrative actions on users belonging to another company');
      }
    }

    return target;
  }

  async sendResetCode(id: string, admin: ScopedUser, clientIp?: string, userAgent?: string) {
    const user = await this.validateUserActionTarget(id, admin);
    if (!user.email) throw new BadRequestException('User does not have an email address configured.');

    const lower = user.email.trim().toLowerCase();
    const now = new Date();

    // Invalidate prior unused password_reset OTPs
    await this.prisma.otpChallenge.updateMany({
      where: { emailNormalized: lower, purpose: 'password_reset', usedAt: null },
      data: { usedAt: now },
    });

    const code = crypto.randomInt(100000, 1000000).toString();
    const challengeId = crypto.randomUUID();
    const otpSecret = process.env.OTP_SECRET || process.env.JWT_SECRET || 'crm-otp-secret-key-2026';
    const codeHash = crypto.createHmac('sha256', otpSecret + challengeId).update(code).digest('hex');

    await this.prisma.otpChallenge.create({
      data: {
        id: challengeId,
        emailNormalized: lower,
        purpose: 'password_reset',
        codeHash,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        resendAfter: new Date(Date.now() + 60 * 1000),
        requestIp: clientIp || '127.0.0.1',
        requestUserAgent: userAgent ? userAgent.substring(0, 500) : 'admin_console',
      },
    });

    if (this.notificationsService) {
      const branding = await this.notificationsService.getBranding(user.tenantId || undefined);
      this.notificationsService.sendEmail({
        tenantId: user.tenantId || undefined,
        to: lower,
        subject: `${code} is your ${branding.companyDisplayName || 'verification'} code`,
        text: `Hello ${user.name || 'User'},\n\nAn administrator has initiated a password reset for your account.\nYour verification code is: ${code}\nThis code expires in 10 minutes. Never share this code with anyone.`,
        html: `<div style="font-family: Arial, sans-serif; max-width: 520px; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #0f172a; margin-top: 0;">Password Reset Code</h2>
          <p style="color: #475569;">An administrator initiated a password reset for your account in ${branding.companyDisplayName}. Use the verification code below:</p>
          <div style="background-color: #f1f5f9; border-radius: 10px; padding: 18px; text-align: center; margin: 20px 0;">
            <span style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #2563eb; font-family: monospace;">${code}</span>
          </div>
          <p style="color: #475569; font-size: 13px;">This code expires in <strong>10 minutes</strong>. For your security, <strong>never share this code with anyone</strong>.</p>
        </div>`,
        purpose: 'password_reset_code',
        throwOnError: false,
      }).catch(() => {});
    }

    await this.auditService.log({
      tenantId: user.tenantId || requireTenantId(admin),
      actorId: admin.id,
      actorName: admin.employeeCode || admin.id,
      action: 'ADMIN_SEND_RESET_CODE',
      entityName: 'User',
      entityId: user.id,
      afterState: { targetUserId: user.id },
    });

    return {
      success: true,
      message: `Password reset verification code dispatched to ${user.email.replace(/(.{2})(.*)(@.*)/, '$1***$3')}.`,
    };
  }

  async revokeUserSessions(id: string, admin: ScopedUser) {
    const user = await this.validateUserActionTarget(id, admin);

    await this.prisma.user.update({
      where: { id },
      data: { tokenVersion: { increment: 1 } },
    });

    await this.prisma.refreshSession.updateMany({
      where: { userId: id },
      data: { isRevoked: true },
    });

    await this.auditService.log({
      tenantId: user.tenantId || requireTenantId(admin),
      actorId: admin.id,
      actorName: admin.employeeCode || admin.id,
      action: 'ADMIN_SIGN_OUT_USER',
      entityName: 'User',
      entityId: user.id,
    });

    return { success: true, message: 'All active sessions for this user have been terminated.' };
  }

  async unlockUser(id: string, admin: ScopedUser) {
    const user = await this.validateUserActionTarget(id, admin);

    await this.prisma.user.update({
      where: { id },
      data: {
        failedLoginAttempts: 0,
        lockoutUntil: null,
      },
    });

    const lockKeys: string[] = [user.email.toLowerCase(), user.employeeCode];
    if (user.tenantId) {
      lockKeys.push(`${user.email.toLowerCase()}:${user.tenantId}`);
      lockKeys.push(`${user.employeeCode}:${user.tenantId}`);
    }
    await this.prisma.accountLockout.deleteMany({
      where: { identityKey: { in: lockKeys } },
    }).catch(() => {});

    await this.auditService.log({
      tenantId: user.tenantId || requireTenantId(admin),
      actorId: admin.id,
      actorName: admin.employeeCode || admin.id,
      action: 'ADMIN_UNLOCK_USER',
      entityName: 'User',
      entityId: user.id,
    });

    return { success: true, message: 'User account has been unlocked.' };
  }

  async resetTwoFactor(
    targetUserId: string,
    actor: ScopedUser,
    clientIp?: string,
    adminPassword?: string,
    adminTotp?: string,
  ) {
    const isPlatform = isPlatformOwner(actor);

    // Step-up verification: require admin password or admin TOTP for non-platform requests
    if (!isPlatform) {
      if (!adminPassword && !adminTotp) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'ADMIN_CREDENTIAL_REQUIRED',
          message: 'Admin password or 2-step verification code required to reset 2-step verification.',
        });
      }

      const actorUser = await this.prisma.user.findUnique({
        where: { id: actor.id },
        include: { twoFactor: true },
      });
      if (!actorUser) throw new ForbiddenException('Acting admin not found.');

      let credentialVerified = false;
      if (adminTotp && actorUser.twoFactor?.secretEnc) {
        const plainSecret = decryptAtRest(actorUser.twoFactor.secretEnc);
        if (plainSecret) {
          const totpRes = verifyTotpToken(adminTotp, plainSecret, actorUser.twoFactor.lastUsedStep ?? undefined);
          if (totpRes.valid) {
            credentialVerified = true;
          }
        }
      }

      if (!credentialVerified && adminPassword && actorUser.passwordHash) {
        const passMatch = await bcrypt.compare(adminPassword, actorUser.passwordHash);
        if (passMatch) {
          credentialVerified = true;
        }
      }

      if (!credentialVerified) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'ADMIN_CREDENTIAL_REQUIRED',
          message: 'Admin password or 2-step verification code required to reset 2-step verification.',
        });
      }
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { tenant: true },
    });
    if (!targetUser) throw new NotFoundException('Target user not found');

    if (targetUser.role === 'platform_super_admin') {
      throw new ForbiddenException('Platform administrator 2-step verification cannot be reset via web console.');
    }

    if (!isPlatform && actor.tenantId !== targetUser.tenantId) {
      throw new ForbiddenException('Cannot reset 2-step verification for users in another company.');
    }

    if (!isTenantAdminRole(actor.role) && !isPlatform) {
      throw new ForbiddenException('Insufficient permissions to reset 2-step verification.');
    }

    await this.prisma.userTwoFactor.deleteMany({
      where: { userId: targetUserId },
    });

    await this.prisma.trustedDevice.deleteMany({
      where: { userId: targetUserId },
    });

    await this.prisma.refreshSession.updateMany({
      where: { userId: targetUserId },
      data: { isRevoked: true },
    });

    await this.prisma.user.update({
      where: { id: targetUserId },
      data: {
        tokenVersion: { increment: 1 },
        firstLoginAfter2FaReleaseAt: null, // resets grace period
      },
    });

    await this.auditService.log({
      tenantId: targetUser.tenantId,
      actorId: actor.id,
      actorName: actor.employeeCode || actor.id,
      action: '2FA_RESET_BY_ADMIN',
      entityName: 'UserTwoFactor',
      entityId: targetUserId,
      afterState: {
        targetUserId,
        targetEmail: targetUser.email,
        resetBy: actor.employeeCode || actor.id,
        ipAddress: clientIp,
      },
    });

    // Send email notification: 'Your 2-step verification was reset by an administrator'
    if (targetUser.email) {
      const adminLabel = actor.employeeCode || (actor as any).name || 'Company Administrator';
      const outboxSubject = 'Your 2-step verification was reset by an administrator';
      const outboxText = `Hello ${targetUser.name || 'User'},\n\nYour 2-step verification has been reset by an administrator (${adminLabel}).\nAll active sessions and trusted devices have been signed out.\nYou will be asked to set up 2-step verification again upon your next sign-in.`;
      const outboxHtml = `<div style="font-family: Arial, sans-serif; max-width: 520px; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #0f172a; margin-top: 0; font-size: 20px;">2-Step Verification Reset</h2>
        <p style="color: #475569; font-size: 14px;">Your 2-step verification has been reset by an administrator (${adminLabel}).</p>
        <p style="color: #475569; font-size: 13px;">All existing sessions and trusted devices have been signed out. On your next sign-in, you will be prompted to enroll your authenticator app again.</p>
      </div>`;

      try {
        await this.prisma.emailOutbox.create({
          data: {
            to: targetUser.email.toLowerCase(),
            subject: outboxSubject,
            text: outboxText,
            html: outboxHtml,
            status: 'pending',
            tenantId: targetUser.tenantId || null,
            maxAttempts: 8,
          },
        });
      } catch {}

      void this.notificationsService.sendEmail({
        to: targetUser.email,
        subject: outboxSubject,
        text: outboxText,
        html: outboxHtml,
        purpose: 'security_alert',
        throwOnError: false,
      }).catch(() => {});
    }

    return {
      success: true,
      message: `2-Step verification has been reset for ${targetUser.name || targetUser.email}. All sessions and trusted devices have been revoked.`,
    };
  }

  async extendGracePeriod(
    targetUserId: string,
    days: number,
    actor: ScopedUser,
    clientIp?: string,
    adminPassword?: string,
    adminTotp?: string,
  ) {
    const actorUser = await this.prisma.user.findUnique({
      where: { id: actor.id },
      include: { twoFactor: true },
    });
    if (!actorUser) throw new ForbiddenException('Acting admin not found.');

    let credentialVerified = false;

    // 1. Check TOTP code if provided
    if (adminTotp && actorUser.twoFactor?.secretEnc) {
      const plainSecret = decryptAtRest(actorUser.twoFactor.secretEnc);
      if (plainSecret) {
        const totpRes = verifyTotpToken(adminTotp, plainSecret, actorUser.twoFactor.lastUsedStep ?? undefined);
        if (totpRes.valid) {
          credentialVerified = true;
        }
      }
    }

    // 2. Check password if provided and not yet verified
    if (!credentialVerified && adminPassword && actorUser.passwordHash) {
      const passMatch = await bcrypt.compare(adminPassword, actorUser.passwordHash);
      if (passMatch) {
        credentialVerified = true;
      }
    }

    if (!credentialVerified) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'ADMIN_CREDENTIAL_REQUIRED',
        message: 'Admin password or 2-step verification code required to extend grace period.',
      });
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { tenant: true },
    });
    if (!targetUser) throw new NotFoundException('Target user not found');

    const isPlatform = isPlatformOwner(actor);
    if (!isPlatform && actor.tenantId !== targetUser.tenantId) {
      throw new ForbiddenException('Cannot modify users in another company.');
    }

    if (!isTenantAdminRole(actor.role) && !isPlatform) {
      throw new ForbiddenException('Insufficient permissions to extend grace period.');
    }

    const extendDays = Math.max(1, Math.min(30, days || 7));
    const newFirstLogin = new Date(Date.now() - (7 - extendDays) * 24 * 60 * 60 * 1000);
    const newEndDate = new Date(newFirstLogin.getTime() + 7 * 24 * 60 * 60 * 1000);

    await this.prisma.user.update({
      where: { id: targetUserId },
      data: { firstLoginAfter2FaReleaseAt: newFirstLogin },
    });

    await this.auditService.log({
      tenantId: targetUser.tenantId || 'platform',
      actorId: actor.id,
      actorName: actor.employeeCode || actor.id,
      action: '2FA_GRACE_PERIOD_EXTENDED',
      entityName: 'User',
      entityId: targetUserId,
      afterState: {
        whoExtended: actor.employeeCode || actor.id,
        actorId: actor.id,
        forWhom: targetUser.email,
        targetUserId,
        extendedDays: extendDays,
        newEndDate: newEndDate.toISOString(),
        newFirstLogin: newFirstLogin.toISOString(),
        ipAddress: clientIp,
      },
    });

    return {
      success: true,
      message: `2-Step grace period for ${targetUser.name || targetUser.email} has been extended by ${extendDays} day(s).`,
      newEndDate: newEndDate.toISOString(),
    };
  }

  /**
   * Retrieves the current page access configuration for a user.
   */
  async getUserAccess(userId: string, actor: ScopedUser) {
    const tenantId = requireTenantId(actor);
    const targetUser = await this.prisma.user.findFirst({
      where: {
        id: userId,
        ...(isPlatformOwner(actor) ? {} : { tenantId }),
      },
      include: {
        teamRef: true,
        pageAccess: true,
      },
    });

    if (!targetUser) {
      throw new NotFoundException('User not found.');
    }

    const effectivePages = await getEffectivePagesForUser(this.prisma, targetUser);

    let customPages: string[] | null = null;
    let homePage: string | null = null;
    if (targetUser.pageAccess && targetUser.pageAccess.pages) {
      try {
        const parsed = JSON.parse(targetUser.pageAccess.pages);
        if (Array.isArray(parsed)) {
          customPages = parsed;
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.pages)) {
          customPages = parsed.pages;
          homePage = parsed.homePage || null;
        }
      } catch {}
    }

    let teamPages: string[] = [];
    if (targetUser.teamRef && targetUser.teamRef.allowedPages) {
      try {
        const parsed = JSON.parse(targetUser.teamRef.allowedPages);
        if (Array.isArray(parsed)) {
          teamPages = parsed;
        }
      } catch {}
    }

    return {
      userId: targetUser.id,
      name: targetUser.name,
      email: targetUser.email,
      role: targetUser.role,
      teamId: targetUser.teamId,
      teamName: targetUser.teamRef?.name || null,
      teamPages,
      customPages,
      homePage,
      hasCustomAccess: customPages !== null,
      effectivePages,
    };
  }

  /**
   * Updates a user's explicit page access list, enforcing all security rules.
   */
  async updateUserAccess(userId: string, pages: string[], actor: ScopedUser, homePage?: string | null) {
    const tenantId = requireTenantId(actor);
    const targetUser = await this.prisma.user.findFirst({
      where: {
        id: userId,
        ...(isPlatformOwner(actor) ? {} : { tenantId }),
      },
      include: {
        pageAccess: true,
      },
    });

    if (!targetUser) {
      throw new NotFoundException('User not found.');
    }

    // Rule 8.4: Platform pages cannot be granted
    if (!Array.isArray(pages)) {
      throw new BadRequestException('Please provide a list of page keys.');
    }

    if (pages.some((p) => isPlatformPageKey(p))) {
      throw new BadRequestException('Platform pages cannot be granted to company users.');
    }

    const retiredOrLegacyKeys = new Set(['reports', 'settings', 'analytics', 'purchase_bills']);
    const invalidPages = pages.filter((p) => !retiredOrLegacyKeys.has(p) && !isValidCompanyPageKey(p));
    if (invalidPages.length > 0) {
      throw new BadRequestException(`Invalid company page keys: ${invalidPages.join(', ')}`);
    }

    // Normalize legacy keys (purchase_bills -> bills), strip retired keys, and enforce mandatory Daily Activities & Notifications when granting access
    const normalizedPages = sanitizeCompanyPageKeys(pages);
    if (normalizedPages.length > 0) {
      if (!normalizedPages.includes('daily_activities')) normalizedPages.push('daily_activities');
      if (!normalizedPages.includes('notifications')) normalizedPages.push('notifications');
    }

    // Rule 8.2: A sub-admin cannot edit users of equal or higher rank
    const actorRank = ROLE_RANKS[actor.role] || 0;
    const targetRank = ROLE_RANKS[targetUser.role] || 0;
    if (!isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
      if (actorRank <= targetRank) {
        throw new ForbiddenException('You cannot modify page access permissions for a user of equal or higher rank.');
      }
    }

    // Rule 8.1: Nobody can grant a page they do not have themselves
    if (!isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
      const actorEffectivePages = await getEffectivePagesForUser(this.prisma, actor);
      const unheldPages = normalizedPages.filter((p) => !actorEffectivePages.includes(p));
      if (unheldPages.length > 0) {
        throw new ForbiddenException(
          `You cannot grant page access permissions that you do not hold yourself: ${unheldPages.join(', ')}`,
        );
      }
    }

    // Rule 8.5: Only administrator / tenant_admin and admin may grant administrative pages
    const requestedAdminPages = normalizedPages.filter((p) => ADMIN_PAGES.includes(p));
    if (requestedAdminPages.length > 0 && !isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
      throw new ForbiddenException(
        `Only company administrators may grant administrative pages: ${requestedAdminPages.join(', ')}`,
      );
    }

    // Rule: platform_admin and administrator/tenant_admin must always have all pages and can never be left with 0 pages
    if (isTenantAdminRole(targetUser.role)) {
      if (normalizedPages.length === 0 || normalizedPages.length < ALL_COMPANY_PAGE_KEYS.length) {
        throw new BadRequestException('Company Administrators must always retain access to all company pages and cannot be left with 0 pages or reduced access.');
      }
    }

    // Rule 8.3: The last company admin cannot be reduced
    if (normalizeRole(targetUser.role) === 'administrator') {
      const activeAdmins = await this.prisma.user.count({
        where: {
          tenantId: targetUser.tenantId || tenantId,
          role: { in: ['administrator', 'tenant_admin', 'admin'] },
          isActive: true,
        },
      });
      if (activeAdmins <= 1 && normalizedPages.length < ALL_COMPANY_PAGE_KEYS.length) {
        throw new BadRequestException('The last company administrator cannot have their access reduced.');
      }
    }

    // Read before-state
    let beforePages: string[] | null = null;
    if (targetUser.pageAccess && targetUser.pageAccess.pages) {
      try {
        beforePages = JSON.parse(targetUser.pageAccess.pages);
      } catch {}
    }

    const cleanHomePage = homePage ? normalizeCompanyPageKey(homePage) : null;
    if (cleanHomePage && !normalizedPages.includes(cleanHomePage)) {
      throw new BadRequestException(
        `Default landing page "${cleanHomePage}" is not included in the granted pages list: ${normalizedPages.join(', ')}`,
      );
    }

    const roleDefaultHome = getDefaultHomePageForRole(targetUser.role);
    let homePageToSave: string | null = null;
    if (cleanHomePage && normalizedPages.includes(cleanHomePage)) {
      homePageToSave = cleanHomePage;
    } else if (roleDefaultHome && normalizedPages.includes(roleDefaultHome)) {
      homePageToSave = roleDefaultHome;
    } else if (normalizedPages.length > 0) {
      homePageToSave = normalizedPages.find((p) => p !== 'notifications') || normalizedPages[0];
    }

    const payload = JSON.stringify({ pages: normalizedPages, homePage: homePageToSave });

    // Upsert UserPageAccess
    await this.prisma.userPageAccess.upsert({
      where: { userId: targetUser.id },
      create: {
        userId: targetUser.id,
        tenantId: targetUser.tenantId || tenantId,
        pages: payload,
      },
      update: {
        pages: payload,
      },
    });

    // Rule 8.5: Every change is written to audit log with before and after
    await this.auditService.log({
      tenantId: targetUser.tenantId || tenantId,
      actorId: actor.id,
      actorName: actor.employeeCode || actor.id,
      action: 'USER_ACCESS_UPDATE',
      entityName: 'UserPageAccess',
      entityId: targetUser.id,
      beforeState: JSON.stringify({ pages: beforePages }),
      afterState: payload,
    });

    invalidateUserAccessCache(targetUser.id);
    const effectivePages = await getEffectivePagesForUser(this.prisma, targetUser);

    return {
      success: true,
      userId: targetUser.id,
      pages: normalizedPages,
      homePage: homePageToSave,
      effectivePages,
      message: 'User page access permissions updated successfully.',
    };
  }

  /**
   * Resets a user's page access back to their team's default (clears UserPageAccess)
   */
  async clearUserCustomAccess(userId: string, actor: ScopedUser) {
    const tenantId = requireTenantId(actor);
    const targetUser = await this.prisma.user.findFirst({
      where: {
        id: userId,
        ...(isPlatformOwner(actor) ? {} : { tenantId }),
      },
      include: {
        pageAccess: true,
      },
    });

    if (!targetUser) {
      throw new NotFoundException('User not found.');
    }

    // Rule 8.2: Sub-admin ranking check
    const actorRank = ROLE_RANKS[actor.role] || 0;
    const targetRank = ROLE_RANKS[targetUser.role] || 0;
    if (!isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
      if (actorRank <= targetRank) {
        throw new ForbiddenException('You cannot modify page access permissions for a user of equal or higher rank.');
      }
    }

    // Rule 8.3: Last admin protection
    if (normalizeRole(targetUser.role) === 'administrator') {
      const activeAdmins = await this.prisma.user.count({
        where: {
          tenantId: targetUser.tenantId || tenantId,
          role: { in: ['administrator', 'tenant_admin', 'admin'] },
          isActive: true,
        },
      });
      if (activeAdmins <= 1) {
        throw new BadRequestException('The last company administrator cannot have their access removed.');
      }
    }

    let beforePages = null;
    if (targetUser.pageAccess) {
      beforePages = targetUser.pageAccess.pages;
      await this.prisma.userPageAccess.delete({
        where: { userId: targetUser.id },
      });
    }

    await this.auditService.log({
      tenantId: targetUser.tenantId || tenantId,
      actorId: actor.id,
      actorName: actor.employeeCode || actor.id,
      action: 'USER_ACCESS_RESET',
      entityName: 'UserPageAccess',
      entityId: targetUser.id,
      beforeState: JSON.stringify({ pages: beforePages }),
      afterState: JSON.stringify({ pages: 'INHERIT_TEAM' }),
    });

    invalidateUserAccessCache(targetUser.id);
    const effectivePages = await getEffectivePagesForUser(this.prisma, targetUser);

    return {
      success: true,
      userId: targetUser.id,
      hasCustomAccess: false,
      effectivePages,
      message: 'Custom access removed. User will inherit team permissions.',
    };
  }

  // ─── ACCESS TEMPLATES ────────────────────────────────────────────────────────

  async getAccessTemplates(actor: ScopedUser) {
    const tenantId = requireTenantId(actor);
    const templates = await this.prisma.accessTemplate.findMany({
      where: { tenantId },
      orderBy: { name: 'asc' },
    });

    return templates.map((t) => ({
      ...t,
      pages: typeof t.pages === 'string' ? JSON.parse(t.pages || '[]') : t.pages,
    }));
  }

  async createAccessTemplate(dto: { name: string; description?: string; pages: string[] }, actor: ScopedUser) {
    const tenantId = requireTenantId(actor);
    if (!dto.name || !dto.name.trim()) {
      throw new BadRequestException('Template name is required.');
    }
    const pages = dto.pages || [];
    if (pages.some((p) => isPlatformPageKey(p))) {
      throw new BadRequestException('Platform pages cannot be granted in access templates.');
    }
    const invalidPages = pages.filter((p) => !isValidCompanyPageKey(p));
    if (invalidPages.length > 0) {
      throw new BadRequestException(`Invalid company page keys: ${invalidPages.join(', ')}`);
    }

    // Actor cannot grant unheld pages
    if (!isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
      const actorPages = await getEffectivePagesForUser(this.prisma, actor);
      const unheld = pages.filter((p) => !actorPages.includes(p));
      if (unheld.length > 0) {
        throw new ForbiddenException(`You cannot create a template with pages you do not hold: ${unheld.join(', ')}`);
      }
    }

    // Only tenant_admin and admin may grant administrative pages
    const templateAdminPages = pages.filter((p) => ADMIN_PAGES.includes(p));
    if (templateAdminPages.length > 0 && !isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
      throw new ForbiddenException(
        `Only company administrators may include administrative pages in access templates: ${templateAdminPages.join(', ')}`,
      );
    }

    const template = await this.prisma.accessTemplate.create({
      data: {
        tenantId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        pages: JSON.stringify(pages),
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      actorName: actor.employeeCode || actor.id,
      action: 'ACCESS_TEMPLATE_CREATE',
      entityName: 'AccessTemplate',
      entityId: template.id,
      afterState: JSON.stringify(dto),
    });

    return {
      ...template,
      pages,
    };
  }

  async updateAccessTemplate(
    templateId: string,
    dto: { name?: string; description?: string; pages?: string[] },
    actor: ScopedUser,
  ) {
    const tenantId = requireTenantId(actor);
    const existing = await this.prisma.accessTemplate.findFirst({
      where: { id: templateId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Access template not found.');
    }

    if (dto.pages) {
      if (dto.pages.some((p) => isPlatformPageKey(p))) {
        throw new BadRequestException('Platform pages cannot be granted in access templates.');
      }
      const invalidPages = dto.pages.filter((p) => !isValidCompanyPageKey(p));
      if (invalidPages.length > 0) {
        throw new BadRequestException(`Invalid company page keys: ${invalidPages.join(', ')}`);
      }

      if (!isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
        const actorPages = await getEffectivePagesForUser(this.prisma, actor);
        const unheld = dto.pages.filter((p) => !actorPages.includes(p));
        if (unheld.length > 0) {
          throw new ForbiddenException(`You cannot grant pages you do not hold: ${unheld.join(', ')}`);
        }
      }

      // Only tenant_admin and admin may grant administrative pages
      const templateAdminPages = dto.pages.filter((p) => ADMIN_PAGES.includes(p));
      if (templateAdminPages.length > 0 && !isPlatformOwner(actor) && !isTenantAdminRole(actor.role)) {
        throw new ForbiddenException(
          `Only company administrators may include administrative pages in access templates: ${templateAdminPages.join(', ')}`,
        );
      }
    }

    const updated = await this.prisma.accessTemplate.update({
      where: { id: templateId },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description ? dto.description.trim() : null } : {}),
        ...(dto.pages ? { pages: JSON.stringify(dto.pages) } : {}),
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      actorName: actor.employeeCode || actor.id,
      action: 'ACCESS_TEMPLATE_UPDATE',
      entityName: 'AccessTemplate',
      entityId: templateId,
      beforeState: JSON.stringify(existing),
      afterState: JSON.stringify(dto),
    });

    return {
      ...updated,
      pages: typeof updated.pages === 'string' ? JSON.parse(updated.pages) : updated.pages,
    };
  }

  async deleteAccessTemplate(templateId: string, actor: ScopedUser) {
    const tenantId = requireTenantId(actor);
    const existing = await this.prisma.accessTemplate.findFirst({
      where: { id: templateId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Access template not found.');
    }

    await this.prisma.accessTemplate.delete({
      where: { id: templateId },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      actorName: actor.employeeCode || actor.id,
      action: 'ACCESS_TEMPLATE_DELETE',
      entityName: 'AccessTemplate',
      entityId: templateId,
      beforeState: JSON.stringify(existing),
    });

    return { success: true, message: 'Access template deleted successfully.' };
  }

  async runMigrationDryRun(actor: ScopedUser) {
    if (!isPlatformOwner(actor)) {
      throw new ForbiddenException('Only Platform Super Admins can execute or preview the migration helper.');
    }
    return runUserPageAccessMigration(this.prisma, { dryRun: true });
  }
}
