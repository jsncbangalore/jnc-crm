import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86400000;
const ADMIN_ROLES = ['administrator', 'tenant_admin', 'admin'];

/** New companies, their trial, whether anybody uses them, and the platform team's call notes */
@Injectable()
export class SignupsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(days: number) {
    const since = new Date(Date.now() - days * DAY);
    const tenants = await this.prisma.tenant.findMany({
      where: { isInternal: false, deletedAt: null, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true, name: true, code: true, email: true, phone: true, city: true, state: true, status: true, signupSource: true, trialEndsAt: true, createdAt: true, businessTypes: true,
        _count: { select: { users: true, leads: true, quotations: true, invoices: true } },
        users: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { name: true, email: true, phone: true, role: true, lastLoginAt: true } },
        platformNotes: { orderBy: { createdAt: 'desc' }, take: 1, select: { text: true, authorName: true, createdAt: true, nextCallAt: true } },
      },
    });
    const notes = await this.prisma.tenantNote.groupBy({ by: ['tenantId'], where: { tenantId: { in: tenants.map((t) => t.id) } }, _count: true });
    const noteCount = new Map(notes.map((n) => [n.tenantId, n._count]));
    return {
      items: tenants.map(({ users, platformNotes, _count, ...t }) => {
        const admin = users.find((u) => ADMIN_ROLES.includes(u.role)) || users[0];
        const seen = users.map((u) => u.lastLoginAt?.getTime() || 0).reduce((a, b) => Math.max(a, b), 0);
        return {
          ...t,
          admin: admin ? { name: admin.name, email: admin.email, phone: admin.phone || t.phone } : null,
          counts: { users: _count.users, leads: _count.leads, quotations: _count.quotations, invoices: _count.invoices },
          lastSignInAt: seen ? new Date(seen) : null,
          lastNote: platformNotes[0] ? { text: platformNotes[0].text, authorName: platformNotes[0].authorName, createdAt: platformNotes[0].createdAt } : null,
          nextCallAt: platformNotes[0]?.nextCallAt || null,
          notes: noteCount.get(t.id) || 0,
        };
      }),
    };
  }

  /** Website demo requests: leads in the company set in PLATFORM_LEADS_TENANT_ID */
  async demoRequests(days: number) {
    const ref = process.env.PLATFORM_LEADS_TENANT_ID?.trim();
    if (!ref) return { configured: false, company: null, items: [] };
    const home = await this.prisma.tenant.findFirst({ where: { OR: [{ id: ref }, { code: ref }] }, select: { id: true, name: true, code: true } });
    if (!home) return { configured: false, company: null, items: [] };
    const leads = await this.prisma.lead.findMany({
      where: { tenantId: home.id, source: 'website_demo', deletedAt: null, createdAt: { gte: new Date(Date.now() - days * DAY) } },
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: { id: true, leadNumber: true, status: true, customerName: true, customerEmail: true, customerPhone: true, city: true, productCategory: true, queryMessage: true, rawPayload: true, createdAt: true },
    });
    // Did this person make an account later?
    const emails = [...new Set(leads.map((l) => l.customerEmail?.toLowerCase()).filter((e): e is string => Boolean(e)))];
    const users = emails.length
      ? await this.prisma.user.findMany({ where: { email: { in: emails, mode: 'insensitive' }, deletedAt: null, tenantId: { not: null } }, select: { email: true, tenant: { select: { id: true, name: true, code: true } } } })
      : [];
    const joined = new Map(users.filter((u) => u.tenant).map((u) => [u.email.toLowerCase(), u.tenant]));
    return {
      configured: true,
      company: home,
      items: leads.map(({ rawPayload, queryMessage, ...l }) => {
        let company = '';
        try {
          company = String(JSON.parse(rawPayload || '{}').company || '');
        } catch {
          // an old lead without details
        }
        return { ...l, company, message: (queryMessage || '').replace(/^\[Track: [^\]]*\]\s*/, ''), joined: (l.customerEmail && joined.get(l.customerEmail.toLowerCase())) || null };
      }),
    };
  }

  private async tenant(id: string) {
    const t = await this.prisma.tenant.findFirst({ where: { id, isInternal: false }, select: { id: true, name: true, code: true } });
    if (!t) throw new NotFoundException('This company was not found.');
    return t;
  }

  async notes(tenantId: string) {
    await this.tenant(tenantId);
    return { items: await this.prisma.tenantNote.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 200 }) };
  }

  async addNote(tenantId: string, text: string, nextCallAt: string | undefined, user: any) {
    await this.tenant(tenantId);
    const next = nextCallAt ? new Date(nextCallAt) : null;
    if (next && next.getTime() < Date.now() - DAY) throw new BadRequestException('The next call cannot be in the past.');
    await this.prisma.tenantNote.create({ data: { tenantId, text, nextCallAt: next, authorId: user.id, authorName: user.name || 'Platform team' } });
    return this.notes(tenantId);
  }
}
