import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { addDays, indianDay } from './project-periods.util';
import { RenewDto, RenewalDto, SupportRequestDto } from './project-work.dto';
import { BILLING, ProjectsService, SEE_ALL, hasRole } from './projects.service';

const person = { select: { id: true, name: true } } as const;
const RENEWAL_EDITORS = [...new Set([...SEE_ALL, ...BILLING])];
const trimmed = (v?: string) => (v === undefined ? undefined : v.trim() || null);
/** SAC codes most companies use for this work. The invoice form shows it, so it can be changed. */
const usualSac = (type: string | null) => (type === 'marketing' ? '998361' : type === 'it' ? '998314' : null);

@Injectable()
export class ProjectSupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
  ) {}

  private async open(id: string, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    this.projects.open(project);
    return project;
  }

  async get(id: string, user: ScopedUser) {
    await this.projects.find(id, user);
    const [requests, renewals, hours] = await Promise.all([
      this.prisma.supportRequest.findMany({ where: { projectId: id }, include: { assignee: person }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      this.prisma.projectRenewal.findMany({ where: { projectId: id }, orderBy: [{ endDay: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.dailyWorkEntry.groupBy({ by: ['requestId'], where: { projectId: id, requestId: { not: null } }, _sum: { hours: true } }),
    ]);
    const billing = hasRole(user, BILLING);
    const all = hasRole(user, SEE_ALL);
    return {
      requests: requests.map((r) => ({ ...r, hours: hours.find((h) => h.requestId === r.id)?._sum.hours || 0, canRemove: all || r.createdById === user.id })),
      renewals: renewals.map((r) => ({ ...r, price: billing ? r.price : null })),
      canRenew: hasRole(user, RENEWAL_EDITORS),
      canPrice: billing,
    };
  }

  // ─── Support requests ────────────────────────────────────────────────────

  private requestData(dto: SupportRequestDto, old?: any) {
    const status = dto.status ?? old?.status ?? 'open';
    return {
      title: dto.title?.trim(),
      details: trimmed(dto.details),
      reportedBy: trimmed(dto.reportedBy),
      solution: trimmed(dto.solution),
      priority: dto.priority,
      assigneeId: dto.assigneeId,
      status,
      solvedAt: status === 'solved' ? old?.solvedAt || new Date() : null,
    };
  }

  async addRequest(id: string, dto: SupportRequestDto, user: ScopedUser) {
    const project = await this.open(id, user);
    if (!dto.title?.trim()) throw new BadRequestException('Enter the problem.');
    if (dto.assigneeId) await this.projects.checkPerson(project.tenantId, dto.assigneeId);
    const saved = await this.prisma.supportRequest.create({ data: { ...this.requestData(dto), title: dto.title.trim(), projectId: id, createdById: user.id } });
    await this.projects.addMember(id, dto.assigneeId, user);
    return saved;
  }

  private async request(id: string, requestId: string) {
    const found = await this.prisma.supportRequest.findFirst({ where: { id: requestId, projectId: id } });
    if (!found) throw new NotFoundException('This support request is no longer there.');
    return found;
  }

  async changeRequest(id: string, requestId: string, dto: SupportRequestDto, user: ScopedUser) {
    const project = await this.open(id, user);
    const old = await this.request(id, requestId);
    const given = dto.assigneeId && dto.assigneeId !== old.assigneeId;
    if (given) await this.projects.checkPerson(project.tenantId, dto.assigneeId!);
    const saved = await this.prisma.supportRequest.update({ where: { id: requestId }, data: this.requestData(dto, old) });
    if (given) await this.projects.addMember(id, dto.assigneeId, user);
    return saved;
  }

  async removeRequest(id: string, requestId: string, user: ScopedUser) {
    await this.open(id, user);
    const old = await this.request(id, requestId);
    if (old.createdById !== user.id && !hasRole(user, SEE_ALL)) throw new ForbiddenException('Only the person who added this request, or a manager, can delete it.');
    await this.prisma.supportRequest.delete({ where: { id: requestId } }); // its hours stay with the project
    return { success: true };
  }

  // ─── Contracts, domains, licences ────────────────────────────────────────

  private async openRenewals(id: string, user: ScopedUser) {
    const project = await this.open(id, user);
    if (!hasRole(user, RENEWAL_EDITORS)) throw new ForbiddenException('Only managers and accountants can change contracts and licences.');
    return project;
  }

  private async renewal(id: string, renewalId: string) {
    const found = await this.prisma.projectRenewal.findFirst({ where: { id: renewalId, projectId: id } });
    if (!found) throw new NotFoundException('This is no longer there. Open the project again.');
    return found;
  }

  private renewalData(dto: RenewalDto, user: ScopedUser, old?: any) {
    const start = dto.startDay === undefined ? old?.startDay : dto.startDay;
    const end = dto.endDay ?? old?.endDay;
    if (!end) throw new BadRequestException('Enter the end day.');
    if (start && end < start) throw new BadRequestException('The end day is before the start day.');
    return {
      kind: dto.kind,
      name: dto.name?.trim(),
      provider: trimmed(dto.provider),
      notes: trimmed(dto.notes),
      startDay: dto.startDay,
      endDay: dto.endDay,
      price: hasRole(user, BILLING) ? dto.price : undefined,
      closedAt: dto.closed === undefined ? undefined : dto.closed ? old?.closedAt || new Date() : null,
      ...(old && end !== old.endDay ? { remindedDays: null } : {}), // a new end day gets its own reminders
    };
  }

  async addRenewal(id: string, dto: RenewalDto, user: ScopedUser) {
    const project = await this.openRenewals(id, user);
    const data = this.renewalData(dto, user);
    if (!data.kind || !data.name) throw new BadRequestException('Enter the name.');
    const saved = await this.prisma.projectRenewal.create({ data: { ...data, kind: data.kind, name: data.name, endDay: dto.endDay!, projectId: id, createdById: user.id } });
    await this.projects.log(user, 'PROJECT_RENEWAL_ADDED', id, { name: project.name, renewal: saved.name, endDay: saved.endDay });
    return saved;
  }

  async changeRenewal(id: string, renewalId: string, dto: RenewalDto, user: ScopedUser) {
    const project = await this.openRenewals(id, user);
    const old = await this.renewal(id, renewalId);
    const saved = await this.prisma.projectRenewal.update({ where: { id: renewalId }, data: this.renewalData(dto, user, old) });
    if (saved.endDay !== old.endDay || Boolean(saved.closedAt) !== Boolean(old.closedAt)) {
      await this.projects.log(user, 'PROJECT_RENEWAL_CHANGED', id, { name: project.name, renewal: saved.name, endDay: saved.endDay, closed: Boolean(saved.closedAt) }, { endDay: old.endDay });
    }
    return saved;
  }

  async removeRenewal(id: string, renewalId: string, user: ScopedUser) {
    const project = await this.openRenewals(id, user);
    const old = await this.renewal(id, renewalId);
    await this.prisma.projectRenewal.delete({ where: { id: renewalId } });
    await this.projects.log(user, 'PROJECT_RENEWAL_REMOVED', id, null, { name: project.name, renewal: old.name, endDay: old.endDay });
    return { success: true };
  }

  /** The next year. With charge, the price goes to "Invoices to make". */
  async renew(id: string, renewalId: string, dto: RenewDto, user: ScopedUser) {
    const project = await this.openRenewals(id, user);
    const old = await this.renewal(id, renewalId);
    if (dto.endDay <= old.endDay) throw new BadRequestException('The new end day must be after the old one.');
    if (dto.charge && !hasRole(user, BILLING)) throw new ForbiddenException('Only administrators, accountants and project managers can add an amount to invoice.');
    if (dto.charge && !old.price) throw new BadRequestException('Enter the price first, then renew.');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.projectRenewal.updateMany({
        where: { id: renewalId, endDay: old.endDay }, // a second click must not renew twice
        data: { startDay: addDays(old.endDay, 1), endDay: dto.endDay, closedAt: null, remindedDays: null },
      });
      if (!count) throw new BadRequestException('This was just renewed by someone else. Open the project again.');
      if (dto.charge) {
        await tx.projectCharge.create({
          data: {
            projectId: id,
            title: `${old.name} - renewal until ${dto.endDay.split('-').reverse().join('-')}`,
            amount: old.price!,
            hsnCode: usualSac(project.type),
            startDay: indianDay(),
            doneAt: new Date(),
            createdById: user.id,
          },
        });
      }
    });
    await this.projects.log(user, 'PROJECT_RENEWED', id, { name: project.name, renewal: old.name, endDay: dto.endDay }, { endDay: old.endDay });
    return { success: true };
  }

  /** Ends in 60 days or less, or is already over */
  async ending(where: any) {
    const rows = await this.prisma.projectRenewal.findMany({
      where: { closedAt: null, endDay: { lte: addDays(indianDay(), 60) }, project: { ...where, archivedAt: null } },
      include: { project: { select: { id: true, name: true, customer: { select: { name: true } } } } },
      orderBy: { endDay: 'asc' },
      take: 500,
    });
    return rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, endDay: r.endDay, projectId: r.project.id, project: r.project.name, customer: r.project.customer?.name || null }));
  }

  async openRequests(where: any) {
    return this.prisma.supportRequest.findMany({
      where: { status: { not: 'solved' }, project: { ...where, archivedAt: null } },
      select: { id: true, title: true, priority: true, status: true, createdAt: true, assignee: person, project: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
  }
}
