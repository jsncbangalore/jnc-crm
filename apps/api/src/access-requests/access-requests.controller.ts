/**
 * Asking for access, and the company admin accepting or declining:
 * - a person of the company asks for a page they cannot open (kind "page"); an admin or sub-admin decides, and on
 *   "Accept" the page is added to that person's pages with all the usual rules (UsersService.updateUserAccess);
 * - the CRM team asks to enter the company (kind "crm_team"); a company admin decides, and on "Accept" the CRM team
 *   gets access as on Help > Access (look only or can fix, for how long).
 * Nobody of the CRM team who is inside a company can ask, accept or decline here (roles.guard isPrivateAction).
 */
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthOnly, PageAccess } from '../auth/page-access.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { requireTenantId } from '../common/tenant.util';
import { isAdminOrSubAdminRole, isTenantAdminRole, normalizeRole, ROLE_RANKS } from '../common/roles-permissions';
import { COMPANY_PAGE_REGISTRY, isValidCompanyPageKey } from '../auth/page-registry';
import { getEffectivePagesForUser, invalidateUserAccessCache } from '../auth/effective-page-access';
import { ADMIN_PAGES } from '../users/users.service';
import { SupportAccessService } from '../support-access/support-access.service';
import { PlatformNeeds, PlatformOwnerGuard } from '../platform/platform-owner.guard';
import { CompanyIdPipe } from '../platform/company-id.pipe';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const HOURS = [1, 24, 72, 168];

class AskPageDto {
  @IsString()
  @MaxLength(60)
  pageKey: string;

  /** The page's name as the person sees it in the CRM */
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(80)
  pageLabel?: string;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(500, { message: 'This is too long. Use up to 500 letters.' })
  reason?: string;
}

class DecideDto {
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(500, { message: 'This is too long. Use up to 500 letters.' })
  note?: string;

  /** crm_team: what the admin allows (may differ from what was asked) */
  @IsOptional()
  @IsIn(['look', 'fix'])
  mode?: string;

  @IsOptional()
  @IsIn(HOURS)
  hours?: number;
}

class AskCompanyDto {
  @trim()
  @IsString()
  @MinLength(5, { message: 'Write what you want to look at (at least 5 letters).' })
  @MaxLength(1000, { message: 'This is too long. Use up to 1000 letters.' })
  problem: string;

  @IsIn(['look', 'fix'], { message: 'Choose "Look only" or "Can fix".' })
  mode: string;

  @IsInt()
  @IsIn(HOURS, { message: 'Choose 1 hour, 1 day, 3 days or 7 days.' })
  hours: number;
}

const label = (key: string) => COMPANY_PAGE_REGISTRY[key]?.label || key;
const pick = { id: true, kind: true, userId: true, userName: true, pageKey: true, pageLabel: true, reason: true, mode: true, hours: true, status: true, decidedBy: true, decidedAt: true, note: true, createdAt: true } as const;

@Controller('access-requests')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@AuthOnly()
export class AccessRequestsController {
  constructor(private readonly prisma: PrismaService, private readonly access: SupportAccessService) {}

  private extraOf(row: { extraPages?: string | null } | null): string[] {
    try { const x = JSON.parse(row?.extraPages || '[]'); return Array.isArray(x) ? x.filter((k) => typeof k === 'string') : []; } catch { return []; }
  }

  /** May this admin or sub-admin give (or take back) this page for this person? The same rules as the People page. */
  private async mayGive(actor: any, person: { id: string; role: string }, pageKey: string) {
    if (isTenantAdminRole(actor.role)) return;
    if ((ROLE_RANKS[normalizeRole(actor.role)] || 0) <= (ROLE_RANKS[normalizeRole(person.role)] || 0)) throw new ForbiddenException('You cannot change the pages of somebody of your own rank or higher. Ask an administrator.');
    if (ADMIN_PAGES.includes(pageKey)) throw new ForbiddenException('Only an administrator can give this page.');
    if (!(await getEffectivePagesForUser(this.prisma, actor)).includes(pageKey)) throw new ForbiddenException('You cannot give a page you cannot open yourself. Ask an administrator.');
  }

  /** People who got pages on top of their role (admins and sub-admins) */
  @Get('extra')
  async extra(@CurrentUser() user: any) {
    const tenantId = requireTenantId(user);
    if (!isAdminOrSubAdminRole(user.role) || user.isImpersonating) return { people: [] };
    const rows = await this.prisma.userPageAccess.findMany({ where: { tenantId, NOT: { extraPages: '[]' }, user: { deletedAt: null } }, select: { extraPages: true, user: { select: { id: true, name: true, role: true } } } });
    return { people: rows.map((r) => ({ id: r.user.id, name: r.user.name, role: r.user.role, pages: this.extraOf(r) })).filter((x) => x.pages.length) };
  }

  /** Take back an extra page */
  @Delete('extra/:userId/:pageKey')
  async removeExtra(@Param('userId', ParseUUIDPipe) userId: string, @Param('pageKey') pageKey: string, @CurrentUser() user: any) {
    this.inside(user);
    const tenantId = requireTenantId(user);
    if (!isAdminOrSubAdminRole(user.role)) throw new ForbiddenException('Only an administrator or sub-administrator can do this.');
    const person = await this.prisma.user.findFirst({ where: { id: userId, tenantId }, select: { id: true, role: true, pageAccess: { select: { extraPages: true } } } });
    if (!person) throw new NotFoundException('This person was not found.');
    await this.mayGive(user, person, pageKey);
    const left = this.extraOf(person.pageAccess).filter((k) => k !== pageKey);
    await this.prisma.userPageAccess.update({ where: { userId }, data: { extraPages: JSON.stringify(left) } }).catch(() => undefined);
    invalidateUserAccessCache(userId);
    return { success: true, pages: left };
  }

  private inside(user: any) {
    if (user.isImpersonating || user.impersonatorAdminId) throw new ForbiddenException('Only the people of the company can ask for access or decide on it.');
  }

  /** Requests to decide (admins and sub-admins; the CRM team's only for admins), and my own */
  @Get()
  async list(@CurrentUser() user: any) {
    const tenantId = requireTenantId(user);
    const decides = isAdminOrSubAdminRole(user.role) && !user.isImpersonating;
    const kinds = isTenantAdminRole(user.role) ? ['page', 'crm_team'] : ['page'];
    const [pending, done, mine] = await Promise.all([
      decides ? this.prisma.accessRequest.findMany({ where: { tenantId, status: 'pending', kind: { in: kinds } }, orderBy: { createdAt: 'desc' }, take: 100, select: pick }) : [],
      decides ? this.prisma.accessRequest.findMany({ where: { tenantId, status: { not: 'pending' }, kind: { in: kinds } }, orderBy: { decidedAt: 'desc' }, take: 30, select: pick }) : [],
      this.prisma.accessRequest.findMany({ where: { tenantId, userId: user.id, kind: 'page' }, orderBy: { createdAt: 'desc' }, take: 20, select: pick }),
    ]);
    return { decides, mayDecideTeam: kinds.includes('crm_team'), pending, done, mine };
  }

  /** How many wait for me (Settings badge) */
  @Get('count')
  async count(@CurrentUser() user: any) {
    if (!user.tenantId || user.isImpersonating || !isAdminOrSubAdminRole(user.role)) return { count: 0 };
    const kinds = isTenantAdminRole(user.role) ? ['page', 'crm_team'] : ['page'];
    return { count: await this.prisma.accessRequest.count({ where: { tenantId: user.tenantId, status: 'pending', kind: { in: kinds } } }) };
  }

  /** A person asks for a page */
  @Post()
  @Throttle({ default: { limit: 20, ttl: 600000 } })
  async ask(@Body() dto: AskPageDto, @CurrentUser() user: any) {
    this.inside(user);
    const tenantId = requireTenantId(user);
    if (!isValidCompanyPageKey(dto.pageKey)) throw new BadRequestException('This page does not exist.');
    if ((await getEffectivePagesForUser(this.prisma, user)).includes(dto.pageKey)) throw new BadRequestException('You can already open this page.');
    const open = await this.prisma.accessRequest.findFirst({ where: { tenantId, userId: user.id, kind: 'page', pageKey: dto.pageKey, status: 'pending' }, select: pick });
    if (open) return open; // asked already: same request
    const r = await this.prisma.accessRequest.create({ data: { tenantId, kind: 'page', userId: user.id, userName: user.name || user.email || 'User', pageKey: dto.pageKey, pageLabel: dto.pageLabel || label(dto.pageKey), reason: dto.reason || null }, select: pick });
    // a note in the bell of each admin and sub-admin
    const admins = await this.prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null, role: { in: ['administrator', 'tenant_admin', 'admin', 'sub_administrator', 'sub_admin'] } }, select: { email: true, name: true } });
    await this.prisma.messageLog.createMany({
      data: admins.map((a) => ({ tenantId, channel: 'system_alert', recipient: a.email || a.name, subject: `${r.userName} asks for ${r.pageLabel}`, body: `${r.userName} asks for the page "${r.pageLabel}".${r.reason ? ` Why: ${r.reason}` : ''} Accept or decline it in Settings > Access requests.`, status: 'sent', relatedEntityType: 'permission_request', relatedEntityId: r.id })),
    }).catch(() => undefined);
    return r;
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    this.inside(user);
    const r = await this.prisma.accessRequest.findFirst({ where: { id, tenantId: requireTenantId(user), userId: user.id, status: 'pending' } });
    if (!r) throw new NotFoundException('This request was not found, or it is already decided.');
    return this.prisma.accessRequest.update({ where: { id }, data: { status: 'cancelled', decidedAt: new Date() }, select: pick });
  }

  private async decidable(id: string, user: any) {
    this.inside(user);
    const tenantId = requireTenantId(user);
    if (!isAdminOrSubAdminRole(user.role)) throw new ForbiddenException('Only an administrator or sub-administrator can decide on access requests.');
    const r = await this.prisma.accessRequest.findFirst({ where: { id, tenantId } });
    if (!r) throw new NotFoundException('This request was not found.');
    if (r.status !== 'pending') throw new BadRequestException('This request is already decided.');
    if (r.kind === 'crm_team' && !isTenantAdminRole(user.role)) throw new ForbiddenException('Only an administrator can let the CRM team in.');
    return r;
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  async accept(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideDto, @CurrentUser() user: any) {
    const r = await this.decidable(id, user);
    const tenantId = r.tenantId;
    if (r.kind === 'page') {
      const person = await this.prisma.user.findFirst({ where: { id: r.userId || '', tenantId, deletedAt: null }, select: { id: true, role: true, tenantId: true, email: true, name: true } });
      if (!person) throw new NotFoundException('This person is not in the company any more.');
      // the same rules as the People page: rank, pages the decider can open, admin-only pages
      await this.mayGive(user, person, r.pageKey!);
      const row = await this.prisma.userPageAccess.findUnique({ where: { userId: person.id }, select: { extraPages: true } });
      const extra = [...new Set([...this.extraOf(row), r.pageKey!])];
      await this.prisma.userPageAccess.upsert({ where: { userId: person.id }, create: { userId: person.id, tenantId, extraPages: JSON.stringify(extra) }, update: { extraPages: JSON.stringify(extra) } });
      invalidateUserAccessCache(person.id);
      const after = await getEffectivePagesForUser(this.prisma, person);
      await this.prisma.messageLog.create({ data: { tenantId, channel: 'system_alert', recipient: person.email || person.name, subject: `You can open ${r.pageLabel} now`, body: `${user.name || 'Your admin'} accepted your request for "${r.pageLabel}".${dto.note ? ` ${dto.note}` : ''} Open the CRM again (reload the page) to see it in your menu.`, status: 'sent', relatedEntityType: 'general', relatedEntityId: r.id } }).catch(() => undefined);
      const saved = await this.prisma.accessRequest.update({ where: { id }, data: { status: 'accepted', decidedBy: user.name || 'Administrator', decidedAt: new Date(), note: dto.note || null }, select: pick });
      return { ...saved, hiddenForCompany: !after.includes(r.pageKey!) };
    }
    // the CRM team: access as on Help > Access
    await this.access.grant(tenantId, user, { hours: dto.hours || r.hours || 24, problem: r.reason || 'The CRM team asked to look', mode: dto.mode || r.mode || 'look' });
    return this.prisma.accessRequest.update({ where: { id }, data: { status: 'accepted', decidedBy: user.name || 'Administrator', decidedAt: new Date(), note: dto.note || null, mode: dto.mode || r.mode, hours: dto.hours || r.hours }, select: pick });
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  async decline(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideDto, @CurrentUser() user: any) {
    const r = await this.decidable(id, user);
    if (r.kind === 'page' && r.userId) {
      const person = await this.prisma.user.findUnique({ where: { id: r.userId }, select: { email: true, name: true } });
      if (person) await this.prisma.messageLog.create({ data: { tenantId: r.tenantId, channel: 'system_alert', recipient: person.email || person.name, subject: `Your request for ${r.pageLabel} was declined`, body: `${user.name || 'Your admin'} declined your request for "${r.pageLabel}".${dto.note ? ` ${dto.note}` : ''}`, status: 'sent', relatedEntityType: 'general', relatedEntityId: r.id } }).catch(() => undefined);
    }
    return this.prisma.accessRequest.update({ where: { id }, data: { status: 'declined', decidedBy: user.name || 'Administrator', decidedAt: new Date(), note: dto.note || null }, select: pick });
  }
}

/** The CRM team asks a company to let it in (Platform: company page) */
@Controller('platform/access-requests')
@UseGuards(AuthGuard('jwt'), RolesGuard, PlatformOwnerGuard)
@PlatformNeeds('impersonate')
@Roles('platform_super_admin')
@PageAccess('platform_companies')
export class PlatformAccessRequestsController {
  constructor(private readonly prisma: PrismaService, private readonly access: SupportAccessService) {}

  @Get(':tenantId')
  async latest(@Param('tenantId', CompanyIdPipe) tenantId: string) {
    return this.prisma.accessRequest.findFirst({ where: { tenantId, kind: 'crm_team' }, orderBy: { createdAt: 'desc' }, select: pick });
  }

  @Post(':tenantId')
  @Throttle({ default: { limit: 20, ttl: 600000 } })
  async ask(@Param('tenantId', CompanyIdPipe) tenantId: string, @Body() dto: AskCompanyDto, @CurrentUser() user: any) {
    const t = await this.prisma.tenant.findFirst({ where: { id: tenantId, deletedAt: null }, select: { id: true, supportAccessUntil: true } });
    if (!t) throw new NotFoundException('This company was not found.');
    if (t.supportAccessUntil && t.supportAccessUntil > new Date()) throw new BadRequestException('This company has already given access: use Login As.');
    const open = await this.prisma.accessRequest.findFirst({ where: { tenantId, kind: 'crm_team', status: 'pending' } });
    if (open) throw new BadRequestException('You already asked this company. Wait for their answer.');
    const r = await this.prisma.accessRequest.create({ data: { tenantId, kind: 'crm_team', userName: 'CRM team', reason: dto.problem, mode: dto.mode, hours: dto.hours, userId: user.id }, select: pick });
    const how = dto.mode === 'look' ? 'look only' : 'look and fix things';
    const long = { 1: '1 hour', 24: '1 day', 72: '3 days', 168: '7 days' }[dto.hours as 1 | 24 | 72 | 168];
    void this.access.tellAdmins(tenantId, 'The CRM team asks to enter your company', [
      `The CRM team asks to enter your company (${how}, for ${long}) to look at this:`, dto.problem,
      'Accept or decline it in Settings > Access requests. Nothing happens until you accept.',
    ]);
    return r;
  }
}
