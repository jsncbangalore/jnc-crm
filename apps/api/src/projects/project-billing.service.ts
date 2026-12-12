import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { REPEATS, Repeat, addDays, addMonths, indianDay, nextPeriod, periodsUntil } from './project-periods.util';
import { ChargeDto, ChargePeriodDto } from './project-work.dto';
import { BILLING, ProjectsService, hasRole } from './projects.service';

/** Papers that are income. A proforma, a challan and a purchase order are not. */
export const SALES_PAPERS = ['tax_invoice', 'sez_invoice', 'bill_of_supply', 'debit_note'];
const TX = { timeout: 30000, maxWait: 10000 };
const invoiceFields = { select: { id: true, invoiceNumber: true, invoiceDate: true, totalAmount: true, paymentStatus: true, isVoided: true } } as const;
const runs = { invoices: { include: { invoice: invoiceFields }, orderBy: { createdAt: 'asc' as const } } };

/** A voided or deleted invoice does not count: the amount is open again */
const settled = (r: { skipped: boolean; invoice: { isVoided: boolean } | null }) => r.skipped || Boolean(r.invoice && !r.invoice.isVoided);
const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayOf = (d: { charge: any; period: string }) => (d.period === 'once' ? indianDay(d.charge.doneAt) : d.period);

/** What the customer pays for a project: steps paid once and amounts that repeat. Invoices are always made and checked by a person. */
@Injectable()
export class ProjectBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
  ) {}

  private async open(id: string, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    if (!hasRole(user, BILLING)) throw new ForbiddenException('Only administrators, accountants and project managers can change what the customer pays.');
    this.projects.open(project);
    return project;
  }

  private async charge(projectId: string, chargeId: string) {
    const charge = await this.prisma.projectCharge.findFirst({ where: { id: chargeId, projectId }, include: runs });
    if (!charge) throw new NotFoundException('This is no longer there. Open the project again.');
    return charge;
  }

  /** Periods that need an invoice now, and the next one to come */
  private state(c: any, projectStatus: string): { due: string[]; next: string | null; settled: boolean } {
    const today = indianDay();
    const closed = new Set<string>(c.invoices.filter(settled).map((r: any) => r.period));
    if (!c.repeat) return { due: c.doneAt && !closed.has('once') ? ['once'] : [], next: null, settled: closed.has('once') };
    const running = !['completed', 'cancelled', 'on_hold'].includes(projectStatus);
    return {
      due: running ? periodsUntil(c.startDay, c.repeat, today, c.endDay).filter((p) => !closed.has(p)) : [],
      next: running ? nextPeriod(c.startDay, c.repeat, today, c.endDay) : null,
      settled: false,
    };
  }

  async list(project: { id: string; status: string }) {
    const rows = await this.prisma.projectCharge.findMany({ where: { projectId: project.id }, include: runs, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map(({ invoices, ...c }) => ({
      ...c,
      ...this.state({ ...c, invoices }, project.status),
      invoices: invoices.map((r) => ({ period: r.period, skipped: r.skipped, invoice: r.invoice })),
    }));
  }

  private check(dto: ChargeDto) {
    if (!dto.repeat) return { ...dto, repeat: null, endDay: null, startDay: dto.startDay || null };
    if (!dto.startDay) throw new BadRequestException('Enter the day of the first invoice.');
    if (dto.endDay && dto.endDay < dto.startDay) throw new BadRequestException('The last day is before the first invoice.');
    return { ...dto, endDay: dto.endDay || null };
  }

  async add(id: string, charges: ChargeDto[], user: ScopedUser) {
    const project = await this.open(id, user);
    const now = Date.now();
    await this.prisma.projectCharge.createMany({
      data: charges.map((c, n) => ({ ...this.check(c), projectId: id, createdById: user.id, createdAt: new Date(now + n) })), // keeps the order
    });
    await this.projects.log(user, 'PROJECT_CHARGE_ADDED', id, { name: project.name, charges: charges.map((c) => ({ title: c.title, amount: c.amount, repeat: c.repeat || 'once' })) });
    return this.list(project);
  }

  async change(id: string, chargeId: string, dto: ChargeDto, user: ScopedUser) {
    const project = await this.open(id, user);
    const old = await this.charge(id, chargeId);
    const data = this.check(dto);
    if (old.invoices.some(settled)) {
      if (!old.repeat) throw new BadRequestException('This is already invoiced, so it cannot be changed.');
      if (data.repeat !== old.repeat || data.startDay !== old.startDay) {
        throw new BadRequestException('Invoices were already made for this, so the first day and how often cannot change. Enter a last day here, and add a new one.');
      }
    }
    await this.prisma.projectCharge.update({ where: { id: chargeId }, data });
    await this.projects.log(user, 'PROJECT_CHARGE_CHANGED', id, { name: project.name, title: data.title, amount: data.amount }, { title: old.title, amount: old.amount });
    return this.list(project);
  }

  async remove(id: string, chargeId: string, user: ScopedUser) {
    const project = await this.open(id, user);
    const old = await this.charge(id, chargeId);
    if (old.invoices.some((r) => r.invoice && !r.invoice.isVoided)) {
      throw new BadRequestException(old.repeat ? 'Invoices were made for this, so it cannot be deleted. Enter a last day to stop it.' : 'This is already invoiced, so it cannot be deleted.');
    }
    await this.prisma.projectCharge.delete({ where: { id: chargeId } });
    await this.projects.log(user, 'PROJECT_CHARGE_REMOVED', id, null, { name: project.name, title: old.title, amount: old.amount });
    return this.list(project);
  }

  /** The step is finished, so the customer can get the invoice */
  async setDone(id: string, chargeId: string, done: boolean, user: ScopedUser) {
    const project = await this.open(id, user);
    const old = await this.charge(id, chargeId);
    if (old.repeat) throw new BadRequestException('Only a step that is paid once can be finished.');
    if (!done && old.invoices.some(settled)) throw new BadRequestException('This step is already invoiced.');
    await this.prisma.projectCharge.update({ where: { id: chargeId }, data: { doneAt: done ? old.doneAt || new Date() : null, noticedFor: done ? undefined : null } });
    return this.list(project);
  }

  private checkPeriod(c: { repeat: string | null; startDay: string | null; endDay: string | null }, period: string) {
    const real = c.repeat ? periodsUntil(c.startDay!, c.repeat as Repeat, addDays(indianDay(), 370), c.endDay).includes(period) : period === 'once';
    if (!real) throw new BadRequestException('This invoice day does not belong here. Open the project again.');
  }

  /** Starting values for the invoice form: a person checks it and saves it, so invoice numbers stay in order */
  async prefill(id: string, chargeId: string, period: string, user: ScopedUser) {
    const project = await this.open(id, user);
    const c = await this.charge(id, chargeId);
    this.checkPeriod(c, period);
    if (c.invoices.some((r) => r.period === period && settled(r))) throw new BadRequestException('An invoice was already made for this.');
    const customer = project.customerId
      ? await this.prisma.company.findFirst({ where: { id: project.customerId, tenantId: project.tenantId }, include: { contacts: { orderBy: { createdAt: 'asc' }, take: 1 } } })
      : null;
    const until = c.repeat && addDays(addMonths(period, REPEATS[c.repeat as Repeat]), -1);
    return {
      docType: 'tax_invoice',
      projectId: id,
      customerId: customer?.id || null,
      customerName: customer?.name || '',
      customerPhone: customer?.contacts[0]?.phone || '',
      customerEmail: customer?.billingEmail || customer?.contacts[0]?.email || '',
      customerGstin: customer?.gstin || '',
      customerState: customer?.state || '',
      billingAddress: [customer?.address, customer?.city].filter(Boolean).join(', '),
      lines: [{ description: until ? `${c.title} (${shortDay(period)} to ${shortDay(until)})` : c.title, hsnCode: c.hsnCode, unit: 'Job', quantity: 1, unitPrice: c.amount, taxRate: c.taxRate }],
    };
  }

  /** Remembers the invoice of a period, or that it needs none */
  async settle(id: string, chargeId: string, dto: ChargePeriodDto, user: ScopedUser) {
    const project = await this.open(id, user);
    const invoice = dto.invoiceId
      ? await this.prisma.invoice.findFirst({
          where: { id: dto.invoiceId, tenantId: project.tenantId, isVoided: false, docType: { in: SALES_PAPERS } },
          select: { id: true, invoiceNumber: true },
        })
      : null;
    if (!dto.invoiceId && !dto.skip) throw new BadRequestException('The invoice is missing.');
    if (dto.invoiceId && !invoice) throw new BadRequestException('This paper is not a tax invoice, so the step still waits for its invoice.');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "ProjectCharge" WHERE "id" = ${chargeId} FOR UPDATE`; // two people at the same time
      const c = await tx.projectCharge.findFirst({ where: { id: chargeId, projectId: id }, include: runs });
      if (!c) throw new NotFoundException('This is no longer there. Open the project again.');
      this.checkPeriod(c, dto.period);
      if (c.invoices.some((r) => r.period === dto.period && settled(r))) throw new BadRequestException('An invoice was already made for this.');
      const data = { invoiceId: invoice?.id || null, skipped: !invoice };
      await tx.chargeInvoice.upsert({ where: { chargeId_period: { chargeId, period: dto.period } }, create: { chargeId, period: dto.period, ...data }, update: data });
      if (!c.repeat && !c.doneAt) await tx.projectCharge.update({ where: { id: chargeId }, data: { doneAt: new Date() } });
    }, TX);
    await this.projects.log(user, invoice ? 'PROJECT_CHARGE_INVOICED' : 'PROJECT_CHARGE_SKIPPED', id, { name: project.name, period: dto.period, invoice: invoice?.invoiceNumber });
    return this.list(project);
  }

  /** "No invoice needed" was a mistake */
  async unskip(id: string, chargeId: string, period: string, user: ScopedUser) {
    const project = await this.open(id, user);
    await this.prisma.chargeInvoice.deleteMany({ where: { charge: { id: chargeId, projectId: id }, period, skipped: true } });
    return this.list(project);
  }

  /** Invoices to make now, for every project in the given filter. The oldest comes first. */
  async dueFor(where: any) {
    const rows = await this.prisma.projectCharge.findMany({
      where: { project: { ...where, archivedAt: null }, OR: [{ repeat: { not: null } }, { doneAt: { not: null } }] },
      include: { ...runs, project: { select: { id: true, name: true, status: true, tenantId: true, managerId: true, customer: { select: { name: true } } } } },
    });
    return rows
      .flatMap((c) => this.state(c, c.project.status).due.map((period) => ({ charge: c, period })))
      .sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
  }

  async due(where: any) {
    return (await this.dueFor(where)).map((d) => ({
      chargeId: d.charge.id,
      period: d.period,
      day: dayOf(d),
      title: d.charge.title,
      amount: d.charge.amount,
      taxRate: d.charge.taxRate,
      projectId: d.charge.project.id,
      project: d.charge.project.name,
      customer: d.charge.project.customer?.name || null,
    }));
  }
}
