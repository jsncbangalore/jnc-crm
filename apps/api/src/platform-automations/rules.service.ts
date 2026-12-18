import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AutomationsService } from './automations.service';

const DAY = 86400000;
const EVERY = 15 * 60 * 1000;
const MAX_PER_CHECK = 50; // a rule never does more than this in one check

export const TRIGGERS = ['company_created', 'trial_ends_in', 'trial_ended', 'quiet', 'feedback'] as const;
export type Trigger = (typeof TRIGGERS)[number];
export type Action =
  | { type: 'email_admin'; subject: string; message: string }
  | { type: 'email_team'; roles: string[]; subject: string; message: string }
  | { type: 'add_note'; text: string; callInDays?: number };
interface OnlyIf { source?: 'website' | 'team'; kind?: 'problem' | 'idea' | 'question' }
export interface RuleInput { name: string; trigger: Trigger; days?: number | null; onlyIf?: OnlyIf; actions: Action[] }

/** What a rule acts on: one company, and for feedback also the feedback */
interface Hit {
  tenant: { id: string; name: string; code: string; trialEndsAt: Date | null };
  admin: { name: string; email: string } | null;
  key: string; // what makes this hit "the same one" again, so it runs once
  feedback?: { id: string; kind: string; text: string; userName: string };
}

const ROLES = ['owner', 'support', 'sales', 'technical'];
const dateText = (d: Date | null) => (d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');

/**
 * "When this happens, do that": rules made by the platform team.
 * Time and company rules are checked every 15 minutes; feedback rules run when the feedback arrives.
 * Every action runs once for the same company and moment (PlatformAutomationSend.dedupeKey).
 */
@Injectable()
export class RulesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RulesService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  now = () => new Date();

  constructor(private readonly prisma: PrismaService, private readonly automations: AutomationsService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), EVERY);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  // ─── Saving ───────────────────────────────────────────────────────────────

  /** Plain checks with plain sentences; nothing unknown is kept */
  clean(input: RuleInput): Omit<RuleInput, 'onlyIf'> & { onlyIf: OnlyIf } {
    const name = String(input?.name || '').trim();
    if (!name || name.length > 80) throw new BadRequestException('Give the rule a name of up to 80 letters.');
    if (!TRIGGERS.includes(input.trigger)) throw new BadRequestException('Choose when the rule runs.');
    const needsDays = input.trigger === 'trial_ends_in' || input.trigger === 'quiet';
    const days = needsDays ? Number(input.days) : null;
    if (needsDays && (!Number.isInteger(days) || days! < 1 || days! > 60)) throw new BadRequestException('Days must be a whole number from 1 to 60.');
    const onlyIf: OnlyIf = {};
    if (input.onlyIf?.source && ['website', 'team'].includes(input.onlyIf.source) && input.trigger !== 'feedback') onlyIf.source = input.onlyIf.source;
    if (input.onlyIf?.kind && ['problem', 'idea', 'question'].includes(input.onlyIf.kind) && input.trigger === 'feedback') onlyIf.kind = input.onlyIf.kind;
    if (!Array.isArray(input.actions) || input.actions.length < 1 || input.actions.length > 5) throw new BadRequestException('Add one to five things the rule does.');
    const text = (v: unknown, max: number, what: string) => {
      const t = String(v ?? '').trim();
      if (!t || t.length > max) throw new BadRequestException(`Write the ${what} (up to ${max} letters).`);
      return t;
    };
    const actions: Action[] = input.actions.map((a: any) => {
      if (a?.type === 'email_admin') return { type: 'email_admin', subject: text(a.subject, 150, 'email subject'), message: text(a.message, 2000, 'email text') };
      if (a?.type === 'email_team') {
        const roles = Array.isArray(a.roles) ? a.roles.filter((r: string) => ROLES.includes(r)) : [];
        if (!roles.length) throw new BadRequestException('Choose who in the platform team gets the email.');
        return { type: 'email_team', roles, subject: text(a.subject, 150, 'email subject'), message: text(a.message, 2000, 'email text') };
      }
      if (a?.type === 'add_note') {
        const callInDays = a.callInDays === undefined || a.callInDays === null || a.callInDays === '' ? undefined : Number(a.callInDays);
        if (callInDays !== undefined && (!Number.isInteger(callInDays) || callInDays < 0 || callInDays > 60)) throw new BadRequestException('"Call again in" must be 0 to 60 days.');
        return { type: 'add_note', text: text(a.text, 500, 'note'), ...(callInDays !== undefined ? { callInDays } : {}) };
      }
      throw new BadRequestException('This action does not exist.');
    });
    return { name, trigger: input.trigger, days, onlyIf, actions };
  }

  private shape(r: any) {
    return { ...r, onlyIf: JSON.parse(r.onlyIf || '{}'), actions: JSON.parse(r.actions || '[]') };
  }

  async list() {
    const rules = await this.prisma.platformRule.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } });
    const runs = rules.length ? await this.prisma.platformAutomationSend.findMany({ where: { OR: rules.map((r) => ({ dedupeKey: { startsWith: `rule:${r.id}:` } })) }, orderBy: { createdAt: 'desc' }, take: 300 }) : [];
    return Promise.all(rules.map(async (r) => ({ ...this.shape(r), matches: await this.matchesNow(r), runs: runs.filter((x) => x.dedupeKey.startsWith(`rule:${r.id}:`)).slice(0, 20) })));
  }

  async create(input: RuleInput, user: any) {
    const c = this.clean(input);
    await this.prisma.platformRule.create({ data: { ...c, onlyIf: JSON.stringify(c.onlyIf), actions: JSON.stringify(c.actions), createdById: user.id, createdByName: user.name || 'Platform team' } });
    return this.list();
  }

  private async get(id: string) {
    const r = await this.prisma.platformRule.findFirst({ where: { id, deletedAt: null } });
    if (!r) throw new NotFoundException('This rule was not found.');
    return r;
  }

  /** Changing a rule switches it off: it is switched on again on purpose, after looking at what it matches */
  async update(id: string, input: RuleInput, user: any) {
    await this.get(id);
    const c = this.clean(input);
    await this.prisma.platformRule.update({ where: { id }, data: { ...c, onlyIf: JSON.stringify(c.onlyIf), actions: JSON.stringify(c.actions), enabled: false, updatedByName: user.name || 'Platform team' } });
    return this.list();
  }

  async setEnabled(id: string, enabled: boolean, user: any) {
    const r = await this.get(id);
    await this.prisma.platformRule.update({ where: { id }, data: { enabled, updatedByName: user.name || 'Platform team', ...(enabled && !r.enabled ? { enabledAt: this.now() } : {}) } });
    return this.list();
  }

  async remove(id: string) {
    await this.get(id);
    await this.prisma.platformRule.update({ where: { id }, data: { deletedAt: this.now(), enabled: false } });
    return this.list();
  }

  // ─── Finding what a rule acts on ─────────────────────────────────────────

  private companies(where: any, take = 500) {
    return this.prisma.tenant.findMany({
      where: { isInternal: false, isDemo: false, deletedAt: null, status: 'active', ...where },
      orderBy: { createdAt: 'desc' },
      take,
      select: {
        id: true, name: true, code: true, trialEndsAt: true, signupSource: true, createdAt: true,
        users: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { name: true, email: true, role: true, isActive: true, lastLoginAt: true } },
      },
    });
  }

  /** Companies this rule acts on now. For "company signs up" only companies made after the rule was switched on (or, for the preview, in the last 2 days). */
  private async hits(r: { id: string; trigger: string; days: number | null; onlyIf: string | null; enabledAt: Date | null }): Promise<Hit[]> {
    const only: OnlyIf = JSON.parse(r.onlyIf || '{}');
    const now = this.now().getTime();
    const source = only.source === 'website' ? { signupSource: 'self_signup' } : only.source === 'team' ? { NOT: { signupSource: 'self_signup' } } : {};
    let rows: Awaited<ReturnType<RulesService['companies']>> = [];
    let key: (t: (typeof rows)[number]) => string = (t) => t.id;
    if (r.trigger === 'company_created') {
      const from = r.enabledAt && r.enabledAt.getTime() > now - 2 * DAY ? r.enabledAt : new Date(now - 2 * DAY);
      rows = await this.companies({ ...source, createdAt: { gte: from } });
    } else if (r.trigger === 'trial_ends_in') {
      const d = r.days || 1;
      rows = await this.companies({ ...source, trialEndsAt: { gt: new Date(now + (d - 1) * DAY), lte: new Date(now + d * DAY) } });
      key = (t) => `${t.id}:${t.trialEndsAt!.toISOString().slice(0, 10)}`;
    } else if (r.trigger === 'trial_ended') {
      rows = await this.companies({ ...source, trialEndsAt: { gt: new Date(now - 2 * DAY), lte: new Date(now) } });
      key = (t) => `${t.id}:${t.trialEndsAt!.toISOString().slice(0, 10)}`;
    } else if (r.trigger === 'quiet') {
      const since = new Date(now - (r.days || 7) * DAY);
      rows = await this.companies({ ...source, createdAt: { lt: since }, users: { none: { deletedAt: null, lastLoginAt: { gte: since } } } });
      // once per quiet time: when someone signs in and the company goes quiet again, the rule runs again
      key = (t) => { const last = t.users.map((u) => u.lastLoginAt?.getTime() || 0).reduce((a, b) => Math.max(a, b), 0); return `${t.id}:${last ? new Date(last).toISOString().slice(0, 10) : 'never'}`; };
    }
    return rows.map((t) => {
      const admin = t.users.find((u) => u.isActive && ['administrator', 'tenant_admin', 'admin'].includes(u.role)) || null;
      return { tenant: t, admin: admin && { name: admin.name, email: admin.email }, key: key(t) };
    });
  }

  /** For the page: how many companies the rule would act on right now (already done ones left out) */
  private async matchesNow(r: any) {
    if (r.trigger === 'feedback') return { count: null, names: [] as string[] };
    const hits = await this.hits(r);
    const done = await this.doneKeys(r.id, hits);
    const left = hits.filter((h) => !done.has(h.key));
    return { count: left.length, names: left.slice(0, 10).map((h) => h.tenant.name) };
  }

  /** Hits that are done: their first action ran, or failed 3 times (a broken address is not tried forever) */
  private async doneKeys(ruleId: string, hits: Hit[]) {
    const done = new Set<string>();
    if (!hits.length) return done;
    const first = new Map(hits.map((h) => [`rule:${ruleId}:${h.key}:0`, h.key]));
    const rows = await this.prisma.platformAutomationSend.findMany({ where: { OR: [...first.keys()].map((k) => ({ dedupeKey: { startsWith: k } })) }, select: { dedupeKey: true } });
    const fails = new Map<string, number>();
    for (const r of rows) {
      const [base, fail] = r.dedupeKey.split('#fail');
      const key = first.get(base);
      if (!key) continue; // another action of the same hit
      if (fail === undefined) done.add(key);
      else if ((fails.set(key, (fails.get(key) || 0) + 1).get(key) || 0) >= 3) done.add(key);
    }
    return done;
  }

  // ─── Doing ────────────────────────────────────────────────────────────────

  async tick() {
    if (this.busy) return { done: 0 };
    this.busy = true;
    let done = 0;
    try {
      const rules = await this.prisma.platformRule.findMany({ where: { enabled: true, deletedAt: null, trigger: { not: 'feedback' } } });
      for (const r of rules) {
        const hits = await this.hits(r);
        const already = await this.doneKeys(r.id, hits);
        for (const h of hits.filter((x) => !already.has(x.key)).slice(0, MAX_PER_CHECK)) done += await this.run(r, h);
      }
    } catch (e: any) {
      this.logger.error(`Platform rules failed: ${e?.message}`);
    } finally {
      this.busy = false;
    }
    return { done };
  }

  /** Feedback rules: called when feedback arrives. Never stops the feedback from being saved. */
  async feedbackArrived(f: { id: string; kind: string; text: string; userName: string; tenantId: string }) {
    try {
      const rules = await this.prisma.platformRule.findMany({ where: { enabled: true, deletedAt: null, trigger: 'feedback' } });
      const fit = rules.filter((r) => { const k = (JSON.parse(r.onlyIf || '{}') as OnlyIf).kind; return !k || k === f.kind; });
      if (!fit.length) return;
      const [t] = await this.companies({ id: f.tenantId }, 1);
      if (!t) return;
      const admin = t.users.find((u) => u.isActive && ['administrator', 'tenant_admin', 'admin'].includes(u.role)) || null;
      for (const r of fit) await this.run(r, { tenant: t, admin: admin && { name: admin.name, email: admin.email }, key: `feedback-${f.id}`, feedback: f });
    } catch (e: any) {
      this.logger.error(`Feedback rules failed: ${e?.message}`);
    }
  }

  /** {company} {code} {admin} {trialEnd} {days} {person} {feedback} in subjects, emails and notes */
  private fill(text: string, r: { days: number | null }, h: Hit) {
    const words: Record<string, string> = {
      company: h.tenant.name, code: h.tenant.code, admin: h.admin?.name || 'there', trialEnd: dateText(h.tenant.trialEndsAt),
      days: String(r.days ?? ''), person: h.feedback?.userName || '', feedback: h.feedback?.text.slice(0, 400) || '',
    };
    return text.replace(/\{(\w+)\}/g, (all, k) => (k in words ? words[k] : all));
  }

  /** Runs every action of the rule once for this hit; the first action's key marks the hit as done */
  private async run(r: { id: string; name: string; days: number | null; actions: string }, h: Hit) {
    const actions: Action[] = JSON.parse(r.actions || '[]');
    let n = 0;
    for (const [i, a] of actions.entries()) {
      const dedupe = `rule:${r.id}:${h.key}:${i}`;
      if (await this.prisma.platformAutomationSend.findUnique({ where: { dedupeKey: dedupe } })) continue;
      if (a.type === 'add_note') {
        await this.prisma.tenantNote.create({ data: { tenantId: h.tenant.id, authorName: `Rule: ${r.name}`, text: this.fill(a.text, r, h), nextCallAt: a.callInDays !== undefined ? new Date(this.now().getTime() + a.callInDays * DAY) : null } });
        await this.prisma.platformAutomationSend.create({ data: { key: 'rule', dedupeKey: dedupe, tenantId: h.tenant.id, to: `Note on ${h.tenant.name}`, subject: this.fill(a.text, r, h).slice(0, 150), status: 'sent' } });
        n++;
        continue;
      }
      const subject = this.fill(a.subject, r, h);
      const lines = this.fill(a.message, r, h).split(/\n+/).filter(Boolean);
      const to = a.type === 'email_admin' ? (h.admin ? [{ key: dedupe, email: h.admin.email }] : []) : (await this.automations.team(a.roles)).map((p, j) => ({ key: j ? `${dedupe}:${p.id}` : dedupe, email: p.email }));
      if (!to.length) {
        await this.prisma.platformAutomationSend.create({ data: { key: 'rule', dedupeKey: dedupe, tenantId: h.tenant.id, to: '-', subject, status: 'failed', error: a.type === 'email_admin' ? 'The company has no administrator who can sign in.' : 'Nobody in the platform team has this access.' } }).catch(() => undefined);
        continue;
      }
      for (const p of to) {
        const link = a.type === 'email_team' && this.automations.base() ? { url: `${this.automations.base()}/platform/companies/${h.tenant.id}`, label: 'Open the company' } : undefined;
        if (await this.automations.send({ dedupe: p.key, tenantId: h.tenant.id, to: p.email, subject, ...this.automations.letter(subject, lines, link) })) n++;
      }
    }
    return n;
  }
}
