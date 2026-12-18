/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma/prisma.service';
import { isTrialExpired } from '../common/tenant-provisioning';
import { getEffectivePagesForUser } from './effective-page-access';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET,
      algorithms: ['HS256'],
      issuer: process.env.JWT_ISSUER || 'crm-api',
      audience: process.env.JWT_AUDIENCE || 'crm-client',
    });
  }

  async validate(payload: any) {
    if (payload.purpose === '2fa_setup' || payload.purpose === 'two_factor_setup') {
      throw new UnauthorizedException('Setup token cannot be used as an access token.');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        employeeCode: true,
        name: true,
        email: true,
        role: true,
        platformAccess: true,
        team: true,
        teamId: true,
        warehouseId: true,
        phone: true,
        phoneVerified: true,
        phoneVerifiedAt: true,
        isActive: true,
        mustResetPassword: true,
        onboardingSeenAt: true,
        tokenVersion: true,
        tenant: {
          select: {
            id: true,
            code: true,
            name: true,
            slug: true,
            status: true,
            trialEndsAt: true,
            businessTypes: true,
            hiddenPages: true,
            logoUrl: true,
            currency: true,
            deletedAt: true,
            supportAccessUntil: true,
            supportAccessMode: true,
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User account is invalid or deactivated');
    }

    if (payload.tokenVersion !== undefined && payload.tokenVersion !== user.tokenVersion) {
      throw new UnauthorizedException('Session expired due to password or credential reset. Please log in again.');
    }

    if (user.tenant && (user.tenant.status !== 'active' || user.tenant.deletedAt !== null) && user.role !== 'platform_super_admin') {
      throw new UnauthorizedException('Your company account is suspended or expired. Please contact support.');
    }
    if (user.tenant && isTrialExpired(user.tenant) && user.role !== 'platform_super_admin' && !payload.isImpersonating) {
      throw new UnauthorizedException('The free trial for your company has ended. Contact us to activate your company.');
    }

    if (payload.isImpersonating) {
      if (!user.tenant?.supportAccessUntil || user.tenant.supportAccessUntil <= new Date()) {
        throw new UnauthorizedException('The company stopped the access of the CRM team, or its time is up.');
      }
      (user as any).isImpersonating = true;
      // the company chose "Look only": the CRM team may see, not change (ImpersonationAuditInterceptor)
      (user as any).supportLookOnly = (user.tenant as any).supportAccessMode === 'look';
      (user as any).impersonatorAdminId = payload.impersonatorAdminId || payload.impersonatedByPlatformAdminId || 'platform-admin';
      (user as any).impersonatedTenantName = payload.impersonatedTenantName;
      (user as any).impersonatedTenantCode = payload.impersonatedTenantCode;
    }

    try {
      (user as any).effectivePages = await getEffectivePagesForUser(this.prisma, user);
    } catch {
      (user as any).effectivePages = [];
    }

    return user;
  }
}
