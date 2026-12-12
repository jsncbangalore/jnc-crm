import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { pair, usedByProject } from '../inventory/stock-figures.util';
import { ProjectBillingService, SALES_PAPERS } from './project-billing.service';
import { costOnDay, indianDay } from './project-periods.util';
import { StaffCostDto } from './project-work.dto';
import { BILLING, MONEY, ProjectsService, hasRole } from './projects.service';

const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100 || 0;
type ProjectName = { id: string; name: string };

export interface Figures {
  /** Invoices without GST, credit notes taken off */
  invoiced: number;
  /** The part of it that is the customer's advertising money */
  adMoney: number;
  /** With GST */
  invoicedWithGst: number;
  received: number;
  due: number;
  components: number;
  bills: number;
  work: number;
  hours: number;
  cost: number;
  profit: number;
  /** People with hours but no cost per hour */
  noCost: string[];
}

@Injectable()
export class ProjectMoneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly billing: ProjectBillingService,
  ) {}

  private needMoney(user: ScopedUser) {
    if (!hasRole(user, MONEY)) throw new ForbiddenException('Only administrators and accountants can see costs and profit.');
  }

  // ─── Cost of people's time ───────────────────────────────────────────────

  async staffCosts(user: ScopedUser) {
    this.needMoney(user);
    const tenantId = requireTenantId(user);
    const [people, costs] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, deletedAt: null, isActive: true }, select: { id: true, name: true, employeeCode: true }, orderBy: { name: 'asc' } }),
      this.prisma.staffCost.findMany({ where: { tenantId }, orderBy: { fromDay: 'asc' }, select: { userId: true, fromDay: true, perHour: true } }),
    ]);
    const today = indianDay();
    return people.map((p) => {
      const mine = costs.filter((c) => c.userId === p.id).map(({ fromDay, perHour }) => ({ fromDay, perHour }));
      return { ...p, perHour: costOnDay(mine, today), costs: mine };
    });
  }

  async saveStaffCost(dto: StaffCostDto, user: ScopedUser) {
    this.needMoney(user);
    const tenantId = requireTenantId(user);
    const person = await this.prisma.user.findFirst({ where: { id: dto.userId, tenantId, deletedAt: null }, select: { id: true, name: true } });
    if (!person) throw new BadRequestException('The chosen person was not found.');
    const key = { userId: person.id, fromDay: dto.fromDay };
    if (dto.perHour == null) await this.prisma.staffCost.deleteMany({ where: key });
    else await this.prisma.staffCost.upsert({ where: { userId_fromDay: key }, create: { ...key, tenantId, perHour: dto.perHour }, update: { perHour: dto.perHour } });
    // The amount itself stays out of the log: more people can read that
    await this.projects.log(user, dto.perHour == null ? 'STAFF_COST_REMOVED' : 'STAFF_COST_SAVED', person.id, { name: person.name, fromDay: dto.fromDay });
    return this.staffCosts(user);
  }

  // ─── Figures ─────────────────────────────────────────────────────────────

  /** Lines of supplier bills for services. Goods are counted when the project uses them, so they are left out here. */
  private async directBills(tenantId: string, projects: ProjectName[]) {
    const names = projects.map((p) => p.name.trim().toLowerCase());
    const rows = await this.prisma.$queryRaw<any[]>`
      SELECT lower(trim(coalesce(e->>'project', b."project"))) AS name, e->>'subtotal' AS subtotal, e->>'total' AS total, b."otherCharges", b."subtotal" AS whole
      FROM "PurchaseBill" b
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b."items") = 'array' THEN b."items" ELSE '[]'::jsonb END) e
      LEFT JOIN "Sku" s ON s."id" = e->>'skuId' AND s."tenantId" = b."tenantId"
      WHERE b."tenantId" = ${tenantId} AND b."deletedAt" IS NULL AND b."status" = 'posted' AND jsonb_typeof(e) = 'object'
        AND lower(trim(coalesce(e->>'project', b."project"))) = ANY(${names})
        AND (s."isService" IS TRUE OR coalesce(e->>'kind', CASE WHEN b."billType" = 'stock' THEN 'goods' ELSE 'service' END) <> 'goods')`;
    const sums = new Map<string, number>();
    for (const r of rows) {
      const line = Number(r.subtotal ?? r.total) || 0;
      const charges = Number(r.whole) > 0 ? ((Number(r.otherCharges) || 0) * line) / Number(r.whole) : 0;
      sums.set(r.name, (sums.get(r.name) || 0) + line + charges);
    }
    return (name: string) => sums.get(name.trim().toLowerCase()) || 0;
  }

  async figures(tenantId: string, projects: ProjectName[]): Promise<Map<string, Figures>> {
    const out = new Map<string, Figures>();
    if (!projects.length) return out;
    const ids = projects.map((p) => p.id);
    const [invoices, { used }, bills, hours, costs] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { tenantId, projectId: { in: ids }, isVoided: false, docType: { in: [...SALES_PAPERS, 'credit_note'] } },
        select: {
          projectId: true, docType: true, subtotal: true, totalAmount: true, balanceDue: true, paymentStatus: true,
          charges: { select: { charge: { select: { adMoney: true, amount: true } } } },
        },
      }),
      usedByProject(this.prisma, tenantId, projects),
      this.directBills(tenantId, projects),
      this.prisma.dailyWorkEntry.groupBy({ by: ['projectId', 'userId', 'workDate'], where: { tenantId, projectId: { in: ids } }, _sum: { hours: true } }),
      this.prisma.staffCost.findMany({ where: { tenantId }, select: { userId: true, fromDay: true, perHour: true } }),
    ]);
    const skuIds = [...new Set([...used.keys()].map((k) => k.slice(0, k.indexOf('|'))))];
    const [skus, people] = await Promise.all([
      this.prisma.sku.findMany({ where: { id: { in: skuIds }, tenantId }, select: { id: true, avgCost: true, costPrice: true } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set(hours.map((h) => h.userId))] } }, select: { id: true, name: true } }),
    ]);
    const costsOf = new Map(people.map((p) => [p.id, costs.filter((c) => c.userId === p.id)]));

    for (const p of projects) {
      const f = { invoiced: 0, adMoney: 0, invoicedWithGst: 0, due: 0 };
      for (const i of invoices) {
        if (i.projectId !== p.id) continue;
        const sign = i.docType === 'credit_note' ? -1 : 1;
        f.invoiced += sign * i.subtotal;
        f.invoicedWithGst += sign * i.totalAmount;
        f.due += sign * (i.balanceDue ?? (i.paymentStatus === 'paid' ? 0 : i.totalAmount));
        if (sign > 0) f.adMoney += Math.min(i.subtotal, i.charges.reduce((s, c) => s + (c.charge.adMoney ? c.charge.amount : 0), 0));
      }
      const components = skus.reduce((s, k) => s + (used.get(pair(k.id, p.name)) || 0) * (k.avgCost ?? k.costPrice ?? 0), 0);
      let [work, total] = [0, 0];
      const noCost = new Set<string>();
      for (const h of hours) {
        if (h.projectId !== p.id) continue;
        const n = h._sum.hours || 0;
        const perHour = costOnDay(costsOf.get(h.userId) || [], h.workDate);
        total += n;
        if (perHour == null) noCost.add(people.find((x) => x.id === h.userId)?.name || 'Former user');
        else work += n * perHour;
      }
      const direct = bills(p.name);
      const cost = components + direct + work;
      out.set(p.id, {
        invoiced: money(f.invoiced),
        adMoney: money(f.adMoney),
        invoicedWithGst: money(f.invoicedWithGst),
        due: money(f.due),
        received: money(f.invoicedWithGst - f.due),
        components: money(components),
        bills: money(direct),
        work: money(work),
        hours: money(total),
        cost: money(cost),
        profit: money(f.invoiced - cost),
        noCost: [...noCost],
      });
    }
    return out;
  }

  /** The Money tab. Costs and profit only for administrators and accountants. */
  async get(id: string, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    if (!hasRole(user, BILLING)) throw new ForbiddenException('Only administrators, accountants and project managers can see the money of a project.');
    const where = { tenantId: project.tenantId, projectId: id, deletedAt: null };
    const [all, charges, quoted, ordered, ads] = await Promise.all([
      this.figures(project.tenantId, [project]),
      this.billing.list(project),
      this.prisma.quotation.aggregate({ where: { ...where, status: { notIn: ['rejected', 'expired'] } }, _sum: { subtotal: true }, _count: { _all: true } }),
      this.prisma.order.aggregate({ where: { ...where, status: { not: 'cancelled' } }, _sum: { subtotal: true }, _count: { _all: true } }),
      this.prisma.campaignFigure.aggregate({ where: { campaign: { projectId: id, paidByUs: true } }, _sum: { spend: true } }),
    ]);
    const { components, bills, work, cost, profit, noCost, ...income } = all.get(id)!;
    return {
      ...income,
      budget: project.budget,
      quoted: { count: quoted._count._all, amount: money(quoted._sum.subtotal || 0) },
      ordered: { count: ordered._count._all, amount: money(ordered._sum.subtotal || 0) },
      adSpend: money(ads._sum.spend || 0),
      charges,
      costs: hasRole(user, MONEY) ? { components, bills, work, cost, profit, noCost } : null,
    };
  }

  /** Budget and profit of every project */
  async overview(user: ScopedUser) {
    this.needMoney(user);
    const tenantId = requireTenantId(user);
    const projects = await this.prisma.project.findMany({
      where: { tenantId },
      select: { id: true, name: true, status: true, budget: true, archivedAt: true, customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const figures = await this.figures(tenantId, projects);
    return projects.map(({ customer, ...p }) => ({ ...p, customer: customer?.name || null, ...figures.get(p.id)! }));
  }
}
