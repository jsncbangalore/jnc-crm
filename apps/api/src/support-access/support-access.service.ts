/**
 * The CRM team's access to a company: telling the company admins (an email, which also shows in their bell)
 * when the CRM team enters and when the access ends by itself, and putting each visit's pages and changes in words.
 */
import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

export const ADMINS = ['administrator', 'tenant_admin', 'admin'];
const EVERY = 5 * 60000;

const WORDS: Record<string, [string, string]> = {
  leads: ['lead', 'Leads'], quotations: ['quotation', 'Quotations'], orders: ['order', 'Orders'], invoices: ['invoice', 'Invoices'],
  customers: ['customer', 'Customers'], shipments: ['shipment', 'Shipments'], inventory: ['stock item', 'Stock'], skus: ['stock item', 'Stock'],
  suppliers: ['supplier', 'Suppliers'], 'purchase-bills': ['purchase bill', 'Purchase bills'], bills: ['bill', 'Bills'], ledger: ['ledger entry', 'Ledger'],
  payments: ['payment', 'Payments'], users: ['person', 'People'], teams: ['team', 'Teams'], 'daily-activities': ['activity', 'Daily activities'],
  projects: ['project', 'Projects'], 'tenant-settings': ['company setting', 'Settings'], branding: ['company setting', 'Settings'], settings: ['setting', 'Settings'],
  dashboard: ['dashboard item', 'Dashboard'], analytics: ['report', 'Reports'], notifications: ['notification', 'Notifications'], account: ['account setting', 'My account'],
  'start-setup': ['lead setting', 'Leads and email'], 'audit-logs': ['log', 'Activity log'], support: ['help item', 'Help'], cart: ['cart', 'Cart'],
};
const VERB: Record<string, string> = { POST: 'Added or sent', PUT: 'Changed', PATCH: 'Changed', DELETE: 'Deleted' };

/** "/api/v1/leads/abc/notes" -> "Changed a lead" */
export function changeInWords(method: string, path: string): string {
  const seg = path.replace(/^\/api\/v1/, '').split('?')[0].split('/').filter(Boolean)[0] || '';
  const w = WORDS[seg]?.[0] || seg.replace(/-/g, ' ') || 'something';
  return `${VERB[method] || 'Changed'} ${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}`;
}
/** "/leads/123" -> "Leads" */
export function pageInWords(path: string): string {
  const seg = path.split('?')[0].split('/').filter(Boolean)[0] || '';
  return WORDS[seg]?.[1] || (seg ? seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, ' ') : 'Home');
}

@Injectable()
export class SupportAccessService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SupportAccessService.name);
  private timer?: NodeJS.Timeout;
  now = () => new Date();

  constructor(private readonly prisma: PrismaService, private readonly mail: NotificationsService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.endedByTime(), EVERY);
    this.timer.unref?.();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  when(d: Date) {
    return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
  }

  /** An email to every active admin of the company; it also lands in their bell. Never throws. */
  async tellAdmins(tenantId: string, subject: string, lines: string[]) {
    try {
      const admins = await this.prisma.user.findMany({ where: { tenantId, role: { in: ADMINS }, isActive: true, deletedAt: null }, select: { email: true, name: true } });
      const base = (process.env.FRONTEND_URL || process.env.APP_URL || '').replace(/\/$/, '');
      for (const a of admins) {
        if (!a.email) continue;
        const text = [`Hello ${a.name || ''},`.trim(), '', ...lines, '', base ? `See it here: ${base}/support/access` : ''].join('\n');
        const html = `<p>${[`Hello ${a.name || ''},`, ...lines].map((l) => l.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!))).join('</p><p>')}</p>${base ? `<p><a href="${base}/support/access">See it in Help &gt; Access</a></p>` : ''}`;
        await this.mail.sendEmail({ to: a.email, subject, text, html, purpose: 'security_alert', tenantId, relatedEntityType: 'support_access', throwOnError: false } as any).catch(() => undefined);
      }
    } catch (e: any) {
      this.logger.warn(`Could not tell the admins of ${tenantId}: ${e?.message}`);
    }
  }

  /** Called when someone of the CRM team enters the company */
  async entered(tenantId: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportAccessUntil: true, supportAccessMode: true } }).catch(() => null);
    const until = t?.supportAccessUntil ? ` Their access lasts until ${this.when(t.supportAccessUntil)}.` : '';
    await this.tellAdmins(tenantId, 'The CRM team entered your company', [
      `The CRM team just entered your company to look at the problem you wrote.${until}`,
      t?.supportAccessMode === 'look' ? 'They can only look: they cannot change anything.' : 'They can fix things, but never passwords, two-step sign-in, email or phone.',
      'You can stop their access any time in Help > Access.',
    ]);
  }

  /** Every few minutes: access whose time is up gets one "access ended" email */
  async endedByTime() {
    try {
      const now = this.now();
      const ended = await this.prisma.tenant.findMany({ where: { supportAccessUntil: { lte: now, gte: new Date(now.getTime() - 2 * 86400000) } }, select: { id: true } });
      for (const t of ended) {
        const last = await this.prisma.auditLog.findFirst({ where: { tenantId: t.id, action: { in: ['SUPPORT_ACCESS_GIVEN', 'SUPPORT_ACCESS_EXTENDED', 'SUPPORT_ACCESS_STOPPED', 'SUPPORT_ACCESS_ENDED'] } }, orderBy: { timestamp: 'desc' }, select: { action: true } });
        if (!last || last.action === 'SUPPORT_ACCESS_STOPPED' || last.action === 'SUPPORT_ACCESS_ENDED') continue;
        await this.prisma.auditLog.create({ data: { tenantId: t.id, actorName: 'System', action: 'SUPPORT_ACCESS_ENDED', entityName: 'Tenant', entityId: t.id } });
        await this.tellAdmins(t.id, 'The CRM team\'s access has ended', ['The time you gave the CRM team is up: they cannot enter your company any more.', 'In Help > Access you can see what they looked at and changed.']);
      }
    } catch (e: any) {
      this.logger.warn(`Access end check failed: ${e?.message}`);
    }
  }

  /** The company admin gives the CRM team access (from Help > Access, or by accepting the CRM team's request) */
  async grant(tenantId: string, user: any, dto: { hours: number; problem: string; mode?: string; chatId?: string }) {
    const now = new Date();
    const until = new Date(now.getTime() + dto.hours * 3600000);
    const mode = dto.mode === 'look' ? 'look' : 'fix';
    const chat = dto.chatId ? await this.prisma.feedback.findFirst({ where: { id: dto.chatId, tenantId, userId: user.id }, select: { id: true } }) : null;
    if (dto.chatId && !chat) throw new BadRequestException('This chat was not found.');
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { supportAccessUntil: until, supportAccessGiven: now, supportAccessByName: user.name || 'Administrator', supportAccessReason: dto.problem, supportAccessMode: mode, supportAccessChatId: chat?.id || null } });
    await this.prisma.auditLog.create({ data: { tenantId, actorId: user.id, actorName: user.name, action: 'SUPPORT_ACCESS_GIVEN', entityName: 'Tenant', entityId: tenantId, afterState: JSON.stringify({ until: until.toISOString(), problem: dto.problem, mode }) } }).catch(() => undefined);
    if (chat) {
      // the CRM team sees it in the chat too
      await this.prisma.$transaction([
        this.prisma.feedbackMessage.create({ data: { feedbackId: chat.id, fromPlatform: false, authorId: user.id, authorName: user.name || 'User', text: `Gave the CRM team access until ${this.when(until)} (${mode === 'look' ? 'look only' : 'can fix things'}).` } }),
        this.prisma.feedback.update({ where: { id: chat.id }, data: { lastAt: now } }),
      ]).catch(() => undefined);
    }
  }
}
