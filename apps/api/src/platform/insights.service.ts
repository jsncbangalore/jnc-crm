import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { mustBeAllowed } from './platform-owner.guard';

const DAY = 86400000;
const IST = 5.5 * 3600000;
const ROLE: Record<string, string> = { administrator: 'Administrator', tenant_admin: 'Administrator', sub_administrator: 'Sub-administrator', sales_representative: 'Sales', accountant: 'Accountant', finance_specialist: 'Finance', store_inventory_manager: 'Store', project_manager: 'Project manager', developer: 'Developer', developer_lead: 'Developer lead', employee: 'Employee' };
const dayText = (d: Date | null | undefined) => (d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '-');
const timeText = (d: Date | null | undefined) => (d ? d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '-');
const shortDay = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });
const ago = (d: Date | null | undefined, now: number) => { if (!d) return 'never'; const x = Math.floor((now - d.getTime()) / DAY); return x <= 0 ? 'today' : x === 1 ? 'yesterday' : `${x} days ago`; };

export const METRICS = ['companies', 'new', 'trials-ending', 'trials-ended', 'signed-in', 'calls', 'feedback', 'errors'] as const;
export type Metric = (typeof METRICS)[number];

export interface Row { label: string; value: number; companyId?: string }
export interface Insight {
  key: Metric; title: string; explain: string[];
  count: { now: number; before: number | null; beforeLabel: string; better: 'up' | 'down' };
  trend: { title: string; points: { label: string; value: number }[] };
  breakdowns: { title: string; rows: Row[] }[];
  table: { title: string; columns: { key: string; label: string; right?: boolean }[]; rows: { companyId?: string; link?: string; cells: Record<string, string | number> }[] };
  actions: { label: string; to: string }[];
}

/** One analysis page for each number on the platform Home page: what it means, now and before, over time, split up, and the list behind it */
@Injectable()
export class InsightsService {
  constructor(private readonly prisma: PrismaService) {}

  private live = { isInternal: false, deletedAt: null };

  /** Days in India time: `days` points back from today; each point is the start of a day */
  private days(dayStart: Date, count: number, forward = false) {
    return Array.from({ length: count }, (_, i) => new Date(dayStart.getTime() + (forward ? i : i - count + 1) * DAY));
  }

  private bucket(dates: (Date | null)[], starts: Date[]) {
    return starts.map((s) => ({ label: shortDay(new Date(s.getTime() + IST)), value: dates.filter((d) => d && d.getTime() >= s.getTime() && d.getTime() < s.getTime() + DAY).length }));
  }

  private top(map: Map<string, { value: number; companyId?: string }>, take = 10): Row[] {
    return [...map.entries()].map(([label, v]) => ({ label, ...v })).sort((a, b) => b.value - a.value).slice(0, take);
  }

  /** Counts by `key`; with `company`, by company (two companies can have the same name) */
  private count<T>(list: T[], key: (x: T) => string, company?: (x: T) => string) {
    const by = new Map<string, { label: string; value: number; companyId?: string }>();
    for (const x of list) {
      const id = company?.(x);
      const k = id || key(x) || 'Not known';
      const c = by.get(k) || { label: key(x) || 'Not known', value: 0, companyId: id };
      c.value++; by.set(k, c);
    }
    const m = new Map<string, { value: number; companyId?: string }>();
    const used = new Map<string, number>();
    for (const c of by.values()) {
      const seen = used.get(c.label) || 0; used.set(c.label, seen + 1);
      m.set(seen ? `${c.label} (${seen + 1})` : c.label, { value: c.value, companyId: c.companyId });
    }
    return m;
  }

  async get(metric: string, dayStart: Date, user: any): Promise<Insight> {
    if (!(METRICS as readonly string[]).includes(metric)) throw new NotFoundException('This number has no page.');
    if (metric === 'feedback') mustBeAllowed(user, 'feedback');
    if (metric === 'errors') mustBeAllowed(user, 'errors');
    return (this as any)[metric.replace(/-(\w)/g, (_: string, c: string) => c.toUpperCase())](dayStart);
  }

  private companyRows() {
    return this.prisma.tenant.findMany({
      where: this.live,
      select: {
        id: true, name: true, code: true, status: true, planTier: true, state: true, signupSource: true, businessTypes: true, trialEndsAt: true, createdAt: true,
        _count: { select: { users: true, leads: true, quotations: true, invoices: true } },
        users: { where: { deletedAt: null }, select: { lastLoginAt: true } },
      },
    });
  }
  private lastSeen(t: { users: { lastLoginAt: Date | null }[] }) {
    const x = t.users.map((u) => u.lastLoginAt?.getTime() || 0).reduce((a, b) => Math.max(a, b), 0);
    return x ? new Date(x) : null;
  }
  private use(last: Date | null, now: number) {
    return !last ? 'Never signed in' : now - last.getTime() <= 7 * DAY ? 'Used in the last 7 days' : now - last.getTime() <= 30 * DAY ? 'Quiet for 7 to 30 days' : 'Quiet for more than 30 days';
  }

  async companies(dayStart: Date): Promise<Insight> {
    const now = Date.now();
    const all = await this.companyRows();
    const active = all.filter((t) => t.status === 'active');
    const everything = await this.prisma.tenant.findMany({ where: { isInternal: false }, select: { createdAt: true, deletedAt: true } });
    const inUseAt = (t: number) => everything.filter((x) => x.createdAt.getTime() < t && (!x.deletedAt || x.deletedAt.getTime() >= t)).length;
    const weeks = Array.from({ length: 12 }, (_, i) => new Date(dayStart.getTime() - (11 - i) * 7 * DAY + DAY));
    return {
      key: 'companies', title: 'Companies in use',
      explain: [
        'Companies that use the CRM and are switched on. Deactivated companies and your own platform company are not counted; suspended ones are listed apart.',
        `${all.length - active.length} more ${all.length - active.length === 1 ? 'company is' : 'companies are'} suspended right now.`,
      ],
      count: { now: active.length, before: inUseAt(now - 30 * DAY), beforeLabel: '30 days ago', better: 'up' },
      trend: { title: 'Companies in use, each week (12 weeks)', points: weeks.map((w) => ({ label: shortDay(new Date(w.getTime() - DAY + IST)), value: inUseAt(w.getTime()) })) },
      breakdowns: [
        { title: 'Do they use it?', rows: this.top(this.count(active, (t) => this.use(this.lastSeen(t), now))) },
        { title: 'How they came', rows: this.top(this.count(active, (t) => (t.signupSource === 'self_signup' ? 'Signed up on the website' : 'Made by the platform team'))) },
        { title: 'Trial or full account', rows: this.top(this.count(active, (t) => (!t.trialEndsAt ? 'Full account' : t.trialEndsAt.getTime() > now ? 'On trial' : 'Trial ended'))) },
        { title: 'States (top 10)', rows: this.top(this.count(active, (t) => t.state || 'Not given')) },
      ],
      table: {
        title: 'All companies in use, most recently used first',
        columns: [{ key: 'name', label: 'Company' }, { key: 'use', label: 'Last sign-in' }, { key: 'people', label: 'People', right: true }, { key: 'leads', label: 'Leads', right: true }, { key: 'invoices', label: 'Invoices', right: true }, { key: 'plan', label: 'Account' }],
        rows: active.map((t) => ({ t, last: this.lastSeen(t) })).sort((a, b) => (b.last?.getTime() || 0) - (a.last?.getTime() || 0)).slice(0, 200).map(({ t, last }) => ({
          companyId: t.id, cells: { name: `${t.name} (${t.code})`, use: ago(last, now), people: t._count.users, leads: t._count.leads, invoices: t._count.invoices, plan: !t.trialEndsAt ? 'Full' : t.trialEndsAt.getTime() > now ? `Trial to ${dayText(t.trialEndsAt)}` : 'Trial ended' },
        })),
      },
      actions: [{ label: 'Open Companies', to: '/platform/companies' }, { label: 'See usage in Reports', to: '/platform/reports' }],
    };
  }

  async new(dayStart: Date): Promise<Insight> {
    const now = Date.now();
    const all = await this.prisma.tenant.findMany({
      where: { ...this.live, createdAt: { gte: new Date(now - 30 * DAY) } }, orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, code: true, state: true, signupSource: true, businessTypes: true, trialEndsAt: true, createdAt: true, _count: { select: { leads: true, quotations: true, invoices: true } }, users: { where: { deletedAt: null }, select: { lastLoginAt: true } } },
    });
    const week = all.filter((t) => t.createdAt.getTime() >= now - 7 * DAY);
    const before = all.filter((t) => t.createdAt.getTime() < now - 7 * DAY && t.createdAt.getTime() >= now - 14 * DAY).length;
    const steps = (list: typeof all) => [
      { label: 'Joined', value: list.length },
      { label: 'Signed in', value: list.filter((t) => this.lastSeen(t)).length },
      { label: 'Made a lead', value: list.filter((t) => t._count.leads > 0).length },
      { label: 'Made a quotation', value: list.filter((t) => t._count.quotations > 0).length },
      { label: 'Made an invoice', value: list.filter((t) => t._count.invoices > 0).length },
    ];
    return {
      key: 'new', title: 'New companies in the last 7 days',
      explain: ['Companies that joined in the last 7 days: signed up on the website, or made by the platform team.', 'The "first steps" show how far they got: a company that never made a lead may need a call.'],
      count: { now: week.length, before, beforeLabel: 'the 7 days before', better: 'up' },
      trend: { title: 'New companies each day (30 days)', points: this.bucket(all.map((t) => t.createdAt), this.days(dayStart, 30)) },
      breakdowns: [
        { title: 'First steps of the new companies (7 days)', rows: steps(week) },
        { title: 'How they came', rows: this.top(this.count(week, (t) => (t.signupSource === 'self_signup' ? 'Website' : 'Platform team'))) },
        { title: 'What they do', rows: this.top(this.count(week.flatMap((t) => (t.businessTypes.length ? t.businessTypes : ['Not chosen'])), (x) => ({ products: 'Products and trading', it: 'IT and services', marketing: 'Marketing' } as Record<string, string>)[x] || x)) },
        { title: 'States', rows: this.top(this.count(week, (t) => t.state || 'Not given')) },
      ],
      table: {
        title: 'New companies of the last 30 days',
        columns: [{ key: 'name', label: 'Company' }, { key: 'joined', label: 'Joined' }, { key: 'how', label: 'How' }, { key: 'steps', label: 'Got as far as' }, { key: 'last', label: 'Last sign-in' }],
        rows: all.map((t) => ({ companyId: t.id, cells: { name: `${t.name} (${t.code})`, joined: dayText(t.createdAt), how: t.signupSource === 'self_signup' ? 'Website' : 'Platform team', steps: t._count.invoices ? 'Invoice' : t._count.quotations ? 'Quotation' : t._count.leads ? 'Lead' : this.lastSeen(t) ? 'Signed in' : 'Nothing yet', last: ago(this.lastSeen(t), now) } })),
      },
      actions: [{ label: 'Open Sign-ups', to: '/platform/signups?days=7' }, { label: 'Make a welcome-call rule', to: '/platform/automations' }],
    };
  }

  private async trialCompanies(where: any) {
    const list = await this.prisma.tenant.findMany({
      where: { ...this.live, status: 'active', ...where }, orderBy: { trialEndsAt: 'asc' },
      select: { id: true, name: true, code: true, trialEndsAt: true, signupSource: true, _count: { select: { leads: true, invoices: true } }, users: { where: { deletedAt: null }, select: { lastLoginAt: true } }, platformNotes: { orderBy: { createdAt: 'desc' }, take: 1, select: { text: true } } },
    });
    return list;
  }

  async trialsEnding(dayStart: Date): Promise<Insight> {
    const now = Date.now();
    const soon = await this.trialCompanies({ trialEndsAt: { gt: new Date(now), lte: new Date(now + 14 * DAY) } });
    const three = soon.filter((t) => t.trialEndsAt!.getTime() <= now + 3 * DAY);
    return {
      key: 'trials-ending', title: 'Trials ending in 3 days',
      explain: ['Companies whose free trial ends in the next 3 days. After that, their people cannot sign in until you make them a full account.', 'A company that uses the CRM a lot is a good one to call first.'],
      count: { now: three.length, before: soon.length - three.length, beforeLabel: 'end in 4 to 14 days', better: 'down' },
      trend: { title: 'Trials ending on each of the next 14 days', points: this.bucket(soon.map((t) => t.trialEndsAt), this.days(dayStart, 14, true)) },
      breakdowns: [
        { title: 'Do they use it? (ending in 3 days)', rows: this.top(this.count(three, (t) => this.use(this.lastSeen(t), now))) },
        { title: 'How they came', rows: this.top(this.count(three, (t) => (t.signupSource === 'self_signup' ? 'Website' : 'Platform team'))) },
      ],
      table: {
        title: 'Trials ending in the next 14 days',
        columns: [{ key: 'name', label: 'Company' }, { key: 'ends', label: 'Trial ends' }, { key: 'last', label: 'Last sign-in' }, { key: 'leads', label: 'Leads', right: true }, { key: 'note', label: 'Last note' }],
        rows: soon.map((t) => ({ companyId: t.id, cells: { name: `${t.name} (${t.code})`, ends: dayText(t.trialEndsAt), last: ago(this.lastSeen(t), now), leads: t._count.leads, note: t.platformNotes[0]?.text || '-' } })),
      },
      actions: [{ label: 'Open these in Sign-ups', to: '/platform/signups?show=ending' }, { label: 'Trial reminder emails', to: '/platform/automations' }],
    };
  }

  async trialsEnded(dayStart: Date): Promise<Insight> {
    const now = Date.now();
    const ended = await this.trialCompanies({ trialEndsAt: { lte: new Date(now) } });
    const weeks = Array.from({ length: 12 }, (_, i) => new Date(dayStart.getTime() - (11 - i) * 7 * DAY));
    return {
      key: 'trials-ended', title: 'Trials ended, not paid',
      explain: ['Companies whose trial ended and that you did not make a full account. Their people cannot sign in now; all their data is still there.', 'Making them a full account (Trial → "Make it a full account") lets them in again at once.'],
      count: { now: ended.length, before: ended.filter((t) => t.trialEndsAt!.getTime() < now - 7 * DAY).length, beforeLabel: 'a week ago', better: 'down' },
      trend: { title: 'Trials that ended each week (12 weeks)', points: weeks.map((w) => ({ label: shortDay(new Date(w.getTime() + IST)), value: ended.filter((t) => t.trialEndsAt!.getTime() >= w.getTime() && t.trialEndsAt!.getTime() < w.getTime() + 7 * DAY).length })) },
      breakdowns: [
        { title: 'How long ago', rows: this.top(this.count(ended, (t) => { const d = (now - t.trialEndsAt!.getTime()) / DAY; return d <= 7 ? 'In the last 7 days' : d <= 30 ? '8 to 30 days ago' : 'More than 30 days ago'; })) },
        { title: 'Did they use it during the trial?', rows: this.top(this.count(ended, (t) => (t._count.invoices ? 'Made invoices' : t._count.leads ? 'Made leads' : this.lastSeen(t) ? 'Only signed in' : 'Never signed in'))) },
      ],
      table: {
        title: 'Ended trials',
        columns: [{ key: 'name', label: 'Company' }, { key: 'ended', label: 'Ended' }, { key: 'used', label: 'Leads / invoices' }, { key: 'note', label: 'Last note' }],
        rows: ended.map((t) => ({ companyId: t.id, cells: { name: `${t.name} (${t.code})`, ended: `${dayText(t.trialEndsAt)} (${ago(t.trialEndsAt, now)})`, used: `${t._count.leads} / ${t._count.invoices}`, note: t.platformNotes[0]?.text || '-' } })),
      },
      actions: [{ label: 'Open these in Sign-ups', to: '/platform/signups?show=ended&days=365' }],
    };
  }

  async signedIn(dayStart: Date): Promise<Insight> {
    const from = new Date(dayStart.getTime() - 29 * DAY);
    const logins = await this.prisma.$queryRaw<{ actorId: string; tenantId: string; t: Date }[]>`
      SELECT a."actorId", a."tenantId", a."timestamp" AS t FROM "AuditLog" a JOIN "Tenant" x ON x.id = a."tenantId"
      WHERE a.action = 'LOGIN_SUCCESS' AND a."timestamp" >= ${from} AND x."isInternal" = false AND x."deletedAt" IS NULL`;
    const starts = this.days(dayStart, 30);
    const per = starts.map((s) => new Set(logins.filter((l) => l.t.getTime() >= s.getTime() && l.t.getTime() < s.getTime() + DAY).map((l) => l.actorId)).size);
    const today = await this.prisma.user.findMany({
      where: { tenantId: { not: null }, deletedAt: null, lastLoginAt: { gte: dayStart }, tenant: this.live }, orderBy: { lastLoginAt: 'desc' },
      select: { name: true, role: true, lastLoginAt: true, tenant: { select: { id: true, name: true } } },
    });
    return {
      key: 'signed-in', title: 'People signed in today',
      explain: ['People of the companies who signed in today (India time). Each person counts once, also when they signed in many times.', 'The chart counts the people who signed in on each day of the last 30 days.'],
      count: { now: today.length, before: per[per.length - 2] ?? 0, beforeLabel: 'yesterday', better: 'up' },
      trend: { title: 'People who signed in each day (30 days)', points: starts.map((s, i) => ({ label: shortDay(new Date(s.getTime() + IST)), value: per[i] })) },
      breakdowns: [
        { title: 'Companies today', rows: this.top(this.count(today, (u) => u.tenant!.name, (u) => u.tenant!.id)) },
        { title: 'Roles today', rows: this.top(this.count(today, (u) => ROLE[u.role] || u.role)) },
        { title: 'Most active companies (30 days, people)', rows: await this.activeCompanies(logins) },
      ],
      table: {
        title: 'Signed in today',
        columns: [{ key: 'name', label: 'Person' }, { key: 'role', label: 'Role' }, { key: 'company', label: 'Company' }, { key: 'at', label: 'Last sign-in' }],
        rows: today.map((u) => ({ companyId: u.tenant!.id, cells: { name: u.name, role: ROLE[u.role] || u.role, company: u.tenant!.name, at: timeText(u.lastLoginAt) } })),
      },
      actions: [{ label: 'See usage in Reports', to: '/platform/reports' }],
    };
  }

  /** Companies by how many different people signed in */
  private async activeCompanies(logins: { actorId: string; tenantId: string }[]): Promise<Row[]> {
    const people = new Map<string, Set<string>>();
    for (const l of logins) people.set(l.tenantId, (people.get(l.tenantId) || new Set()).add(l.actorId));
    const top = [...people.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 10);
    const names = new Map((await this.prisma.tenant.findMany({ where: { id: { in: top.map(([id]) => id) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return top.map(([id, set]) => ({ label: names.get(id) || 'Not known', value: set.size, companyId: id }));
  }

  async calls(dayStart: Date): Promise<Insight> {
    const end = new Date(dayStart.getTime() + DAY - 1);
    const latest = await this.prisma.tenantNote.findMany({ where: { tenant: this.live }, orderBy: { createdAt: 'desc' }, distinct: ['tenantId'], select: { text: true, authorName: true, createdAt: true, nextCallAt: true, tenant: { select: { id: true, name: true, code: true } } } });
    const planned = latest.filter((x) => x.nextCallAt);
    const due = planned.filter((x) => x.nextCallAt! <= end);
    return {
      key: 'calls', title: 'Calls for today',
      explain: ['Each company\'s newest note can say "call again on" a day. Calls for today are those due today or earlier and not done yet.', 'A call is done when someone writes a new note on the company (with or without a new date).'],
      count: { now: due.length, before: due.filter((x) => x.nextCallAt! < dayStart).length, beforeLabel: 'of them are late', better: 'down' },
      trend: { title: 'Calls planned for the next 14 days', points: this.bucket(planned.map((x) => x.nextCallAt), this.days(dayStart, 14, true)) },
      breakdowns: [
        { title: 'Today or late', rows: this.top(this.count(due, (x) => (x.nextCallAt! < dayStart ? 'Late' : 'Today'))) },
        { title: 'Who planned them', rows: this.top(this.count(due, (x) => x.authorName)) },
      ],
      table: {
        title: 'Calls due',
        columns: [{ key: 'name', label: 'Company' }, { key: 'when', label: 'Call on' }, { key: 'note', label: 'Note' }, { key: 'by', label: 'Written by' }],
        rows: due.sort((a, b) => a.nextCallAt!.getTime() - b.nextCallAt!.getTime()).map((x) => ({ companyId: x.tenant.id, cells: { name: `${x.tenant.name} (${x.tenant.code})`, when: dayText(x.nextCallAt), note: x.text, by: x.authorName } })),
      },
      actions: [{ label: 'Open calls in Sign-ups', to: '/platform/signups?show=call' }, { label: 'Morning call email', to: '/platform/automations' }],
    };
  }

  async feedback(dayStart: Date): Promise<Insight> {
    const from = new Date(dayStart.getTime() - 29 * DAY);
    const [open, recent, answered] = await Promise.all([
      this.prisma.feedback.findMany({ where: { status: 'new' }, orderBy: { lastAt: 'asc' }, select: { id: true, kind: true, text: true, userName: true, createdAt: true, tenant: { select: { id: true, name: true } } } }),
      this.prisma.feedback.findMany({ where: { createdAt: { gte: from } }, select: { createdAt: true, kind: true, page: true } }),
      this.prisma.$queryRaw<{ hours: number | null }[]>`SELECT AVG(EXTRACT(EPOCH FROM (m.first - f."createdAt")) / 3600) AS hours FROM "Feedback" f
        JOIN (SELECT "feedbackId", MIN("createdAt") AS first FROM "FeedbackMessage" WHERE "fromPlatform" = true AND internal = false GROUP BY 1) m ON m."feedbackId" = f.id WHERE f."createdAt" >= ${from}`,
    ]);
    const kind: Record<string, string> = { problem: 'Problems', idea: 'Ideas', question: 'Questions' };
    const hours = answered[0]?.hours == null ? null : Math.round(Number(answered[0].hours) * 10) / 10;
    return {
      key: 'feedback', title: 'New feedback',
      explain: ['Feedback nobody has answered or started on yet. It stops being "new" when someone answers or sets it to Working on it.', hours == null ? 'No answers in the last 30 days yet.' : `In the last 30 days the first answer came after ${hours < 1 ? `${Math.round(hours * 60)} minutes` : `${hours} hours`} on average.`],
      count: { now: open.length, before: recent.length, beforeLabel: 'sent in 30 days', better: 'down' },
      trend: { title: 'Feedback sent each day (30 days)', points: this.bucket(recent.map((f) => f.createdAt), this.days(dayStart, 30)) },
      breakdowns: [
        { title: 'Kind (30 days)', rows: this.top(this.count(recent, (f) => kind[f.kind] || f.kind)) },
        { title: 'Pages it was sent from (30 days)', rows: this.top(this.count(recent, (f) => f.page || 'Not given')) },
        { title: 'Companies waiting', rows: this.top(this.count(open, (f) => f.tenant.name, (f) => f.tenant.id)) },
      ],
      table: {
        title: 'Waiting for an answer, oldest first',
        columns: [{ key: 'text', label: 'Feedback' }, { key: 'kind', label: 'Kind' }, { key: 'from', label: 'From' }, { key: 'sent', label: 'Sent' }],
        rows: open.map((f) => ({ link: `/platform/feedback?id=${f.id}`, cells: { text: f.text.slice(0, 140), kind: kind[f.kind]?.slice(0, -1) || f.kind, from: `${f.userName}, ${f.tenant.name}`, sent: timeText(f.createdAt) } })),
      },
      actions: [{ label: 'Answer feedback', to: '/platform/feedback' }, { label: 'Automatic reply', to: '/platform/automations' }],
    };
  }

  async errors(dayStart: Date): Promise<Insight> {
    const from = new Date(dayStart.getTime() - 29 * DAY);
    // Errors on platform pages are the platform team's own, not what customers saw
    const [list, team] = await Promise.all([this.prisma.clientError.findMany({ where: { createdAt: { gte: from }, NOT: { page: { startsWith: '/platform' } } }, orderBy: { createdAt: 'desc' }, select: { id: true, route: true, page: true, message: true, componentStack: true, createdAt: true, tenant: { select: { id: true, name: true } } } }),
      this.prisma.clientError.count({ where: { createdAt: { gte: dayStart }, page: { startsWith: '/platform' } } })]);
    const today = list.filter((e) => e.createdAt >= dayStart);
    const yesterday = list.filter((e) => e.createdAt >= new Date(dayStart.getTime() - DAY) && e.createdAt < dayStart).length;
    const status = (e: { componentStack: string | null }) => e.componentStack?.match(/Status:\s*(\d{3})/)?.[1];
    const what = (s?: string) => (!s ? 'In the page itself' : s === '401' ? 'Signed out (401)' : s === '403' ? 'Not allowed (403)' : s === '404' ? 'Not found (404)' : s === '429' ? 'Too many tries (429)' : s.startsWith('5') ? `Server problem (${s})` : `Answer ${s}`);
    return {
      key: 'errors', title: 'Errors people saw today',
      explain: ['Every time a person in a company saw an error, the CRM saves it with a support code. These are today\'s (India time).', 'Many "Not allowed" or "Signed out" errors are normal (for example an ended session). "Server problem" errors are the ones to fix first.', `Errors on the platform pages (your own team) are left out: ${team} today. The Errors page shows them too.`],
      count: { now: today.length, before: yesterday, beforeLabel: 'yesterday', better: 'down' },
      trend: { title: 'Errors each day (30 days)', points: this.bucket(list.map((e) => e.createdAt), this.days(dayStart, 30)) },
      breakdowns: [
        { title: 'What kind (today)', rows: this.top(this.count(today, (e) => what(status(e)))) },
        { title: 'Pages (today)', rows: this.top(this.count(today, (e) => e.page || 'Not known')) },
        { title: 'Companies (today)', rows: this.top(this.count(today.filter((e) => e.tenant), (e) => e.tenant!.name, (e) => e.tenant!.id)) },
        { title: 'Most common messages (today)', rows: this.top(this.count(today, (e) => e.message.slice(0, 80))) },
      ],
      table: {
        title: 'Today\'s errors, newest first (100 at most)',
        columns: [{ key: 'msg', label: 'What went wrong' }, { key: 'kind', label: 'Kind' }, { key: 'page', label: 'Page' }, { key: 'company', label: 'Company' }, { key: 'at', label: 'When' }],
        rows: today.slice(0, 100).map((e) => ({ companyId: e.tenant?.id, link: `/platform/errors?search=${encodeURIComponent(e.componentStack?.match(/SupportCode:\s*([\w-]+)/)?.[1] || e.id)}`, cells: { msg: e.message.slice(0, 120), kind: what(status(e)), page: e.page || '-', company: e.tenant?.name || 'Not signed in', at: timeText(e.createdAt) } })),
      },
      actions: [{ label: 'Open Errors', to: '/platform/errors' }, { label: 'Errors in Reports', to: '/platform/reports?tab=support' }],
    };
  }
}
