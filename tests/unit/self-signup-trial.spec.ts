/**
 * Self sign-up (7-day trial): email check, email code, company creation, trial expiry.
 * Uses an in-memory stand-in for Prisma, so it runs without a database.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { BadRequestException, ConflictException, HttpException, UnauthorizedException } from '@nestjs/common';
import { SignupService } from '../../apps/api/src/auth/signup.service';
import { isTrialExpired, slugFromCode, formatIndianPhone, TRIAL_DAYS } from '../../apps/api/src/common/tenant-provisioning';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-at-least-32-chars-long-xx';

function makeFakePrisma() {
  const db = {
    users: [] as any[],
    tenants: [] as any[],
    warehouses: [] as any[],
    challenges: [] as any[],
    usedTokens: new Set<string>(),
  };
  const matchChallenge = (c: any, where: any) =>
    (!where.emailNormalized || c.emailNormalized === where.emailNormalized) &&
    (!where.purpose || c.purpose === where.purpose) &&
    (where.usedAt !== null || c.usedAt === null) &&
    (!where.expiresAt || c.expiresAt > where.expiresAt.gt) &&
    (!where.createdAt || c.createdAt > where.createdAt.gt);
  const p2002 = (target: string) => Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { target: [target] } });

  const tx: any = {
    usedSelectionToken: {
      create: async ({ data }: any) => {
        if (db.usedTokens.has(data.jti)) throw p2002('jti');
        db.usedTokens.add(data.jti);
        return data;
      },
    },
    tenant: {
      create: async ({ data }: any) => {
        if (db.tenants.some((t) => t.code === data.code || t.slug === data.slug)) throw p2002('code');
        const t = { id: `t${db.tenants.length + 1}`, ...data };
        db.tenants.push(t);
        return t;
      },
      findFirst: async ({ where }: any) =>
        db.tenants.find((t) => where.OR.some((c: any) => (c.code && t.code === c.code) || (c.slug && t.slug === c.slug))) || null,
    },
    user: {
      create: async ({ data }: any) => {
        const u = { id: `u${db.users.length + 1}`, deletedAt: null, ...data };
        db.users.push(u);
        return u;
      },
      count: async ({ where }: any) =>
        db.users.filter((u) => u.email.toLowerCase() === where.email.equals.toLowerCase() && !u.deletedAt).length,
      findMany: async () => [],
    },
    warehouse: { create: async ({ data }: any) => (db.warehouses.push(data), data) },
    otpChallenge: {
      findFirst: async ({ where }: any) =>
        db.challenges.filter((c) => matchChallenge(c, where)).sort((a, b) => b.createdAt - a.createdAt)[0] || null,
      count: async ({ where }: any) => db.challenges.filter((c) => matchChallenge(c, { ...where, usedAt: undefined })).length,
      updateMany: async ({ where, data }: any) => {
        db.challenges.filter((c) => matchChallenge(c, where)).forEach((c) => Object.assign(c, data));
        return { count: 0 };
      },
      create: async ({ data }: any) => {
        const c = { attempts: 0, usedAt: null, createdAt: new Date(), ...data };
        db.challenges.push(c);
        return c;
      },
      update: async ({ where, data }: any) => Object.assign(db.challenges.find((c) => c.id === where.id), data),
    },
  };
  const prisma: any = { ...tx, $transaction: async (fn: any) => fn(tx) };
  return { prisma, db };
}

describe('Self sign-up with a 7-day trial', () => {
  let service: SignupService;
  let db: ReturnType<typeof makeFakePrisma>['db'];
  let sentEmails: any[];
  let audit: any[];
  const jwt = new JwtService({ secret: process.env.JWT_SECRET });

  const codeFromLastEmail = () => {
    const m = String(sentEmails[sentEmails.length - 1]?.subject || '').match(/^(\d{6})/);
    return m ? m[1] : '';
  };

  const companyBody = (signupToken: string, extra: any = {}) => ({
    signupToken,
    name: 'Asha Rao',
    phone: '98765 43210',
    password: 'Blue-Harbor-Lamp-2026!',
    companyName: 'Asha Traders',
    companyCode: 'ASHA',
    state: 'Karnataka',
    acceptTerms: true,
    ...extra,
  });

  async function verifiedToken(email = 'new@example.com') {
    await service.requestCode(email);
    const { signupToken } = await service.verifyCode(email, codeFromLastEmail());
    return signupToken;
  }

  beforeEach(() => {
    const fake = makeFakePrisma();
    db = fake.db;
    sentEmails = [];
    audit = [];
    const notifications: any = {
      sendEmail: async (opts: any) => {
        sentEmails.push(opts);
        return { status: 'sent' };
      },
    };
    const auditService: any = { recordLog: async (_tx: any, entry: any) => audit.push(entry) };
    service = new SignupService(fake.prisma, jwt, notifications, auditService);
    db.users.push({ id: 'existing', email: 'owner@acme.in', deletedAt: null });
  });

  it('tells the visitor whether the email already has an account', async () => {
    expect(await service.identify('Owner@Acme.in')).toEqual({ status: 'existing' });
    expect(await service.identify('someone@new.in')).toEqual({ status: 'new' });
  });

  it('does not send a sign-up code to an email that already has an account', async () => {
    await expect(service.requestCode('owner@acme.in')).rejects.toBeInstanceOf(ConflictException);
    expect(sentEmails).toHaveLength(0);
  });

  it('ignores bots that fill in the hidden field', async () => {
    expect(await service.identify('owner@acme.in', 'http://spam')).toEqual({ status: 'new' });
    expect(await service.requestCode('bot@spam.in', undefined, undefined, 'http://spam')).toMatchObject({ sent: true });
    expect(sentEmails).toHaveLength(0);
  });

  it('waits 60 seconds before sending another code', async () => {
    await service.requestCode('new@example.com');
    await expect(service.requestCode('new@example.com')).rejects.toBeInstanceOf(HttpException);
    expect(sentEmails).toHaveLength(1);
  });

  it('rejects a wrong code and locks the code after 5 wrong tries', async () => {
    await service.requestCode('new@example.com');
    const right = codeFromLastEmail();
    const wrong = right === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++) {
      await expect(service.verifyCode('new@example.com', wrong)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(service.verifyCode('new@example.com', right)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('hides the pages for goods when the company does not handle goods', async () => {
    await service.complete(companyBody(await verifiedToken(), { businessTypes: ['it', 'marketing'] }) as any);
    expect(db.tenants[0]).toMatchObject({ businessTypes: ['it', 'marketing'], hiddenPages: ['orders', 'shipments', 'inventory', 'suppliers'] });
  });

  it('shows every page when products is chosen', async () => {
    await service.complete(companyBody(await verifiedToken(), { businessTypes: ['products', 'it'] }) as any);
    expect(db.tenants[0].hiddenPages).toEqual([]);
  });

  it('shows every page when no company type is chosen', async () => {
    await service.complete(companyBody(await verifiedToken()) as any);
    expect(db.tenants[0]).toMatchObject({ businessTypes: [], hiddenPages: [] });
  });

  it('creates a trial company and its administrator after the code is verified', async () => {
    const token = await verifiedToken();
    const before = Date.now();
    const res = await service.complete(companyBody(token) as any);

    expect(res).toMatchObject({ success: true, companyCode: 'ASHA', email: 'new@example.com' });
    const tenant = db.tenants[0];
    expect(tenant.signupSource).toBe('self_signup');
    expect(tenant.status).toBe('active');
    expect(tenant.state).toBe('Karnataka');
    expect(tenant.termsAcceptedAt).toBeInstanceOf(Date);
    const days = (tenant.trialEndsAt.getTime() - before) / 86400000;
    expect(days).toBeGreaterThan(TRIAL_DAYS - 0.01);
    expect(days).toBeLessThan(TRIAL_DAYS + 0.01);

    const admin = db.users.find((u) => u.email === 'new@example.com');
    expect(admin).toMatchObject({ role: 'tenant_admin', employeeCode: 'ASHA-SA-001', phone: '+91 9876543210', mustResetPassword: false });
    expect(admin.passwordHash).not.toContain('Blue-Harbor');
    expect(db.warehouses).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'TENANT_SELF_SIGNUP' });
  });

  it('accepts each sign-up token only once', async () => {
    const token = await verifiedToken();
    await service.complete(companyBody(token) as any);
    await expect(service.complete(companyBody(token, { companyCode: 'ASHA2' }) as any)).rejects.toBeInstanceOf(ConflictException);
    expect(db.tenants).toHaveLength(1);
  });

  it('refuses a company code that is already used', async () => {
    db.tenants.push({ id: 'x', code: 'ASHA', slug: 'asha' });
    const token = await verifiedToken();
    await expect(service.complete(companyBody(token) as any)).rejects.toMatchObject({ response: { code: 'COMPANY_CODE_TAKEN' } });
  });

  it('refuses a forged or wrong-purpose token', async () => {
    const forged = jwt.sign({ purpose: 'company_selection', email: 'x@y.in', jti: 'j' }, { secret: process.env.JWT_SECRET });
    await expect(service.complete(companyBody(forged) as any)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.complete(companyBody('not-a-token') as any)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('checks terms, mobile number, GSTIN and password strength', async () => {
    const token = await verifiedToken();
    await expect(service.complete(companyBody(token, { acceptTerms: false }) as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.complete(companyBody(token, { phone: '12345' }) as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.complete(companyBody(token, { gstin: 'NOTAGSTIN' }) as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.complete(companyBody(token, { password: 'short' }) as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.tenants).toHaveLength(0);
  });
});

describe('Trial helpers', () => {
  it('treats a company as expired only after its trial end date', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    expect(isTrialExpired({ trialEndsAt: null }, now)).toBe(false);
    expect(isTrialExpired({ trialEndsAt: '2026-12-18T11:00:00Z' }, now)).toBe(false);
    expect(isTrialExpired({ trialEndsAt: '2026-12-18T09:00:00Z' }, now)).toBe(true);
    expect(isTrialExpired(null, now)).toBe(false);
  });

  it('formats codes and phone numbers', () => {
    expect(slugFromCode('ACME 1')).toBe('acme-1');
    expect(formatIndianPhone('098765-43210')).toBe('+91 9876543210');
    expect(formatIndianPhone('')).toBeNull();
  });
});
