import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser, ScopingService } from '../auth/scoping.service';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { canAccessPage, isAdminOrSubAdminRole } from '../common/roles-permissions';
import { requireTenantId } from '../common/tenant.util';
import { ALL_SOURCE_NAMES, SOURCES, SOURCE_KEYS, SourceKey, indiaStarts, maskEmail, sourceKeyOf } from './lead-sources.util';

const PER_PAGE = 20;
const CLOSED = ['won', 'lost'];
const MONTH_MS = 30 * 86_400_000;
/** Sign-in codes and passwords are nobody's business here */
const PRIVATE = ['code', 'password', 'credential', 'sign-in', 'verif'];

@Injectable()
export class LeadSourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoping: ScopingService,
  ) {}

  /** Which leads this person may see, or null when they have no access to leads at all */
  private async leadScope(user: ScopedUser) {
    const access = await getEffectivePermissionsForUser(this.prisma, user as any);
    if (!canAccessPage(access, 'leads', 'view')) return null;
    try {
      return this.scoping.getLeadScope(user);
    } catch {
      return null;
    }
  }

  async overview(key: SourceKey | 'all' | 'other', user: ScopedUser, page: number) {
    const tenantId = requireTenantId(user);
    const { today, month } = indiaStarts();
    const scope = await this.leadScope(user);
    const all = { tenantId, deletedAt: null };
    const mine = scope ? { AND: [scope, all] } : all;
    const chosen = key === 'all' ? {} : { source: key === 'other' ? { notIn: ALL_SOURCE_NAMES } : { in: [...SOURCES[key].leads] } };
    const count = async (more: object) => (await this.prisma.lead.groupBy({ by: ['source'], where: { AND: [mine, more] }, _count: { _all: true } })).map((r) => ({ key: sourceKeyOf(r.source), n: r._count._all }));
    const [total, now, thisMonth, won, waiting, items, problems] = await Promise.all([
      count({}), count({ createdAt: { gte: today } }), count({ createdAt: { gte: month } }), count({ status: 'won' }), count({ status: 'new' }),
      scope
        ? this.prisma.lead.findMany({
            where: { AND: [mine, chosen] }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PER_PAGE, take: PER_PAGE,
            select: { id: true, leadNumber: true, customerName: true, customerPhone: true, productName: true, productCategory: true, status: true, source: true, createdAt: true, assignedTo: { select: { name: true } } },
          })
        : null,
      this.problems(tenantId, key, Boolean(scope)),
    ]);
    const countsOf = (wanted: string) => {
      const sum = (rows: { key: string; n: number }[]) => rows.reduce((s, r) => (wanted === 'all' || r.key === wanted ? s + r.n : s), 0);
      return { total: sum(total), today: sum(now), month: sum(thisMonth), won: sum(won), waiting: sum(waiting) };
    };
    const counts = countsOf(key);
    return {
      counts, sources: [...SOURCE_KEYS, 'other'].map((k) => ({ key: k, ...countsOf(k) })),
      leads: items && items.map((l) => ({ ...l, from: sourceKeyOf(l.source) })), page, pages: Math.max(1, Math.ceil(counts.total / PER_PAGE)), problems,
    };
  }

  /** The last 30 days: what could not be added, and enquiries from customers who were here already */
  private async problems(tenantId: string, key: SourceKey | 'all' | 'other', names: boolean) {
    if (key === 'other') return [];
    const logs = key === 'all' ? SOURCE_KEYS.flatMap((k) => [...SOURCES[k].logs]) : [...SOURCES[key].logs];
    const rows = await this.prisma.auditLog.findMany({
      where: {
        tenantId, action: 'WEBHOOK_DELIVERY', actorName: { in: logs }, timestamp: { gt: new Date(Date.now() - MONTH_MS) },
        OR: [{ afterState: { contains: '"status":"ERROR"' } }, { afterState: { contains: '"status":"DUPLICATE"' } }],
      },
      orderBy: { timestamp: 'desc' }, take: 100, select: { id: true, afterState: true, timestamp: true },
    });
    return rows.map((r) => {
      let state: any = {};
      try {
        state = JSON.parse(r.afterState || '{}');
      } catch {
        /* shown without a text */
      }
      const failed = state.status === 'ERROR';
      // Names and numbers of customers only for people who may open Leads
      const text = failed || names ? String(state.error || state.summary || '').slice(0, 300) : 'A customer who is already in Leads asked again.';
      return { id: r.id, at: r.timestamp, failed, text };
    });
  }

  /** Emails the company sent to customers. Only administrators see the full addresses. */
  async sentMail(user: ScopedUser, failedOnly: boolean, page: number) {
    const tenantId = requireTenantId(user);
    const { today, month } = indiaStarts();
    const all = { tenantId, channel: 'email', NOT: [...PRIVATE.map((word) => ({ subject: { contains: word, mode: 'insensitive' as const } })), { relatedEntityType: 'user' }] };
    const failed = { status: 'failed' };
    const count = (more: object) => this.prisma.messageLog.count({ where: { AND: [all, more] } });
    const where = { AND: [all, failedOnly ? failed : {}] };
    const [sentToday, sentMonth, notSent, total, items] = await Promise.all([
      count({ status: 'sent', sentAt: { gte: today } }), count({ status: 'sent', sentAt: { gte: month } }), count({ ...failed, sentAt: { gte: month } }),
      this.prisma.messageLog.count({ where }),
      this.prisma.messageLog.findMany({ where, orderBy: { sentAt: 'desc' }, skip: (page - 1) * PER_PAGE, take: PER_PAGE, select: { id: true, recipient: true, subject: true, status: true, errorMessage: true, relatedEntityType: true, sentAt: true } }),
    ]);
    const full = isAdminOrSubAdminRole(user.role);
    return {
      counts: { today: sentToday, month: sentMonth, failed: notSent }, page, pages: Math.max(1, Math.ceil(total / PER_PAGE)),
      items: items.map((m) => ({ ...m, recipient: full ? m.recipient : maskEmail(m.recipient) })),
    };
  }
}
