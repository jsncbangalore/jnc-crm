import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { getProductName } from '../common/brand';

const DAY = 86400000;
const EVERY = 15 * 60 * 1000;
const RETRIES = 3; // a failed email is tried again at the next checks, up to this many times
const IST = 5.5 * 3600000; // the summaries go out after 9:00 India time
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const indiaDay = (d = new Date()) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const dateText = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

export type AutomationKey = 'trial_reminders' | 'call_reminders' | 'quiet_companies' | 'feedback_reply';
export const AUTOMATIONS: { key: AutomationKey; title: string; text: string; to: string; settings?: Record<string, number> }[] = [
  { key: 'trial_reminders', title: 'Trial reminders', text: 'Email the company administrator 3 days before the trial ends, 1 day before, and on the day it ends.', to: 'Customers' },
  { key: 'call_reminders', title: 'Call reminders', text: 'Every morning after 9:00, email Sales and Owners the calls planned for today and the sign-ups of the last day.', to: 'Platform team: Owner, Sales' },
  { key: 'quiet_companies', title: 'Quiet companies', text: 'Every morning after 9:00, email Sales and Owners the companies where nobody signed in for some days.', to: 'Platform team: Owner, Sales', settings: { days: 7 } },
  { key: 'feedback_reply', title: 'Feedback received', text: 'When someone sends feedback, email them "we got your message", and tell Support and Owners.', to: 'The person and the platform team: Owner, Support' },
];

export interface Mail { dedupe: string; tenantId?: string; to: string; subject: string; text: string; html: string }

/**
 * Ready-made automations of the platform team. A check every 15 minutes sends what is due; each email goes once
 * (PlatformAutomationSend.dedupeKey). Switched-off automations send nothing.
 */
@Injectable()
export class AutomationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutomationsService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  now = () => new Date();

  constructor(private readonly prisma: PrismaService, private readonly mail: NotificationsService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), EVERY);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  base() {
    return (process.env.FRONTEND_URL || process.env.APP_URL || '').replace(/\/$/, '');
  }

  async state() {
    const rows = await this.prisma.platformAutomation.findMany();
    return AUTOMATIONS.map((a) => {
      const r = rows.find((x) => x.key === a.key);
      let settings = { ...(a.settings || {}) };
      try { settings = { ...settings, ...JSON.parse(r?.settings || '{}') }; } catch { /* keep the defaults */ }
      return { ...a, enabled: Boolean(r?.enabled), settings, updatedByName: r?.updatedByName || null, updatedAt: r?.updatedAt || null };
    });
  }

  private async on(key: AutomationKey) {
    return (await this.state()).find((a) => a.key === key)!;
  }

  async set(key: AutomationKey, enabled: boolean, settings: Record<string, number> | undefined, user: any) {
    const def = AUTOMATIONS.find((a) => a.key === key);
    if (!def) throw new NotFoundException('This automation does not exist.');
    const clean = Object.fromEntries(Object.entries(settings || {}).filter(([k]) => k in (def.settings || {})));
    const data = { enabled, settings: JSON.stringify(clean), updatedById: user.id, updatedByName: user.name || 'Platform team' };
    await this.prisma.platformAutomation.upsert({ where: { key }, create: { key, ...data }, update: data });
    return this.overview();
  }

  /** Each automation with what it would send if it ran now, and its last emails */
  async overview() {
    const [state, sent] = await Promise.all([this.state(), this.prisma.platformAutomationSend.findMany({ orderBy: { createdAt: 'desc' }, take: 200 })]);
    const due = await this.due(true);
    return state.map((a) => ({
      ...a,
      next: due.filter((m) => m.dedupe.startsWith(a.key + ':')).map((m) => ({ to: m.to, subject: m.subject })),
      sent: sent.filter((s) => s.key === a.key).slice(0, 20),
    }));
  }

  /** Runs every 15 minutes, and when an owner presses "Check now" */
  async tick() {
    if (this.busy) return { sent: 0, failed: 0 };
    this.busy = true;
    try {
      const mails = await this.due(false);
      let sent = 0, failed = 0;
      for (const m of mails) (await this.send(m)) ? sent++ : failed++;
      return { sent, failed };
    } catch (e: any) {
      this.logger.error(`Platform automations failed: ${e?.message}`);
      return { sent: 0, failed: 0 };
    } finally {
      this.busy = false;
    }
  }

  /** What is due now. With `all`, also switched-off automations (for the preview); already sent ones never. */
  private async due(all: boolean): Promise<Mail[]> {
    const state = await this.state();
    const want = (k: AutomationKey) => all || state.find((a) => a.key === k)!.enabled;
    const out: Mail[] = [];
    if (want('trial_reminders')) out.push(...(await this.trialMails()));
    const morning = this.now().getTime() + IST - new Date(indiaDay(this.now())).getTime() >= 9 * 3600000;
    if (want('call_reminders') && (morning || all)) out.push(...(await this.callMails()));
    if (want('quiet_companies') && (morning || all)) out.push(...(await this.quietMails(state.find((a) => a.key === 'quiet_companies')!.settings.days || 7)));
    if (!out.length) return out;
    // Done: sent once, or not sent 3 times (a broken address is not tried forever)
    const rows = await this.prisma.platformAutomationSend.findMany({ where: { OR: out.map((m) => ({ dedupeKey: { startsWith: m.dedupe } })) }, select: { dedupeKey: true } });
    const tries = new Map<string, number>();
    for (const r of rows) {
      const [base, fail] = r.dedupeKey.split('#fail');
      tries.set(base, fail === undefined ? 99 : (tries.get(base) || 0) + 1);
    }
    return out.filter((m) => (tries.get(m.dedupe) || 0) < RETRIES);
  }

  async send(m: Mail, status: 'sent' | 'test' = 'sent') {
    let ok = false, error: string | null = null;
    try {
      const r = await this.mail.sendEmail({ to: m.to, subject: m.subject, text: m.text, html: m.html, purpose: 'platform_notice', throwOnError: false });
      ok = r?.status === 'sent' || r?.success === true;
      if (!ok) error = r?.error || r?.reason || 'The email could not be sent.';
    } catch (e: any) {
      error = e?.message || 'The email could not be sent.';
    }
    // A sent email keeps its own key, so it can never go twice; each failure gets a numbered key
    const dedupeKey = ok ? m.dedupe : `${m.dedupe}#fail${(await this.prisma.platformAutomationSend.count({ where: { dedupeKey: { startsWith: `${m.dedupe}#fail` } } })) + 1}`;
    await this.prisma.platformAutomationSend.create({ data: { key: m.dedupe.split(':')[0], dedupeKey, tenantId: m.tenantId, to: m.to, subject: m.subject, status: ok ? status : 'failed', error } }).catch(() => undefined);
    return ok;
  }

  team(access: string[]) {
    return this.prisma.user.findMany({ where: { role: 'platform_super_admin', tenantId: null, isActive: true, deletedAt: null, platformAccess: { in: access } }, select: { id: true, name: true, email: true } });
  }

  letter(title: string, lines: string[], link?: { url: string; label: string }) {
    const app = getProductName();
    return {
      text: `${lines.join('\n')}${link ? `\n\n${link.label}: ${link.url}` : ''}\n\n${app}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;padding:20px;border:1px solid #e2e8f0;border-radius:8px;color:#0f172a"><h3 style="margin-top:0">${esc(title)}</h3>${lines.map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')}${link ? `<p><a href="${esc(link.url)}" style="display:inline-block;background:#2E5EFF;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">${esc(link.label)}</a></p>` : ''}<p style="color:#64748b;font-size:12px">${esc(app)}</p></div>`,
    };
  }

  /** 3 days before, 1 day before and on the day the trial ends: to the company's administrator */
  private async trialMails(): Promise<Mail[]> {
    const now = this.now().getTime();
    const tenants = await this.prisma.tenant.findMany({
      where: { isInternal: false, isDemo: false, deletedAt: null, status: 'active', trialEndsAt: { gt: new Date(now - DAY), lte: new Date(now + 3 * DAY) } },
      select: { id: true, name: true, code: true, trialEndsAt: true, users: { where: { deletedAt: null, isActive: true, role: { in: ['administrator', 'tenant_admin', 'admin'] } }, orderBy: { createdAt: 'asc' }, take: 1, select: { name: true, email: true } } },
    });
    const app = getProductName();
    const out: Mail[] = [];
    for (const t of tenants) {
      const admin = t.users[0];
      if (!admin || !t.trialEndsAt) continue;
      const left = t.trialEndsAt.getTime() - now;
      const stage = left <= 0 ? 'ended' : left <= DAY ? '1' : left > 2 * DAY ? '3' : null;
      if (!stage) continue;
      const when = dateText(t.trialEndsAt);
      const subject = stage === 'ended' ? `Your ${app} trial has ended` : `Your ${app} trial ends ${stage === '1' ? 'tomorrow' : 'in 3 days'}`;
      const body = stage === 'ended'
        ? [`Hello ${admin.name},`, `The free trial of ${t.name} ended on ${when}. Your data is safe.`, 'Reply to this email and we will make it a full account, so your team can sign in again.']
        : [`Hello ${admin.name},`, `The free trial of ${t.name} ends on ${when}.`, 'Reply to this email to keep using it without a break. All your data stays.'];
      out.push({ dedupe: `trial_reminders:${t.id}:${stage}:${t.trialEndsAt.toISOString().slice(0, 10)}`, tenantId: t.id, to: admin.email, subject, ...this.letter(subject, body, this.base() ? { url: `${this.base()}/login`, label: 'Sign in' } : undefined) });
    }
    return out;
  }

  /** One morning email to each Owner and Sales person: calls planned for today and sign-ups of the last day */
  private async callMails(): Promise<Mail[]> {
    const day = indiaDay(this.now());
    const end = new Date(new Date(day).getTime() + DAY - IST);
    const [notes, signups, people] = await Promise.all([
      this.prisma.tenantNote.findMany({ where: { tenant: { isInternal: false, deletedAt: null } }, orderBy: { createdAt: 'desc' }, distinct: ['tenantId'], select: { text: true, nextCallAt: true, tenant: { select: { name: true, code: true } } } }),
      this.prisma.tenant.findMany({ where: { isInternal: false, deletedAt: null, createdAt: { gte: new Date(this.now().getTime() - DAY) } }, select: { name: true, code: true, signupSource: true } }),
      this.team(['owner', 'sales']),
    ]);
    const calls = notes.filter((n) => n.nextCallAt && n.nextCallAt <= end);
    if (!calls.length && !signups.length) return [];
    const lines = [
      calls.length ? `Calls for today (${calls.length}):` : 'No calls planned for today.',
      ...calls.map((c) => `• ${c.tenant.name} (${c.tenant.code}): ${c.text}`),
      signups.length ? `New companies since yesterday (${signups.length}):` : 'No new companies since yesterday.',
      ...signups.map((s) => `• ${s.name} (${s.code}), ${s.signupSource === 'self_signup' ? 'from the website' : 'made by the platform team'}`),
    ];
    const subject = `Today: ${calls.length} ${calls.length === 1 ? 'call' : 'calls'}, ${signups.length} new ${signups.length === 1 ? 'company' : 'companies'}`;
    return people.map((p) => ({ dedupe: `call_reminders:${day}:${p.id}`, to: p.email, subject, ...this.letter(subject, [`Good morning ${p.name},`, ...lines], this.base() ? { url: `${this.base()}/platform/home`, label: 'Open Home' } : undefined) }));
  }

  /** One morning email to each Owner and Sales person: companies where nobody signed in for `days` days */
  private async quietMails(days: number): Promise<Mail[]> {
    const day = indiaDay(this.now());
    const since = new Date(this.now().getTime() - days * DAY);
    const [tenants, people] = await Promise.all([
      this.prisma.tenant.findMany({
        where: { isInternal: false, isDemo: false, deletedAt: null, status: 'active', createdAt: { lt: since }, users: { none: { deletedAt: null, lastLoginAt: { gte: since } } } },
        orderBy: { createdAt: 'desc' }, take: 50, select: { name: true, code: true },
      }),
      this.team(['owner', 'sales']),
    ]);
    if (!tenants.length) return [];
    const subject = `${tenants.length} ${tenants.length === 1 ? 'company' : 'companies'}: nobody signed in for ${days} days`;
    const lines = [`Nobody signed in to these companies for ${days} days. A call may keep them:`, ...tenants.map((t) => `• ${t.name} (${t.code})`)];
    return people.map((p) => ({ dedupe: `quiet_companies:${day}:${p.id}`, to: p.email, subject, ...this.letter(subject, [`Good morning ${p.name},`, ...lines], this.base() ? { url: `${this.base()}/platform/reports`, label: 'Open Reports' } : undefined) }));
  }

  /** Called when feedback arrives. Never stops the feedback from being saved. */
  async feedbackArrived(f: { id: string; kind: string; text: string; userName: string; userEmail: string | null; tenant: { name: string; code: string } }) {
    try {
      if (!(await this.on('feedback_reply')).enabled) return;
      const app = getProductName();
      const short = f.text.length > 400 ? `${f.text.slice(0, 400)}…` : f.text;
      if (f.userEmail) {
        const subject = `We got your message`;
        await this.send({ dedupe: `feedback_reply:${f.id}:person`, to: f.userEmail, subject, ...this.letter(subject, [`Hello ${f.userName},`, `Thank you for your ${f.kind}. The ${app} team reads every message and answers in the CRM: open Settings, then Help, then Send feedback.`, `You wrote: "${short}"`]) });
      }
      for (const p of await this.team(['owner', 'support'])) {
        const subject = `New ${f.kind} from ${f.userName}, ${f.tenant.name}`;
        await this.send({ dedupe: `feedback_reply:${f.id}:${p.id}`, to: p.email, subject, ...this.letter(subject, [`${f.userName} (${f.tenant.name}, ${f.tenant.code}) wrote:`, short], this.base() ? { url: `${this.base()}/platform/feedback?id=${f.id}`, label: 'Answer it' } : undefined) });
      }
    } catch (e: any) {
      this.logger.error(`Feedback automation failed: ${e?.message}`);
    }
  }

  /** "Send me a test": the email of this automation, with sample words, to the signed-in owner only */
  async test(key: AutomationKey, user: any) {
    const def = AUTOMATIONS.find((a) => a.key === key);
    if (!def) throw new NotFoundException('This automation does not exist.');
    const subject = `Test: ${def.title}`;
    const ok = await this.send({ dedupe: `${key}:test:${Date.now()}`, to: user.email, subject, ...this.letter(subject, [`This is how "${def.title}" emails look. Nobody else got this test.`, def.text]) }, 'test');
    return { sent: ok, to: user.email };
  }
}
