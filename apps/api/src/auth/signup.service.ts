/**
 * Public self sign-up: email check, email code, then a 7-day trial company.
 *
 * Flow (all public, all rate limited in SignupController):
 *   1. identify(email)        -> 'existing' (go to sign in) or 'new' (go to sign up)
 *   2. requestCode(email)     -> 6-digit code by email (OtpChallenge, purpose 'signup')
 *   3. verifyCode(email,code) -> short-lived signupToken (JWT, purpose 'signup')
 *   4. complete(dto)          -> company + first administrator, trial ends in TRIAL_DAYS days
 * The web app then signs the new administrator in through the normal /auth/login.
 */
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PlatformAuditService } from '../platform/platform-audit.service';
import { validatePasswordPolicy } from '../common/password-policy';
import { getProductName } from '../common/brand';
import { maskIp } from './auth.service';
import {
  TRIAL_DAYS,
  formatIndianPhone,
  formatTrialDate,
  provisionTenantRecords,
  slugFromCode,
} from '../common/tenant-provisioning';
import { SignupCompleteDto } from './dto/signup.dto';

const PURPOSE = 'signup';
const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_EMAIL_PER_HOUR = 5;
const SIGNUP_TOKEN_TTL = '30m';
const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function otpSecret(): string {
  return process.env.OTP_SECRET || process.env.JWT_SECRET || 'crm-otp-secret-key-2026';
}

function hashCode(challengeId: string, code: string): string {
  return crypto.createHmac('sha256', otpSecret() + challengeId).update(code).digest('hex');
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

@Injectable()
export class SignupService {
  private readonly logger = new Logger(SignupService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private notificationsService: NotificationsService,
    private auditService: PlatformAuditService,
  ) {}

  private async emailHasAccount(email: string): Promise<boolean> {
    const count = await this.prisma.user.count({
      where: { email: { equals: email, mode: 'insensitive' }, deletedAt: null },
    });
    return count > 0;
  }

  // ─── 1. Email step ───────────────────────────────────────────────────────────

  async identify(rawEmail: string, honeypot?: string) {
    const email = normalizeEmail(rawEmail);
    if (honeypot) return { status: 'new' as const };
    return { status: (await this.emailHasAccount(email)) ? ('existing' as const) : ('new' as const) };
  }

  // ─── 2. Send the email code ──────────────────────────────────────────────────

  async requestCode(rawEmail: string, ip?: string, userAgent?: string, honeypot?: string) {
    const email = normalizeEmail(rawEmail);
    const fakeOk = { sent: true, resendAfterSeconds: RESEND_AFTER_MS / 1000 };
    if (honeypot) return fakeOk;

    if (await this.emailHasAccount(email)) {
      throw new ConflictException({
        code: 'ACCOUNT_EXISTS',
        message: 'This email already has an account. Please sign in instead.',
      });
    }

    const now = new Date();
    const latest = await this.prisma.otpChallenge.findFirst({
      where: { emailNormalized: email, purpose: PURPOSE },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && !latest.usedAt && latest.resendAfter > now) {
      const wait = Math.ceil((latest.resendAfter.getTime() - now.getTime()) / 1000);
      throw new HttpException(
        { code: 'RESEND_TOO_SOON', message: `Please wait ${wait} seconds before asking for a new code.`, retryAfterSeconds: wait },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const lastHour = await this.prisma.otpChallenge.count({
      where: { emailNormalized: email, purpose: PURPOSE, createdAt: { gt: new Date(now.getTime() - 60 * 60 * 1000) } },
    });
    if (lastHour >= MAX_CODES_PER_EMAIL_PER_HOUR) {
      throw new HttpException(
        { code: 'TOO_MANY_CODES', message: 'Too many codes were requested for this email. Please try again in an hour.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.prisma.otpChallenge.updateMany({
      where: { emailNormalized: email, purpose: PURPOSE, usedAt: null },
      data: { usedAt: now },
    });

    const challengeId = crypto.randomUUID();
    const code = crypto.randomInt(100000, 1000000).toString();
    await this.prisma.otpChallenge.create({
      data: {
        id: challengeId,
        emailNormalized: email,
        purpose: PURPOSE,
        codeHash: hashCode(challengeId, code),
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        resendAfter: new Date(now.getTime() + RESEND_AFTER_MS),
        maxAttempts: MAX_ATTEMPTS,
        requestIp: maskIp(ip || '127.0.0.1'),
        requestUserAgent: userAgent ? userAgent.substring(0, 500) : 'unknown',
      },
    });

    const appName = getProductName();
    const res = await this.notificationsService
      .sendEmail({
        to: email,
        subject: `${code} is your ${appName} sign-up code`,
        text: `Your ${appName} sign-up code is ${code}.\nIt expires in 10 minutes.\nIf you did not try to create an account, you can ignore this email.`,
        html: `<div style="font-family: Arial, sans-serif; max-width: 500px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
          <h3 style="margin-top:0;">Verify your email</h3>
          <p>Use this code to create your ${escapeHtml(appName)} account:</p>
          <div style="font-size: 28px; font-weight: bold; letter-spacing: 4px; color: #2E5EFF; padding: 12px; background: #eff6ff; border-radius: 6px; text-align: center; margin: 16px 0;">${code}</div>
          <p style="color: #64748b; font-size: 13px;">This code expires in 10 minutes. If you did not try to create an account, you can ignore this email.</p>
        </div>`,
        purpose: 'two_factor_code',
        throwOnError: false,
      })
      .catch((err: any) => ({ status: 'failed', reason: err?.message }));

    if (!res || (res as any).status !== 'sent') {
      this.logger.warn(`[SIGNUP] code email not delivered: ${(res as any)?.reason || (res as any)?.status || 'unknown'}`);
      throw new HttpException(
        { code: 'EMAIL_NOT_SENT', message: 'We could not send the code right now. Please try again in a few minutes.' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return fakeOk;
  }

  // ─── 3. Check the code ───────────────────────────────────────────────────────

  async verifyCode(rawEmail: string, rawCode: string, honeypot?: string) {
    const email = normalizeEmail(rawEmail);
    const bad = () => new BadRequestException({ code: 'CODE_INVALID', message: 'The code is wrong or has expired.' });
    if (honeypot) throw bad();

    const now = new Date();
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { emailNormalized: email, purpose: PURPOSE, usedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge || challenge.attempts >= challenge.maxAttempts) throw bad();

    const a = Buffer.from(challenge.codeHash, 'hex');
    const b = Buffer.from(hashCode(challenge.id, String(rawCode || '').trim()), 'hex');
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!ok) {
      const attempts = challenge.attempts + 1;
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts, usedAt: attempts >= challenge.maxAttempts ? now : null },
      });
      throw bad();
    }

    await this.prisma.otpChallenge.update({ where: { id: challenge.id }, data: { usedAt: now } });
    const signupToken = this.jwtService.sign(
      { purpose: 'signup', email, jti: crypto.randomUUID() },
      { secret: process.env.JWT_SECRET, expiresIn: SIGNUP_TOKEN_TTL },
    );
    return { signupToken, expiresInSeconds: 30 * 60 };
  }

  // ─── 4. Create the trial company ─────────────────────────────────────────────

  async complete(dto: SignupCompleteDto, ip?: string) {
    if (dto.website) throw new BadRequestException('Sign-up could not be completed.');

    let payload: any;
    try {
      payload = this.jwtService.verify(dto.signupToken, { secret: process.env.JWT_SECRET });
    } catch {
      throw new UnauthorizedException({ code: 'SIGNUP_EXPIRED', message: 'Your email check has expired. Please verify your email again.' });
    }
    if (payload?.purpose !== 'signup' || !payload.email || !payload.jti) {
      throw new UnauthorizedException({ code: 'SIGNUP_EXPIRED', message: 'Your email check has expired. Please verify your email again.' });
    }
    const email = normalizeEmail(payload.email);

    if (dto.acceptTerms !== true) {
      throw new BadRequestException('Please accept the Terms and the Privacy policy.');
    }
    const name = dto.name.trim();
    const companyName = dto.companyName.trim();
    const code = dto.companyCode.trim().toUpperCase();
    const slug = slugFromCode(code);
    const state = dto.state.trim();
    const gstin = dto.gstin ? dto.gstin.trim().toUpperCase() : '';
    if (gstin && !GSTIN_REGEX.test(gstin)) {
      throw new BadRequestException('GSTIN should look like 29ABCDE1234F1Z5, or leave it empty.');
    }
    const phoneDigits = String(dto.phone || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      throw new BadRequestException('Enter a valid 10-digit Indian mobile number.');
    }
    validatePasswordPolicy(dto.password, { email, name });

    if (await this.emailHasAccount(email)) {
      throw new ConflictException({ code: 'ACCOUNT_EXISTS', message: 'This email already has an account. Please sign in instead.' });
    }
    const taken = await this.prisma.tenant.findFirst({ where: { OR: [{ code }, { slug }] }, select: { id: true } });
    if (taken) {
      throw new ConflictException({ code: 'COMPANY_CODE_TAKEN', message: `The company code ${code} is already used. Please choose another.` });
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const now = new Date();
    const trialEndsAt = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);

    let result: Awaited<ReturnType<typeof provisionTenantRecords>>;
    try {
      result = await this.prisma.$transaction(async (tx) => {
        // Single use: a second submit with the same token fails on the unique jti.
        await tx.usedSelectionToken.create({ data: { jti: `signup:${payload.jti}` } });
        const created = await provisionTenantRecords(tx, {
          code,
          slug,
          name: companyName,
          planTier: 'starter',
          phone: formatIndianPhone(phoneDigits),
          email,
          state,
          gstin: gstin || null,
          adminName: name,
          passwordHash,
          mustResetPassword: false,
          trialEndsAt,
          signupSource: 'self_signup',
          termsAcceptedAt: now,
          businessTypes: dto.businessTypes,
        });
        await this.auditService.recordLog(tx, {
          actor: null,
          action: 'TENANT_SELF_SIGNUP',
          targetType: 'Tenant',
          targetId: created.tenant.id,
          targetTenantId: created.tenant.id,
          targetTenantCode: created.tenant.code,
          summary: `Self sign-up: ${created.tenant.name} (${created.tenant.code}), trial until ${trialEndsAt.toISOString().slice(0, 10)}`,
          details: { code, name: companyName, state, adminName: name, trialEndsAt: trialEndsAt.toISOString() },
          outcome: 'success',
          ipAddress: ip,
        });
        return created;
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const target = String(err?.meta?.target || '');
        if (target.includes('jti')) {
          throw new ConflictException({ code: 'SIGNUP_USED', message: 'This sign-up was already completed. Please sign in.' });
        }
        throw new ConflictException({ code: 'COMPANY_CODE_TAKEN', message: `The company code ${code} is already used. Please choose another.` });
      }
      throw err;
    }

    this.sendWelcomeEmails(result.tenant, result.adminUser, trialEndsAt).catch(() => {});

    return {
      success: true,
      companyCode: result.tenant.code,
      email,
      trialEndsAt: trialEndsAt.toISOString(),
    };
  }

  private async sendWelcomeEmails(tenant: { id: string; name: string; code: string }, admin: { name: string; email: string }, trialEndsAt: Date) {
    const appName = getProductName();
    const until = formatTrialDate(trialEndsAt);
    const base = (process.env.FRONTEND_URL || process.env.APP_URL || '').replace(/\/$/, '');
    await this.notificationsService.sendEmail({
      to: admin.email,
      subject: `Welcome to ${appName}: your 7-day trial has started`,
      text: `Hello ${admin.name},\n\nYour company ${tenant.name} (code ${tenant.code}) is ready. Your free trial runs until ${until}.\nSign in: ${base}/login\n\nThank you for trying ${appName}.`,
      html: `<div style="font-family: Arial, sans-serif; max-width: 520px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h3 style="margin-top:0;">Welcome to ${escapeHtml(appName)}</h3>
        <p>Hello ${escapeHtml(admin.name)},</p>
        <p>Your company <strong>${escapeHtml(tenant.name)}</strong> (code <strong>${escapeHtml(tenant.code)}</strong>) is ready. Your free trial runs until <strong>${until}</strong>.</p>
        ${base ? `<p><a href="${base}/login" style="display:inline-block;background:#2E5EFF;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none;font-weight:bold;">Sign in</a></p>` : ''}
      </div>`,
      tenantId: tenant.id,
      purpose: 'welcome_credentials',
      throwOnError: false,
    });

    const owners = await this.prisma.user.findMany({
      where: { role: 'platform_super_admin', tenantId: null, isActive: true, deletedAt: null },
      select: { email: true },
    });
    for (const owner of owners) {
      await this.notificationsService.sendEmail({
        to: owner.email,
        subject: `[${appName}] New trial sign-up: ${tenant.name} (${tenant.code})`,
        text: `A new company signed up for a ${TRIAL_DAYS}-day trial.\n\nCompany: ${tenant.name} (${tenant.code})\nAdministrator: ${admin.name} <${admin.email}>\nTrial ends: ${until}\n\nManage it in Platform > Client Companies.`,
        html: `<p>A new company signed up for a ${TRIAL_DAYS}-day trial.</p><p>Company: <strong>${escapeHtml(tenant.name)} (${escapeHtml(tenant.code)})</strong><br/>Administrator: ${escapeHtml(admin.name)} &lt;${escapeHtml(admin.email)}&gt;<br/>Trial ends: ${until}</p><p>Manage it in Platform &gt; Client Companies.</p>`,
        purpose: 'security_alert',
        throwOnError: false,
      }).catch(() => {});
    }
  }
}
