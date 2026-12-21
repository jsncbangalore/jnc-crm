import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { platformMay } from './platform-owner.guard';

const DAY = 86400000;
const ADMIN_ROLES = ['administrator', 'tenant_admin', 'admin'];
const live = { isInternal: false, deletedAt: null };

/** The platform Home page and the page of one company */
@Injectable()
export class OverviewService {
  constructor(private readonly prisma: PrismaService) {}

  /** `dayStart` and `dayEnd`: today on the reader's clock (India is not the server's time zone) */
  async home(dayStart: Date, dayEnd: Date) {
    const now = new Date();
    const soon = new Date(now.getTime() + 3 * DAY);
    const company = { select: { id: true, name: true, code: true } } as const;
    const [active, suspended, newWeek, onTrial, ending, ended, signedInToday, newFeedback, errorsToday, latestNotes, endingList, newest, feedback, access] = await Promise.all([
      this.prisma.tenant.count({ where: { ...live, status: 'active' } }),
      this.prisma.tenant.count({ where: { ...live, status: { not: 'active' } } }),
      this.prisma.tenant.count({ where: { ...live, createdAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
      this.prisma.tenant.count({ where: { ...live, trialEndsAt: { gt: now } } }),
      this.prisma.tenant.count({ where: { ...live, trialEndsAt: { gt: now, lte: soon } } }),
      this.prisma.tenant.count({ where: { ...live, trialEndsAt: { lte: now } } }),
      this.prisma.user.count({ where: { tenantId: { not: null }, deletedAt: null, lastLoginAt: { gte: dayStart } } }),
      this.prisma.feedback.count({ where: { status: 'new' } }),
      this.prisma.clientError.count({ where: { createdAt: { gte: dayStart }, NOT: { page: { startsWith: '/platform' } } } }), // customers, not the platform team
      // The newest note of each company says when to call next
      this.prisma.tenantNote.findMany({ where: { tenant: live }, orderBy: { createdAt: 'desc' }, distinct: ['tenantId'], select: { text: true, nextCallAt: true, tenant: company } }),
      this.prisma.tenant.findMany({ where: { ...live, trialEndsAt: { gt: now, lte: soon } }, orderBy: { trialEndsAt: 'asc' }, take: 10, select: { id: true, name: true, code: true, trialEndsAt: true } }),
      this.prisma.tenant.findMany({ where: live, orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, name: true, code: true, createdAt: true, signupSource: true, trialEndsAt: true } }),
      this.prisma.feedback.findMany({ where: { status: 'new' }, orderBy: { lastAt: 'desc' }, take: 6, select: { id: true, kind: true, text: true, userName: true, lastAt: true, tenant: company } }),
      this.prisma.tenant.findMany({ where: { ...live, supportAccessUntil: { gt: now } }, orderBy: { supportAccessGiven: 'desc' }, take: 10, select: { id: true, name: true, code: true, supportAccessUntil: true, supportAccessByName: true, supportAccessReason: true, supportAccessMode: true } }),
    ]);
    const calls = latestNotes.filter((n) => n.nextCallAt && n.nextCallAt <= dayEnd).sort((a, b) => a.nextCallAt!.getTime() - b.nextCallAt!.getTime());
    return {
      numbers: { active, suspended, newWeek, onTrial, ending, ended, signedInToday, newFeedback, errorsToday, callsToday: calls.length },
      calls: calls.slice(0, 10).map((n) => ({ ...n.tenant, text: n.text, nextCallAt: n.nextCallAt })),
      ending: endingList,
      newest,
      feedback: feedback.map((f) => ({ ...f, text: f.text.slice(0, 200) })),
      access, // companies that let the CRM team in right now
    };
  }

  /** The search box in the header: companies, people in companies, feedback and support codes; only what this person may see */
  async search(q: string, user: any) {
    const like = { contains: q, mode: 'insensitive' as const };
    const company = { select: { id: true, name: true, code: true } } as const;
    const [companies, people, feedback, errors] = await Promise.all([
      this.prisma.tenant.findMany({ where: { isInternal: false, deletedAt: null, OR: [{ name: like }, { code: like }, { email: like }, { phone: like }, { gstin: like }] }, orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, name: true, code: true, status: true } }),
      this.prisma.user.findMany({ where: { deletedAt: null, tenantId: { not: null }, tenant: { isInternal: false, deletedAt: null }, OR: [{ name: like }, { email: like }, { phone: like }, { employeeCode: like }] }, take: 6, select: { id: true, name: true, email: true, role: true, tenant: company } }),
      platformMay(user, 'feedback') ? this.prisma.feedback.findMany({ where: { OR: [{ text: like }, { userName: like }] }, orderBy: { lastAt: 'desc' }, take: 4, select: { id: true, kind: true, text: true, userName: true, tenant: company } }) : [],
      platformMay(user, 'errors') && q.length >= 4 ? this.prisma.clientError.findMany({ where: { OR: [{ id: like }, { componentStack: like }] }, orderBy: { createdAt: 'desc' }, take: 4, select: { id: true, message: true, componentStack: true, createdAt: true, tenant: company } }) : [],
    ]);
    return {
      companies,
      people: people.map((p) => ({ ...p, tenant: p.tenant! })),
      feedback: feedback.map((f) => ({ ...f, text: f.text.slice(0, 120) })),
      errors: errors.map((e) => ({ id: e.id, message: e.message.slice(0, 120), code: e.componentStack?.match(/SupportCode:\s*([\w-]+)/)?.[1] || e.id, createdAt: e.createdAt, tenant: e.tenant })),
    };
  }

  async company(id: string) {
    const t = await this.prisma.tenant.findUnique({
      where: { id },
      select: {
        id: true, name: true, code: true, slug: true, status: true, planTier: true, maxUsers: true, isInternal: true, deletedAt: true, createdAt: true,
        signupSource: true, trialEndsAt: true, email: true, phone: true, address: true, city: true, state: true, gstin: true, businessTypes: true,
        supportAccessUntil: true, supportAccessGiven: true, supportAccessByName: true, supportAccessReason: true, supportAccessMode: true,
        _count: { select: { users: true, leads: true, quotations: true, orders: true, invoices: true, skus: true, projects: true } },
        users: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, email: true, phone: true, role: true, employeeCode: true, isActive: true, lastLoginAt: true } },
      },
    });
    if (!t || t.isInternal) throw new NotFoundException('This company was not found.');
    const since = new Date(Date.now() - 7 * DAY);
    const [notes, feedback, history, errors, whatsapp, failedDeliveries] = await Promise.all([
      this.prisma.tenantNote.findMany({ where: { tenantId: id }, orderBy: { createdAt: 'desc' }, take: 5 }),
      this.prisma.feedback.findMany({ where: { tenantId: id }, orderBy: { lastAt: 'desc' }, take: 10, select: { id: true, kind: true, text: true, status: true, userName: true, lastAt: true } }),
      this.prisma.platformAuditLog.findMany({ where: { targetTenantId: id }, orderBy: { timestamp: 'desc' }, take: 15, select: { id: true, timestamp: true, actorName: true, action: true, summary: true } }),
      this.prisma.clientError.count({ where: { tenantId: id, createdAt: { gte: since } } }),
      this.prisma.whatsAppAccount.findUnique({ where: { tenantId: id }, select: { phone: true, health: true, healthNote: true, healthAt: true, quality: true } }),
      this.prisma.webhookDelivery.count({ where: { tenantId: id, status: 'FAILED', updatedAt: { gte: since } } }),
    ]);
    const { isInternal, _count, users, ...rest } = t;
    const seen = users.map((u) => u.lastLoginAt?.getTime() || 0).reduce((a, b) => Math.max(a, b), 0);
    return {
      ...rest,
      admin: users.find((u) => ADMIN_ROLES.includes(u.role)) || users[0] || null,
      counts: _count,
      lastSignInAt: seen ? new Date(seen) : null,
      users,
      notes,
      feedback: feedback.map((f) => ({ ...f, text: f.text.slice(0, 200) })),
      history,
      errorsWeek: errors,
      whatsapp, // null: not connected
      failedDeliveries,
    };
  }
}
