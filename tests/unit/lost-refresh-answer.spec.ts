import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as crypto from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../../apps/api/src/auth/auth.service';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const OTHER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

/** A small session table, enough for the renewal code. */
function setup() {
  let clock = Date.parse('2026-12-27T03:30:00Z');
  vi.useFakeTimers();
  vi.setSystemTime(clock);
  const wait = (ms: number) => vi.setSystemTime((clock += ms));
  const rows: any[] = [];
  const user: any = {
    id: 'u1', tenantId: 't1', email: 'a@demo.test', name: 'A', role: 'admin', isActive: true, tokenVersion: 0,
    tenant: { id: 't1', code: 'T', name: 'T', status: 'active', deletedAt: null, trialEndsAt: null },
  };
  const fits = (r: any, w: any) =>
    Object.entries(w).every(([k, v]: any) => (v && v.gt ? r[k] > v.gt : r[k] === v));
  const change = (r: any, data: any) => Object.assign(r, data, { updatedAt: new Date() });
  const audit = vi.fn(async () => ({}));
  const prisma: any = {
    refreshSession: {
      findUnique: async ({ where }: any) => { const r = rows.find((x) => fits(x, where)); return r ? { ...r } : null; },
      findFirst: async ({ where }: any) => rows.filter((x) => fits(x, where)).pop() ?? null,
      findMany: async ({ where }: any) => rows.filter((x) => fits(x, where)).map((r) => ({ ...r })),
      update: async ({ where, data }: any) => change(rows.find((x) => fits(x, where)), data),
      updateMany: async ({ where, data }: any) => { rows.filter((x) => fits(x, where)).forEach((r) => change(r, data)); return {}; },
      create: async ({ data }: any) => { rows.push({ id: `s${rows.length}`, createdAt: new Date(), updatedAt: new Date(), ...data }); },
    },
    user: {
      findFirst: async () => ({ ...user }),
      update: async () => { user.tokenVersion += 1; return user; },
    },
    auditLog: { create: audit },
  };
  const service: any = new AuthService(prisma, new JwtService({}), {} as any);
  service.getEffectivePages = async () => [];
  service.getHomePage = async () => 'dashboard';
  service.getRedirectPath = async () => '/dashboard';

  const first = service.generateTokens(user, 'fam', true).refreshToken as string;
  rows.push({
    id: 's0', userId: 'u1', tokenHash: hash(first), familyId: 'fam', isRevoked: false, userAgent: UA,
    deviceLabel: null, createdAt: new Date(), updatedAt: new Date(), expiresAt: new Date(clock + 7 * 86400000),
  });
  const renew = (token: string, ua = UA) => service.refreshToken(token, '127.0.0.1', ua, 'u1');
  return { service, rows, user, audit, first, renew, wait };
}

describe('renewal whose answer was lost', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'unit_test_secret_key_32_characters_min!!';
    process.env.JWT_REFRESH_SECRET = 'unit_test_refresh_key_32_characters_min!';
    return () => { vi.useRealTimers(); };
  });

  it('keeps the person signed in the next morning', async () => {
    const t = setup();
    t.wait(1000);
    await t.renew(t.first); // the answer never arrives
    t.wait(12 * 3600000);
    const again = await t.renew(t.first);
    expect(again.refreshToken).toBeTruthy();
    expect(t.user.tokenVersion).toBe(0);
    expect(t.audit).not.toHaveBeenCalled();
    t.wait(900000);
    expect((await t.renew(again.refreshToken)).refreshToken).toBeTruthy();
  });

  it('works when the answer is lost twice', async () => {
    const t = setup();
    for (let i = 0; i < 2; i++) { t.wait(3600000); await t.renew(t.first); }
    t.wait(3600000);
    expect((await t.renew(t.first)).refreshToken).toBeTruthy();
  });

  it('still stops an old token once the new one was used', async () => {
    const t = setup();
    t.wait(1000);
    const second = await t.renew(t.first);
    t.wait(60000);
    await t.renew(second.refreshToken);
    t.wait(60000);
    await expect(t.renew(t.first)).rejects.toThrow('reuse detected');
    expect(t.rows.every((r) => r.isRevoked)).toBe(true);
    expect(t.user.tokenVersion).toBe(1);
  });

  it('stops the login when a replaced token turns up: two people hold it', async () => {
    const t = setup();
    t.wait(1000);
    const real = await t.renew(t.first);
    t.wait(60000);
    await t.renew(t.first); // someone else with a copy of the old token
    t.wait(60000);
    await expect(t.renew(real.refreshToken)).rejects.toThrow('reuse detected');
    expect(t.rows.every((r) => r.isRevoked)).toBe(true);
  });

  it('does not help another kind of device, or a login that was signed out', async () => {
    const t = setup();
    t.wait(1000);
    const second = await t.renew(t.first);
    t.rows[0].deviceLabel = t.rows[1].deviceLabel;
    expect(second.refreshToken).toBeTruthy();
    t.wait(60000);
    await expect(t.renew(t.first, OTHER_UA)).rejects.toThrow('reuse detected');

    const out = setup();
    out.wait(1000);
    await out.renew(out.first);
    out.rows.forEach((r) => { r.isRevoked = true; });
    out.wait(60000);
    await expect(out.renew(out.first)).rejects.toThrow('reuse detected');
  });
});
