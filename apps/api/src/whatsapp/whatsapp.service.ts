import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ScopedUser, ScopingService } from '../auth/scoping.service';
import { NotificationsService } from '../notifications/notifications.service';
import { decryptAtRest, encryptAtRest } from '../common/encryption.util';
import { requireTenantId } from '../common/tenant.util';
import { ConnectWhatsAppDto, TestWhatsAppDto } from './whatsapp.dto';
import { Template, digitsOnly, fillTemplate, hideNumber, messageText, plainError, readTemplate, saysStart, saysStop, templateMessage, waChanges, waNumber } from './whatsapp.util';

const DAY = 86_400_000;
const PER_PAGE = 20;
const RANK: Record<string, number> = { sending: 0, unknown: 1, sent: 2, delivered: 3, read: 4 };
type Sent = { ok: boolean; error?: string; skipped?: boolean };
type Values = Pick<Template, 'name' | 'language' | 'body' | 'fields' | 'named'>;
const CHECK_EVERY = 6 * 3_600_000;
type Health = 'good' | 'warning' | 'bad';

/**
 * WhatsApp for each client company, over its OWN account at Meta: its number, its token, its bill.
 * The token is stored encrypted and never leaves the server again.
 */
@Injectable()
export class WhatsAppService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsAppService.name);
  private checkTimer?: NodeJS.Timeout;
  /** Delivery reports that came before the CRM had noted the message's Meta id (kept 10 minutes) */
  private early = new Map<string, { s: any; at: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scoping: ScopingService,
    private readonly mail: NotificationsService,
  ) {}

  /** Every 30 minutes: check the connections whose last check is over 6 hours old */
  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.checkTimer = setInterval(() => void this.checkDue(), 30 * 60_000);
    this.checkTimer.unref?.();
  }
  onModuleDestroy() {
    clearInterval(this.checkTimer);
  }

  async checkDue() {
    const due = await this.prisma.whatsAppAccount.findMany({ where: { OR: [{ healthAt: null }, { healthAt: { lt: new Date(Date.now() - CHECK_EVERY) } }] }, take: 20, select: { tenantId: true } }).catch(() => []);
    for (const a of due) await this.check(a.tenantId).catch((e) => this.logger.warn(`WhatsApp check of ${a.tenantId} failed: ${e?.message}`));
  }

  /**
   * Is this company's WhatsApp working? Asks Meta about the token, the number, its quality and the reply
   * subscription, and looks at the CRM's own side (app secret, refused deliveries, replies arriving).
   * Saves good / warning / bad with the reasons; tells the admins by email when it turns bad.
   */
  async check(tenantId: string) {
    const a = await this.account(tenantId);
    if (!a) return null;
    const token = decryptAtRest(a.token) || '';
    const found: { level: Health; text: string }[] = [];
    let quality: string | null = null, tier: string | null = null, repliesOn: boolean | null = null, reached = true;

    try {
      const n = await this.meta(token, 'GET', `${a.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,platform_type`);
      quality = n.quality_rating ? String(n.quality_rating).toUpperCase() : null;
      if (n.platform_type === 'NOT_APPLICABLE') found.push({ level: 'bad', text: 'The number is not registered for sending. Connect again and type a PIN.' });
      if (quality === 'RED') found.push({ level: 'bad', text: 'Meta rates the number red: customers block or report the messages. Send fewer advertising texts until it recovers.' });
      else if (quality === 'YELLOW') found.push({ level: 'warning', text: 'Meta rates the number yellow: some customers block or report the messages.' });
    } catch (e: any) {
      if (e.meta) found.push({ level: 'bad', text: e.message });
      else { reached = false; found.push({ level: 'warning', text: 'Meta did not answer the check. It runs again in 6 hours.' }); }
    }
    if (reached && !found.some((f) => f.level === 'bad')) {
      tier = await this.meta(token, 'GET', `${a.phoneNumberId}?fields=messaging_limit_tier`).then((x) => (x.messaging_limit_tier ? String(x.messaging_limit_tier) : null), () => null);
      repliesOn = await this.meta(token, 'GET', `${a.wabaId}/subscribed_apps`).then((x) => Array.isArray(x.data) ? x.data.length > 0 : null, () => null);
      if (repliesOn === false) found.push({ level: 'bad', text: 'Meta does not send customers\' replies to the CRM. Press Connect again; if it stays, turn on "messages" in your Meta app.' });
    }
    if (!(await this.appSecret(tenantId)) && !process.env.META_APP_SECRET) found.push({ level: 'bad', text: 'The app secret is missing, so customers\' replies are refused. Add it in the WhatsApp settings.' });
    const [sent, lastIn] = await Promise.all([
      this.prisma.whatsAppMessage.count({ where: { tenantId, direction: 'out', status: { not: 'failed' }, createdAt: { gt: new Date(Date.now() - 7 * DAY) } } }),
      this.prisma.whatsAppMessage.findFirst({ where: { tenantId, direction: 'in' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    // refused for a wrong signature in the last day, and nothing has arrived since (a message that arrived = fixed)
    const after = new Date(Math.max(Date.now() - DAY, lastIn?.createdAt.getTime() || 0));
    const refused = await this.prisma.auditLog.count({ where: { tenantId, action: 'WEBHOOK_DELIVERY', timestamp: { gt: after }, afterState: { contains: 'ignature' } } }).catch(() => 0);
    if (refused) found.push({ level: 'bad', text: 'Meta tried to deliver replies, but the app secret does not match. Copy the app secret again from your Meta app.' });
    if (sent >= 5 && (!lastIn || lastIn.createdAt < new Date(Date.now() - 14 * DAY))) found.push({ level: 'warning', text: 'Messages go out, but no reply has come in for 14 days. Use "Test receiving" to check that replies arrive.' });

    const health: Health = found.some((f) => f.level === 'bad') ? 'bad' : found.length ? 'warning' : 'good';
    const healthNote = found.map((f) => f.text).join(' ') || null;
    await this.prisma.whatsAppAccount.updateMany({ where: { tenantId }, data: { health, healthNote, healthAt: new Date(), quality, tier, ...(repliesOn !== null ? { repliesOn } : {}) } });
    if (health === 'bad' && a.health !== 'bad') void this.tellAdmins(tenantId, a.phone, healthNote || '');
    return { health, healthNote, quality, tier, repliesOn };
  }

  /** One email to each admin when the connection turns bad (it also lands in their bell) */
  private async tellAdmins(tenantId: string, phone: string, why: string) {
    try {
      const admins = await this.prisma.user.findMany({ where: { tenantId, role: { in: ['administrator', 'tenant_admin', 'admin'] }, isActive: true, deletedAt: null }, select: { email: true, name: true } });
      const base = (process.env.FRONTEND_URL || process.env.APP_URL || '').replace(/\/$/, '');
      const subject = `WhatsApp needs attention${phone ? ` (${phone})` : ''}`;
      for (const p of admins) {
        if (!p.email) continue;
        const lines = [`Hello ${p.name || ''},`.trim(), 'The CRM found a problem with your WhatsApp connection:', why, base ? `Fix it here: ${base}/start-setup?tab=whatsapp` : 'Fix it in Settings > Leads and email > WhatsApp.'];
        await this.mail.sendEmail({ to: p.email, subject, text: lines.join('\n\n'), html: lines.map((l) => `<p>${l.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]!))}</p>`).join(''), purpose: 'platform_notice', tenantId, relatedEntityType: 'whatsapp_health', throwOnError: false } as any).catch(() => undefined);
      }
    } catch { /* an email never stops the check */ }
  }

  // ─── Meta ────────────────────────────────────────────────────────────────

  private get base() {
    const host = (process.env.NODE_ENV !== 'production' && process.env.META_GRAPH_BASE) || 'https://graph.facebook.com';
    return `${host}/${process.env.META_WHATSAPP_VERSION || 'v24.0'}`;
  }

  private async meta(token: string, method: 'GET' | 'POST', path: string, body?: object): Promise<any> {
    const res = await fetch(`${this.base}/${path}`, {
      method, signal: AbortSignal.timeout(15_000), headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw Object.assign(new Error(plainError(data.error || { message: `Meta answered ${res.status}` })), { meta: Number(data.error?.code) || res.status });
    return data;
  }

  /** The same, for a person who is waiting: every problem becomes a sentence on the screen */
  private async ask(token: string, method: 'GET' | 'POST', path: string, body?: object) {
    try {
      return await this.meta(token, method, path, body);
    } catch (e: any) {
      throw new BadRequestException(e.meta ? e.message : 'Meta did not answer. Try again in a minute.');
    }
  }

  // ─── The connection of one company ───────────────────────────────────────

  private account(tenantId: string) {
    return this.prisma.whatsAppAccount.findUnique({ where: { tenantId } });
  }
  async ready(tenantId: string) {
    return (await this.prisma.whatsAppAccount.count({ where: { tenantId } })) > 0;
  }

  async appSecret(tenantId: string): Promise<string | null> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: `meta_app_secret:${tenantId}` } });
    return row?.value ? decryptAtRest(row.value) || null : null;
  }
  async saveAppSecret(tenantId: string, secret: string) {
    const text = secret.trim();
    if (!/^[0-9a-f]{32}$/i.test(text)) throw new BadRequestException('The app secret has 32 letters and digits. Copy it from App settings, Basic.');
    const value = encryptAtRest(text)!;
    await this.prisma.systemSetting.upsert({ where: { key: `meta_app_secret:${tenantId}` }, create: { key: `meta_app_secret:${tenantId}`, value }, update: { value } });
  }

  async status(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const out = { tenantId, direction: 'out' };
    const [a, secret, today, month, failed, answers, stopped] = await Promise.all([
      this.account(tenantId), this.appSecret(tenantId),
      this.prisma.whatsAppMessage.count({ where: { ...out, status: { not: 'failed' }, createdAt: { gt: new Date(Date.now() - DAY) } } }),
      this.prisma.whatsAppMessage.count({ where: { ...out, status: { not: 'failed' }, createdAt: { gt: new Date(Date.now() - 30 * DAY) } } }),
      this.prisma.whatsAppMessage.count({ where: { ...out, status: 'failed', createdAt: { gt: new Date(Date.now() - 30 * DAY) } } }),
      this.prisma.whatsAppMessage.count({ where: { tenantId, direction: 'in', createdAt: { gt: new Date(Date.now() - 30 * DAY) } } }),
      this.prisma.whatsAppStop.count({ where: { tenantId } }),
    ]);
    return {
      connected: Boolean(a), hasSecret: Boolean(secret),
      account: a && { phone: a.phone, name: a.name, phoneNumberId: a.phoneNumberId, wabaId: a.wabaId, dailyLimit: a.dailyLimit, problem: a.problem, health: a.health, healthNote: a.healthNote, healthAt: a.healthAt, quality: a.quality, tier: a.tier, repliesOn: a.repliesOn },
      counts: { today, month, failed, answers, stopped },
    };
  }

  /** Saved only after Meta confirmed the token, the number and the account */
  async connect(dto: ConnectWhatsAppDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const old = await this.account(tenantId);
    const phoneNumberId = digitsOnly(dto.phoneNumberId, 'The phone number ID');
    const wabaId = digitsOnly(dto.wabaId, 'The WhatsApp account ID');
    const token = dto.token?.trim() || (old && decryptAtRest(old.token)) || '';
    if (!token) throw new BadRequestException('Paste the token from Meta.');
    // without the app secret every reply from Meta would be refused: it is needed from the start
    if (!dto.appSecret?.trim() && !(await this.appSecret(tenantId)) && !process.env.META_APP_SECRET) throw new BadRequestException('Paste the app secret too (Meta app, App settings, Basic). Without it, customers\' replies cannot be received.');
    if (dto.appSecret?.trim()) await this.saveAppSecret(tenantId, dto.appSecret);

    const numbers = await this.ask(token, 'GET', `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,platform_type&limit=100`);
    const mine = (numbers.data || []).find((n: any) => String(n.id) === phoneNumberId);
    if (!mine) throw new BadRequestException('This phone number ID is not in this WhatsApp account. Check both IDs.');
    if (dto.pin?.trim()) {
      if (!/^\d{6}$/.test(dto.pin.trim())) throw new BadRequestException('The PIN has 6 digits.');
      await this.ask(token, 'POST', `${phoneNumberId}/register`, { messaging_product: 'whatsapp', pin: dto.pin.trim() });
    } else if (mine.platform_type === 'NOT_APPLICABLE') throw new BadRequestException('This number is not registered for sending yet. Choose a 6-digit PIN, type it in the field PIN, and write it down.');

    // Without this Meta sends no answers and no delivery reports; sending works anyway
    const subscribed = await this.meta(token, 'POST', `${wabaId}/subscribed_apps`).then(() => true, () => false);
    const data = {
      phoneNumberId, wabaId, token: encryptAtRest(token)!, phone: String(mine.display_phone_number || ''), name: String(mine.verified_name || '').slice(0, 200), problem: null, connectedById: user.id,
      ...(dto.dailyLimit ? { dailyLimit: dto.dailyLimit } : {}),
    };
    await this.prisma.whatsAppAccount.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: data });
    await this.audit.log({ tenantId, actorId: user.id, actorName: user.employeeCode, action: old ? 'UPDATE' : 'CREATE', entityName: 'WhatsAppAccount', entityId: phoneNumberId, afterState: { phone: data.phone, wabaId } });
    await this.check(tenantId).catch(() => undefined); // the status shows at once, not in 6 hours
    return { phone: data.phone, name: data.name, subscribed };
  }

  /** "Check now" on the WhatsApp settings */
  async checkNow(user: ScopedUser) {
    const res = await this.check(requireTenantId(user));
    if (!res) throw new BadRequestException('Connect WhatsApp first.');
    return res;
  }

  /**
   * "Test receiving": did a message from a customer reach the CRM after `since`? If not, did Meta try and get refused?
   * The admin sends "hi" from their own phone and the screen asks this every few seconds.
   */
  async received(user: ScopedUser, since: Date) {
    const tenantId = requireTenantId(user);
    const at = Number.isNaN(since.getTime()) ? new Date(Date.now() - 5 * 60_000) : since;
    const [m, refused] = await Promise.all([
      this.prisma.whatsAppMessage.findFirst({ where: { tenantId, direction: 'in', createdAt: { gt: at } }, orderBy: { createdAt: 'desc' }, select: { phone: true, text: true, createdAt: true } }),
      this.prisma.auditLog.findFirst({ where: { tenantId, action: 'WEBHOOK_DELIVERY', timestamp: { gt: at }, afterState: { contains: '"ERROR"' } }, orderBy: { timestamp: 'desc' }, select: { afterState: true } }).catch(() => null),
    ]);
    let problem: string | null = null;
    if (!m && refused) {
      try { const x = JSON.parse(refused.afterState || '{}'); problem = /ignature/.test(x.error || '') ? 'Meta tried to deliver it, but the app secret does not match. Copy the app secret again from your Meta app.' : String(x.error || 'Meta tried to deliver it, but the CRM refused it.').slice(0, 300); } catch { problem = 'Meta tried to deliver it, but the CRM refused it.'; }
    }
    return { arrived: m ? { at: m.createdAt, from: hideNumber(m.phone), text: m.text.slice(0, 120) } : null, problem };
  }

  async setLimit(dailyLimit: number, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const { count } = await this.prisma.whatsAppAccount.updateMany({ where: { tenantId }, data: { dailyLimit } });
    if (!count) throw new BadRequestException('Connect WhatsApp first.');
    return { dailyLimit };
  }

  async disconnect(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    await this.prisma.whatsAppAccount.deleteMany({ where: { tenantId } });
    await this.audit.log({ tenantId, actorId: user.id, actorName: user.employeeCode, action: 'DELETE', entityName: 'WhatsAppAccount', entityId: tenantId, afterState: {} });
    return { ok: true };
  }

  private async open(tenantId: string) {
    const a = await this.account(tenantId);
    if (!a) throw new BadRequestException('Connect WhatsApp first (Settings, Leads and email, WhatsApp).');
    return { a, token: decryptAtRest(a.token) || '' };
  }

  async templates(tenantId: string): Promise<{ items: Template[]; others: number }> {
    const { a, token } = await this.open(tenantId);
    const all: any[] = [];
    let after = '';
    for (let i = 0; i < 5; i++) {
      const page = await this.ask(token, 'GET', `${a.wabaId}/message_templates?fields=name,language,status,category,components&limit=100${after}`);
      all.push(...(page.data || []));
      const next = page.paging?.next && page.paging?.cursors?.after;
      if (!next) break;
      after = `&after=${encodeURIComponent(next)}`;
    }
    const items = all.map(readTemplate).filter((t): t is Template => Boolean(t)).sort((x, y) => x.name.localeCompare(y.name));
    return { items, others: all.length - items.length };
  }

  async test(dto: TestWhatsAppDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const t = (await this.templates(tenantId)).items.find((x) => x.name === dto.name && x.language === dto.language);
    if (!t) throw new BadRequestException('Choose an approved text.');
    const res = await this.sendTemplate({ tenantId, phone: dto.to, template: t, values: dto.values || [], userId: user.id });
    if (!res.ok) throw new BadRequestException(res.error);
    return { ok: true };
  }

  // ─── Sending ─────────────────────────────────────────────────────────────

  /** Is there room under the daily limit? Counts the last 24 hours. */
  async hasRoom(tenantId: string) {
    const a = await this.account(tenantId);
    if (!a) return true; // the step itself says that nothing is connected
    return (await this.prisma.whatsAppMessage.count({ where: { tenantId, direction: 'out', status: { not: 'failed' }, createdAt: { gt: new Date(Date.now() - DAY) } } })) < a.dailyLimit;
  }

  sendTemplate(o: { tenantId: string; leadId?: string; phone?: string | null; template: Values; values: string[]; userId?: string }): Promise<Sent> {
    return this.send({ ...o, text: fillTemplate(o.template, o.values), make: (to) => templateMessage(to, o.template, o.values), name: o.template.name });
  }

  private async send(o: { tenantId: string; leadId?: string; phone?: string | null; text: string; name?: string; userId?: string; make: (to: string) => object }): Promise<Sent> {
    const to = waNumber(o.phone);
    if (!to) return { ok: false, skipped: true, error: 'The lead has no mobile number' };
    const a = await this.account(o.tenantId);
    if (!a) return { ok: false, error: 'WhatsApp is not connected' };
    if (await this.prisma.whatsAppStop.count({ where: { tenantId: o.tenantId, phone: to } })) return { ok: false, skipped: true, error: 'The customer wrote STOP and gets no WhatsApp messages' };
    if (!(await this.hasRoom(o.tenantId))) return { ok: false, error: `The daily limit of ${a.dailyLimit} messages is reached` };

    const row = await this.prisma.whatsAppMessage.create({ data: { tenantId: o.tenantId, leadId: o.leadId, direction: 'out', phone: to, text: o.text.slice(0, 4000), template: o.name, status: 'sending', userId: o.userId } });
    try {
      const res = await this.meta(decryptAtRest(a.token) || '', 'POST', `${a.phoneNumberId}/messages`, o.make(to));
      const metaId = String(res.messages?.[0]?.id || '') || null;
      await this.prisma.whatsAppMessage.update({ where: { id: row.id }, data: { status: 'sent', metaId } });
      const early = metaId && this.early.get(`${o.tenantId}:${metaId}`);
      if (early) { this.early.delete(`${o.tenantId}:${metaId}`); await this.report(o.tenantId, early.s).catch(() => undefined); }
      if (a.problem) await this.prisma.whatsAppAccount.updateMany({ where: { tenantId: o.tenantId }, data: { problem: null } });
      return { ok: true };
    } catch (e: any) {
      // No answer is not the same as "not sent": it is never sent a second time by itself
      const error = e.meta ? e.message : 'Meta did not answer. The message may have been sent.';
      await this.prisma.whatsAppMessage.update({ where: { id: row.id }, data: { status: e.meta ? 'failed' : 'unknown', error } });
      if ([190, 10, 200, 131031, 131042, 133010].includes(e.meta)) await this.prisma.whatsAppAccount.updateMany({ where: { tenantId: o.tenantId }, data: { problem: error } });
      return { ok: false, error };
    }
  }

  // ─── The talk with one lead ──────────────────────────────────────────────

  private async leadOf(id: string, user: ScopedUser) {
    const lead = await this.prisma.lead.findFirst({ where: { AND: [this.scoping.getLeadScope(user), { id, tenantId: requireTenantId(user), deletedAt: null }] }, select: { id: true, tenantId: true, customerPhone: true } });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  async talk(id: string, user: ScopedUser) {
    const lead = await this.leadOf(id, user);
    const phone = waNumber(lead.customerPhone);
    const [connected, rows, stopped, last] = await Promise.all([
      this.ready(lead.tenantId),
      this.prisma.whatsAppMessage.findMany({ where: { tenantId: lead.tenantId, leadId: id }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, direction: true, text: true, status: true, error: true, createdAt: true, user: { select: { name: true } } } }),
      phone ? this.prisma.whatsAppStop.count({ where: { tenantId: lead.tenantId, phone } }) : 0,
      phone ? this.prisma.whatsAppMessage.findFirst({ where: { tenantId: lead.tenantId, phone, direction: 'in' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }) : null,
    ]);
    const until = last ? new Date(last.createdAt.getTime() + DAY) : null;
    return { connected, stopped: stopped > 0, hasPhone: Boolean(phone), answerUntil: until && until > new Date() ? until : null, messages: rows.reverse() };
  }

  /** Free text: only while WhatsApp allows it, within 24 hours after the customer wrote */
  async reply(id: string, text: string, user: ScopedUser) {
    const lead = await this.leadOf(id, user);
    const clean = text.trim();
    if (!clean) throw new BadRequestException('Type a message first.');
    const now = await this.talk(id, user);
    if (!now.answerUntil) throw new BadRequestException('You can write freely only within 24 hours after the customer wrote.');
    const res = await this.send({ tenantId: lead.tenantId, leadId: id, phone: lead.customerPhone, text: clean, userId: user.id, make: (to) => ({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: clean } }) });
    if (!res.ok) throw new BadRequestException(res.error);
    await this.prisma.leadActivity.create({ data: { leadId: id, userId: user.id, type: 'whatsapp', title: 'WhatsApp sent', description: clean, isCompleted: true, completedAt: new Date() } });
    await this.prisma.lead.updateMany({ where: { id, tenantId: lead.tenantId }, data: { lastActivityAt: new Date() } });
    return this.talk(id, user);
  }

  async log(user: ScopedUser, failedOnly: boolean, page: number) {
    const tenantId = requireTenantId(user);
    const where = { tenantId, direction: 'out', ...(failedOnly ? { status: 'failed' } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.whatsAppMessage.count({ where }),
      this.prisma.whatsAppMessage.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PER_PAGE, take: PER_PAGE, select: { id: true, phone: true, template: true, status: true, error: true, createdAt: true } }),
    ]);
    return { page, pages: Math.max(1, Math.ceil(total / PER_PAGE)), items: rows.map((r) => ({ ...r, phone: hideNumber(r.phone) })) };
  }

  // ─── What Meta sends back ────────────────────────────────────────────────

  /**
   * Delivery reports and customers' messages. `newLead` makes a lead for a customer who is not here yet.
   * Meta may send the same thing twice: each message is taken once.
   */
  async receive(payload: any, tenantId: string, newLead: (one: object) => Promise<{ lead?: { id: string } | null } | void>) {
    for (const value of waChanges(payload)) {
      for (const s of value.statuses || []) await this.report(tenantId, s);
      for (const m of value.messages || []) {
        const text = messageText(m);
        if (text !== null) await this.message(tenantId, value, m, text, newLead);
      }
    }
  }

  private async report(tenantId: string, s: any) {
    const find = () => this.prisma.whatsAppMessage.findFirst({ where: { tenantId, metaId: String(s?.id || '') || '-', direction: 'out' } });
    let row = await find();
    if (!row) {
      await new Promise((r) => setTimeout(r, 1500)); // the report can be faster than our own note of the message
      row = await find();
    }
    if (!row) {
      // maybe sent by the CRM a moment ago and not noted yet: kept 10 minutes, applied when the note is made
      const now = Date.now();
      for (const [k, v] of this.early) if (now - v.at > 10 * 60_000) this.early.delete(k);
      if (s?.id && this.early.size < 5000) this.early.set(`${tenantId}:${String(s.id)}`, { s, at: now });
      return;
    }
    if (s.status === 'failed') {
      const error = plainError(s.errors?.[0]);
      const { count } = await this.prisma.whatsAppMessage.updateMany({ where: { id: row.id, status: { notIn: ['failed', 'delivered', 'read'] } }, data: { status: 'failed', error } });
      if (count && row.leadId) await this.prisma.leadActivity.create({ data: { leadId: row.leadId, type: 'whatsapp', title: 'WhatsApp not delivered', description: error, isCompleted: true, completedAt: new Date() } });
    } else if ((RANK[s.status] || 0) > (RANK[row.status] ?? 99)) {
      await this.prisma.whatsAppMessage.updateMany({ where: { id: row.id, status: row.status }, data: { status: s.status, error: null } });
    }
  }

  /**
   * The lead a WhatsApp number belongs to: the exact number before the last-10-digits guess, and among several
   * leads the one this number last talked with on WhatsApp, else the newest.
   */
  async leadFor(tenantId: string, phone: string) {
    const all = await this.prisma.lead.findMany({ where: { tenantId, deletedAt: null, customerPhone: { endsWith: phone.slice(-10) } }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, assignedToId: true, customerName: true, customerPhone: true } });
    if (!all.length) return null;
    const exact = all.filter((l) => waNumber(l.customerPhone) === phone);
    const pool = exact.length ? exact : all;
    if (pool.length === 1) return pool[0];
    const last = await this.prisma.whatsAppMessage.findFirst({ where: { tenantId, phone, leadId: { in: pool.map((l) => l.id) } }, orderBy: { createdAt: 'desc' }, select: { leadId: true } });
    return pool.find((l) => l.id === last?.leadId) || pool[0];
  }

  private async message(tenantId: string, value: any, m: any, text: string, newLead: (one: object) => Promise<any>) {
    const metaId = String(m.id || '');
    if (!metaId) return;
    const contact = (value.contacts || []).find((c: any) => c.wa_id === m.from) || value.contacts?.[0];
    const phone = waNumber(m.from || contact?.wa_id) || '';
    const key = { tenantId_metaId: { tenantId, metaId } };
    let row = await this.prisma.whatsAppMessage.findUnique({ where: key });
    if (row?.leadId) return; // taken before
    row ??= await this.prisma.whatsAppMessage.create({ data: { tenantId, direction: 'in', phone, text, metaId, status: 'received' } });

    const stop = saysStop(text);
    if (phone && stop) await this.prisma.whatsAppStop.upsert({ where: { tenantId_phone: { tenantId, phone } }, create: { tenantId, phone }, update: {} });
    if (phone && saysStart(text)) await this.prisma.whatsAppStop.deleteMany({ where: { tenantId, phone } });

    const known = phone ? await this.leadFor(tenantId, phone) : null;
    if (!known && stop) return; // nobody to sell to
    const before = known ? await this.prisma.whatsAppMessage.count({ where: { tenantId, leadId: known.id, direction: 'in', createdAt: { gt: new Date(Date.now() - 3_600_000) } } }) : 0;
    const leadId = known?.id || (await newLead({ entry: [{ changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', contacts: contact ? [contact] : [], messages: [{ ...m, text: { body: text } }] } }] }] }))?.lead?.id;
    if (!leadId) return;
    // Two servers with the same delivery: only the one that changes the row goes on
    const { count } = await this.prisma.whatsAppMessage.updateMany({ where: { id: row.id, leadId: null }, data: { leadId } });
    if (!count || !known) return;
    await this.prisma.leadActivity.create({ data: { leadId, type: 'whatsapp', title: stop ? 'The customer wrote STOP: no more WhatsApp messages' : 'WhatsApp from the customer', description: text, isCompleted: true, completedAt: new Date() } });
    await this.prisma.lead.updateMany({ where: { id: leadId, tenantId }, data: { lastActivityAt: new Date() } });
    // One notice an hour is enough, not one for each line
    if (!before && !stop) await this.prisma.leadActivity.create({ data: { leadId, userId: known.assignedToId, type: 'reminder', title: `${known.customerName} wrote on WhatsApp`, description: text.slice(0, 500), scheduledAt: new Date(), isCompleted: false } });
  }
}
