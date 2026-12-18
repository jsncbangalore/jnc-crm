import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { platformMay } from './platform-owner.guard';

const DAY = 86400000;
const n = (v: unknown) => Number(v || 0); // counts come back from SQL as bigint

/** Monday 00:00 UTC of the week of `d` (the same as date_trunc('week') in the database) */
const weekStart = (d: Date) => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; };
const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const key = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

/** Numbers for the platform Reports page. Internal (platform owner) and removed companies are left out. */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Sign-ins, active people, leads, quotations and invoices per week, for all companies and for each company */
  async usage(weeks: number) {
    const from = weekStart(new Date(Date.now() - (weeks - 1) * 7 * DAY));
    const starts = Array.from({ length: weeks }, (_, i) => key(new Date(from.getTime() + i * 7 * DAY)));
    type Row = { tenantId: string; week: Date; c: bigint; p?: bigint };
    const [signIns, leads, quotations, invoices, tenants] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`SELECT a."tenantId", date_trunc('week', a."timestamp") AS week, COUNT(*) AS c, COUNT(DISTINCT a."actorId") AS p
        FROM "AuditLog" a JOIN "Tenant" t ON t.id = a."tenantId" WHERE a.action = 'LOGIN_SUCCESS' AND a."timestamp" >= ${from} AND t."isInternal" = false AND t."deletedAt" IS NULL
        GROUP BY 1, 2`,
      this.prisma.$queryRaw<Row[]>`SELECT "tenantId", date_trunc('week', "createdAt") AS week, COUNT(*) AS c FROM "Lead" WHERE "createdAt" >= ${from} AND "deletedAt" IS NULL GROUP BY 1, 2`,
      this.prisma.$queryRaw<Row[]>`SELECT "tenantId", date_trunc('week', "createdAt") AS week, COUNT(*) AS c FROM "Quotation" WHERE "createdAt" >= ${from} AND "deletedAt" IS NULL GROUP BY 1, 2`,
      this.prisma.$queryRaw<Row[]>`SELECT "tenantId", date_trunc('week', "createdAt") AS week, COUNT(*) AS c FROM "Invoice" WHERE "createdAt" >= ${from} AND "isVoided" = false AND "docType" <> 'purchase_order' GROUP BY 1, 2`,
      this.prisma.tenant.findMany({ where: { isInternal: false, deletedAt: null }, select: { id: true, name: true, code: true, users: { where: { deletedAt: null }, select: { lastLoginAt: true } } } }),
    ]);
    // Active people over the whole time: one person counts once, also when they signed in every week
    const people = await this.prisma.$queryRaw<{ tenantId: string; p: bigint }[]>`SELECT a."tenantId", COUNT(DISTINCT a."actorId") AS p FROM "AuditLog" a
      WHERE a.action = 'LOGIN_SUCCESS' AND a."timestamp" >= ${from} GROUP BY 1`;
    const known = new Map(tenants.map((t) => [t.id, t]));
    const blank = () => ({ signIns: 0, activePeople: 0, leads: 0, quotations: 0, invoices: 0 });
    const byCompany = new Map<string, { total: ReturnType<typeof blank>; weekly: number[] }>();
    const all = starts.map((start) => ({ start, ...blank() }));
    const add = (rows: Row[], field: keyof ReturnType<typeof blank>) => {
      for (const r of rows) {
        if (!known.has(r.tenantId)) continue;
        const w = starts.indexOf(key(r.week));
        if (w < 0) continue;
        const c = byCompany.get(r.tenantId) || { total: blank(), weekly: starts.map(() => 0) };
        c.total[field] += n(r.c);
        all[w][field] += n(r.c);
        if (field === 'signIns') { c.weekly[w] += n(r.c); all[w].activePeople += n(r.p); }
        byCompany.set(r.tenantId, c);
      }
    };
    add(signIns, 'signIns'); add(leads, 'leads'); add(quotations, 'quotations'); add(invoices, 'invoices');
    for (const r of people) { const c = byCompany.get(r.tenantId); if (c) c.total.activePeople = n(r.p); }
    const companies = tenants.map((t) => {
      const c = byCompany.get(t.id) || { total: blank(), weekly: starts.map(() => 0) };
      const seen = t.users.map((u) => u.lastLoginAt?.getTime() || 0).reduce((a, b) => Math.max(a, b), 0);
      return { id: t.id, name: t.name, code: t.code, people: t.users.length, ...c.total, weekly: c.weekly, lastSignInAt: seen ? new Date(seen) : null };
    }).sort((a, b) => b.signIns - a.signIns || b.leads - a.leads || a.name.localeCompare(b.name));
    return { weeks: all, companies, unused: companies.filter((c) => c.signIns === 0).length };
  }

  /** New companies, trials that became full accounts, lost companies and companies in use, for the last 12 months */
  async growth() {
    const from = monthStart(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 11, 1)));
    const months = Array.from({ length: 12 }, (_, i) => key(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1))));
    type Row = { month: Date; c: bigint };
    const [created, website, converted, lost, trialEnded, before] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('month', "createdAt") AS month, COUNT(*) AS c FROM "Tenant" WHERE "isInternal" = false AND "createdAt" >= ${from} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('month', "createdAt") AS month, COUNT(*) AS c FROM "Tenant" WHERE "isInternal" = false AND "signupSource" = 'self_signup' AND "createdAt" >= ${from} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('month', "timestamp") AS month, COUNT(DISTINCT "targetTenantId") AS c FROM "PlatformAuditLog" WHERE action = 'END_TRIAL' AND "timestamp" >= ${from} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('month', "timestamp") AS month, COUNT(DISTINCT "targetTenantId") AS c FROM "PlatformAuditLog" WHERE action IN ('DELETE_TENANT', 'PERMANENT_DELETE_TENANT') AND "timestamp" >= ${from} GROUP BY 1`,
      this.prisma.$queryRaw<Row[]>`SELECT date_trunc('month', "trialEndsAt") AS month, COUNT(*) AS c FROM "Tenant" WHERE "isInternal" = false AND "deletedAt" IS NULL AND "trialEndsAt" >= ${from} AND "trialEndsAt" <= now() GROUP BY 1`,
      this.prisma.tenant.findMany({ where: { isInternal: false }, select: { createdAt: true, deletedAt: true } }),
    ]);
    const pick = (rows: Row[]) => { const m = new Map(rows.map((r) => [key(r.month), n(r.c)])); return (k: string) => m.get(k) || 0; };
    const [c, w, v, l, e] = [pick(created), pick(website), pick(converted), pick(lost), pick(trialEnded)];
    return {
      months: months.map((k, i) => {
        const end = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i + 1, 1)).getTime();
        const inUse = before.filter((t) => t.createdAt.getTime() < end && (!t.deletedAt || t.deletedAt.getTime() >= end)).length;
        return { month: k, newCompanies: c(k), fromWebsite: w(k), becamePaying: v(k), lost: l(k), trialsEndedUnpaid: e(k), inUseAtEnd: inUse };
      }),
    };
  }

  /** Feedback and errors: how much, from whom, where, and how fast the team answers. Only the parts this person may see. */
  async support(user: any) {
    const since90 = new Date(Date.now() - 90 * DAY);
    const since30 = new Date(Date.now() - 30 * DAY);
    const out: Record<string, unknown> = {};
    if (platformMay(user, 'feedback')) {
      const first = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 11, 1));
      const [byKind, open, byCompany, answered] = await Promise.all([
        this.prisma.$queryRaw<{ month: Date; kind: string; c: bigint }[]>`SELECT date_trunc('month', "createdAt") AS month, kind, COUNT(*) AS c FROM "Feedback" WHERE "createdAt" >= ${first} GROUP BY 1, 2`,
        this.prisma.feedback.groupBy({ by: ['status'], _count: true }),
        this.prisma.$queryRaw<{ id: string; name: string; c: bigint }[]>`SELECT t.id, t.name, COUNT(*) AS c FROM "Feedback" f JOIN "Tenant" t ON t.id = f."tenantId" WHERE f."createdAt" >= ${since90} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10`,
        // hours from the feedback to the team's first answer the person could read
        this.prisma.$queryRaw<{ hours: number | null; answered: bigint; total: bigint }[]>`SELECT AVG(EXTRACT(EPOCH FROM (m.first - f."createdAt")) / 3600) AS hours, COUNT(m.first) AS answered, COUNT(*) AS total
          FROM "Feedback" f LEFT JOIN (SELECT "feedbackId", MIN("createdAt") AS first FROM "FeedbackMessage" WHERE "fromPlatform" = true AND internal = false GROUP BY 1) m ON m."feedbackId" = f.id
          WHERE f."createdAt" >= ${since90}`,
      ]);
      // all 12 months, also the quiet ones, so the chart keeps its shape
      const months = new Map<string, Record<string, number>>(Array.from({ length: 12 }, (_, i) => [key(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1))), {}]));
      for (const r of byKind) { const k = key(r.month); if (months.has(k)) months.set(k, { ...months.get(k), [r.kind]: n(r.c) }); }
      out.feedback = {
        months: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, kinds]) => ({ month, problem: kinds.problem || 0, idea: kinds.idea || 0, question: kinds.question || 0 })),
        open: Object.fromEntries(open.map((o) => [o.status, o._count])),
        byCompany: byCompany.map((r) => ({ id: r.id, name: r.name, count: n(r.c) })),
        answerHours: answered[0]?.hours == null ? null : Math.round(Number(answered[0].hours) * 10) / 10,
        answered: n(answered[0]?.answered), total: n(answered[0]?.total),
      };
    }
    if (platformMay(user, 'errors')) {
      const [days, pages, companies] = await Promise.all([
        this.prisma.$queryRaw<{ day: Date; c: bigint }[]>`SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS c FROM "ClientError" WHERE "createdAt" >= ${since30} GROUP BY 1`,
        this.prisma.$queryRaw<{ page: string | null; c: bigint }[]>`SELECT page, COUNT(*) AS c FROM "ClientError" WHERE "createdAt" >= ${since30} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
        this.prisma.$queryRaw<{ id: string; name: string; c: bigint }[]>`SELECT t.id, t.name, COUNT(*) AS c FROM "ClientError" e JOIN "Tenant" t ON t.id = e."tenantId" WHERE e."createdAt" >= ${since30} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10`,
      ]);
      const per = new Map(days.map((d) => [key(d.day), n(d.c)]));
      const start = new Date(Date.UTC(since30.getUTCFullYear(), since30.getUTCMonth(), since30.getUTCDate()));
      out.errors = {
        days: Array.from({ length: 31 }, (_, i) => { const k = key(new Date(start.getTime() + i * DAY)); return { day: k, count: per.get(k) || 0 }; }),
        pages: pages.map((p) => ({ page: p.page || 'Not known', count: n(p.c) })),
        companies: companies.map((c) => ({ id: c.id, name: c.name, count: n(c.c) })),
      };
    }
    return out;
  }
}
