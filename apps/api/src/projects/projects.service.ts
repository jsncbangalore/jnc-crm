import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { visibleWorkUserIds } from '../activities/work-visibility';
import { ScopedUser, ScopingService } from '../auth/scoping.service';
import { AuditService } from '../audit/audit.service';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { canAccessPage, normalizeRole } from '../common/roles-permissions';
import { requireTenantId } from '../common/tenant.util';
import { findProjectByName, isGeneralProject, looseName } from './project-link.util';
import { addPartLines } from './project-parts.util';
import { CreateProjectDto, LinkDocumentDto, SaveTaskDto, UnlinkDocumentDto, UpdateProjectDto, UpdateTaskDto } from './projects.dto';

const PLATFORM = ['platform_super_admin', 'platform_admin'];
const ADMINS = [...PLATFORM, 'administrator', 'sub_administrator'];
export const EDITORS = [...ADMINS, 'project_manager'];
export const SEE_ALL = [...EDITORS, 'developer_lead'];
/** What a project costs and earns. The same people who see buying prices, without the store. */
export const MONEY = [...PLATFORM, 'administrator', 'accountant', 'finance_specialist'];
/** What the customer pays: quotations, steps, invoices */
export const BILLING = [...new Set([...EDITORS, ...MONEY])];
const SEE_PROJECTS = [...new Set([...SEE_ALL, ...MONEY])];
/** The store manager could always name a new project while taking goods out */
export const ADDERS = [...EDITORS, 'store_inventory_manager'];
/** Pages whose forms have a project box */
const FORM_PAGES = ['leads', 'quotations', 'orders', 'invoices', 'bills', 'inventory'];

const is = (user: ScopedUser, roles: string[]) => roles.includes(normalizeRole(user?.role));
export const hasRole = is;
const person = { select: { id: true, name: true, employeeCode: true } } as const;
const TX = { timeout: 30000, maxWait: 10000 };
const LINK_LIMIT = 100;

type DocKind = LinkDocumentDto['kind'];
const DOCS: Record<DocKind, { page: string; number: string; label: string }> = {
  lead: { page: 'leads', number: 'leadNumber', label: 'lead' },
  quotation: { page: 'quotations', number: 'quoteNumber', label: 'quotation' },
  order: { page: 'orders', number: 'orderNumber', label: 'order' },
  invoice: { page: 'invoices', number: 'invoiceNumber', label: 'invoice' },
};

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoping: ScopingService,
    private readonly auditService: AuditService,
  ) {}

  // ─── Who may do what ─────────────────────────────────────────────────────

  visible(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (is(user, SEE_PROJECTS)) return { tenantId };
    return { tenantId, OR: [{ assignments: { some: { userId: user.id } } }, { createdById: user.id }, { managerId: user.id }] };
  }

  private need(user: ScopedUser, roles: string[], message: string) {
    if (!is(user, roles)) throw new ForbiddenException(message);
  }

  async find(id: string, user: ScopedUser) {
    const project = await this.prisma.project.findFirst({ where: { id, ...this.visible(user) } });
    if (!project) throw new NotFoundException('Project not found.');
    return project;
  }

  log(user: ScopedUser, action: string, id: string, afterState: any, beforeState?: any) {
    return this.auditService.log({
      tenantId: requireTenantId(user), actorId: user.id, actorName: user.employeeCode, action, entityName: 'Project', entityId: id, beforeState, afterState,
    } as any);
  }

  // ─── Lists ───────────────────────────────────────────────────────────────

  async list(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const rows = await this.prisma.project.findMany({
      where: this.visible(user),
      orderBy: { createdAt: 'desc' },
      take: 2000,
      include: {
        customer: { select: { id: true, name: true } },
        manager: person,
        assignments: { select: { user: person } },
      },
    });
    const ids = rows.map((r) => r.id);
    const [tasks, hours] = await Promise.all([
      this.prisma.projectTask.groupBy({ by: ['projectId', 'status'], where: { projectId: { in: ids } }, _count: { _all: true } }),
      this.prisma.dailyWorkEntry.groupBy({ by: ['projectId'], where: { tenantId, projectId: { in: ids } }, _sum: { hours: true } }),
    ]);
    const money = is(user, SEE_PROJECTS);
    const projects = rows.map(({ assignments, budget, ...p }) => {
      const mine = tasks.filter((t) => t.projectId === p.id);
      const total = mine.reduce((s, t) => s + t._count._all, 0);
      return {
        ...p,
        budget: money ? budget : null,
        members: assignments.map((a) => a.user),
        tasks: total,
        tasksDone: mine.find((t) => t.status === 'done')?._count._all || 0,
        hours: hours.find((h) => h.projectId === p.id)?._sum.hours || 0,
      };
    });

    // Only someone who can join projects is asked about names that look alike
    const groups = new Map<string, { id: string; name: string }[]>();
    if (is(user, ADMINS)) {
      for (const p of rows) {
        const key = looseName(p.name);
        if (key) groups.set(key, [...(groups.get(key) || []), { id: p.id, name: p.name }]);
      }
    }
    return {
      projects,
      alike: [...groups.values()].filter((g) => g.length > 1),
      can: { edit: is(user, EDITORS), remove: is(user, ADMINS), seeAll: money, money: is(user, MONEY) },
    };
  }

  /** Names for the project box on forms. People who fill in those forms see every open project's name, nothing else. */
  async options(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const access = await getEffectivePermissionsForUser(this.prisma, user as any);
    const all = is(user, SEE_PROJECTS) || FORM_PAGES.some((p) => canAccessPage(access, p, 'view'));
    const projects = await this.prisma.project.findMany({
      where: { ...(all ? { tenantId } : this.visible(user)), archivedAt: null },
      select: { id: true, name: true, status: true, customerId: true },
      orderBy: { name: 'asc' },
      take: 2000,
    });
    return { projects, canAdd: is(user, ADDERS) };
  }

  /** People who can be in charge of a project or get a task */
  async people(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    return this.prisma.user.findMany({
      where: { tenantId, isActive: true, deletedAt: null },
      select: { id: true, name: true, employeeCode: true, role: true },
      orderBy: { name: 'asc' },
    });
  }

  // ─── One project ─────────────────────────────────────────────────────────

  async get(id: string, user: ScopedUser) {
    const base = await this.find(id, user);
    const tenantId = base.tenantId;
    const [project, entries, documents] = await Promise.all([
      this.prisma.project.findUniqueOrThrow({
        where: { id },
        include: {
          customer: { select: { id: true, name: true } },
          manager: person,
          createdBy: person,
          assignments: { select: { user: person } },
          tasks: { include: { assignee: person, createdBy: person }, orderBy: [{ createdAt: 'asc' }] },
          _count: { select: { parts: true, charges: true, renewals: true, contents: true, campaigns: true, files: { where: { contentId: null } }, requests: true } },
        },
      }),
      this.prisma.dailyWorkEntry.findMany({
        where: { tenantId, projectId: id },
        select: { id: true, workDate: true, workDone: true, hours: true, status: true, remarks: true, chargeable: true, user: person, request: { select: { id: true, title: true } } },
        orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
        take: 1000,
      }),
      this.documents(base, user),
    ]);
    const [byPerson, openRequests] = await Promise.all([
      this.prisma.dailyWorkEntry.groupBy({ by: ['userId', 'chargeable'], where: { tenantId, projectId: id }, _sum: { hours: true } }),
      this.prisma.supportRequest.count({ where: { projectId: id, status: { not: 'solved' } } }),
    ]);
    const people = await this.prisma.user.findMany({ where: { id: { in: byPerson.map((b) => b.userId) } }, select: person.select });
    const { assignments, budget, _count, ...rest } = project;
    const seeAll = is(user, SEE_PROJECTS);
    const visible = await visibleWorkUserIds(this.prisma, tenantId, user);
    const mayList = (userId: string) => !visible || visible.includes(userId);
    const ids = [...new Set(byPerson.map((b) => b.userId))].filter(mayList);
    const hoursOf = (userId: string, chargeable?: boolean) =>
      byPerson.filter((b) => b.userId === userId && (chargeable === undefined || b.chargeable === chargeable)).reduce((s, b) => s + (b._sum.hours || 0), 0);
    return {
      ...rest,
      parts: _count.parts,
      counts: { ..._count, openRequests },
      budget: seeAll ? budget : null,
      members: assignments.map((a) => a.user),
      // Others' work stays private between staff, as in Daily Activities
      entries: entries.filter((e) => mayList(e.user.id)),
      hoursByPerson: ids.map((u) => ({ user: people.find((p) => p.id === u), hours: hoursOf(u), chargeable: hoursOf(u, true) })).sort((a, b) => b.hours - a.hours),
      documents,
      can: { edit: is(user, EDITORS), remove: is(user, ADMINS), seeAll, team: is(user, SEE_ALL), billing: is(user, BILLING), money: is(user, MONEY) },
    };
  }

  /** Papers of this project. Each person only sees the kinds they can open, with their usual limits. */
  private async documents(project: any, user: ScopedUser) {
    const access = await getEffectivePermissionsForUser(this.prisma, user as any);
    const can = (page: string) => canAccessPage(access, page, 'view');
    const projectId = project.id;
    const latest = { orderBy: { createdAt: 'desc' as const }, take: LINK_LIMIT };
    const [leads, quotations, orders, invoices, bills] = await Promise.all([
      can('leads')
        ? this.prisma.lead.findMany({
            where: { AND: [this.scoping.getLeadScope(user), { projectId, deletedAt: null }] }, ...latest,
            select: { id: true, leadNumber: true, customerName: true, status: true, estimatedValue: true, createdAt: true },
          })
        : [],
      can('quotations')
        ? this.prisma.quotation.findMany({
            where: { AND: [this.scoping.getQuotationScope(user), { projectId, deletedAt: null }] }, ...latest,
            select: { id: true, quoteNumber: true, customerName: true, status: true, totalAmount: true, createdAt: true },
          })
        : [],
      can('orders')
        ? this.prisma.order.findMany({
            where: { AND: [this.scoping.getOrderScope(user), { projectId, deletedAt: null }] }, ...latest,
            select: { id: true, orderNumber: true, customerName: true, status: true, totalAmount: true, createdAt: true },
          })
        : [],
      can('invoices')
        ? this.prisma.invoice.findMany({
            where: { AND: [this.scoping.getInvoiceScope(user), { projectId }] }, orderBy: { invoiceDate: 'desc' }, take: LINK_LIMIT,
            select: { id: true, invoiceNumber: true, docType: true, customerName: true, paymentStatus: true, isVoided: true, totalAmount: true, invoiceDate: true },
          })
        : [],
      can('bills') ? this.bills(project) : [],
    ]);
    return [
      ...leads.map((d) => ({ kind: 'lead', id: d.id, number: d.leadNumber, name: d.customerName, status: d.status, amount: d.estimatedValue, date: d.createdAt })),
      ...quotations.map((d) => ({ kind: 'quotation', id: d.id, number: d.quoteNumber, name: d.customerName, status: d.status, amount: d.totalAmount, date: d.createdAt })),
      ...orders.map((d) => ({ kind: 'order', id: d.id, number: d.orderNumber, name: d.customerName, status: d.status, amount: d.totalAmount, date: d.createdAt })),
      ...invoices.map((d) => ({
        kind: 'invoice', docType: d.docType, id: d.id, number: d.invoiceNumber, name: d.customerName,
        status: d.isVoided ? 'voided' : d.paymentStatus, amount: d.totalAmount, date: d.invoiceDate,
      })),
      ...bills,
    ];
  }

  /** A bill can hold lines for several projects: the amount is only this project's lines. */
  private async bills(project: { tenantId: string; name: string }) {
    const rows = await this.prisma.$queryRaw<any[]>`
      SELECT b."id", b."invoiceNumber", b."vendorName", b."paymentStatus", b."status", b."items", b."project", b."grandTotal",
        coalesce(b."invoiceDateReal", b."createdAt") AS date
      FROM "PurchaseBill" b
      WHERE b."tenantId" = ${project.tenantId} AND b."deletedAt" IS NULL AND (
        lower(trim(b."project")) = lower(trim(${project.name}::text)) OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b."items") = 'array' THEN b."items" ELSE '[]'::jsonb END) e
          WHERE jsonb_typeof(e) = 'object' AND lower(trim(e->>'project')) = lower(trim(${project.name}::text))))
      ORDER BY date DESC LIMIT ${LINK_LIMIT}`;
    const name = project.name.trim().toLowerCase();
    return rows.map((b) => {
      const lines: any[] = Array.isArray(b.items) ? b.items : [];
      const mine = lines.filter((l) => String(l?.project || '').trim().toLowerCase() === name);
      const part = mine.length > 0 && mine.length < lines.length;
      const amount = part ? mine.reduce((s, l) => s + (Number(l.total ?? l.subtotal) || 0), 0) : Number(b.grandTotal);
      return {
        kind: 'bill', id: b.id, number: b.invoiceNumber, name: b.vendorName,
        status: b.status === 'draft' ? 'draft' : b.paymentStatus, amount: Math.round(amount * 100) / 100, part, date: b.date,
      };
    });
  }

  // ─── Add, change, archive, delete ────────────────────────────────────────

  private async checkLinks(tenantId: string, dto: { customerId?: string | null; managerId?: string | null }) {
    if (dto.customerId && !(await this.prisma.company.findFirst({ where: { id: dto.customerId, tenantId, deletedAt: null }, select: { id: true } }))) {
      throw new BadRequestException('The chosen customer was not found.');
    }
    if (dto.managerId) await this.checkPerson(tenantId, dto.managerId);
  }

  async checkPerson(tenantId: string, id: string) {
    const found = await this.prisma.user.findFirst({ where: { id, tenantId, deletedAt: null }, select: { id: true } });
    if (!found) throw new BadRequestException('The chosen person was not found.');
  }

  private checkDates(start?: string | null, due?: string | null) {
    if (start && due && due < start) throw new BadRequestException('The due date is before the start date.');
  }

  private async checkName(tenantId: string, name: string, exceptId?: string) {
    if (isGeneralProject(name)) throw new BadRequestException(`"${name}" is used for goods that belong to no project. Choose another name.`);
    const taken = await findProjectByName(this.prisma, tenantId, name);
    if (taken && taken.id !== exceptId) {
      throw new BadRequestException(`A project named "${taken.name}" already exists${taken.archivedAt ? ' in the archive' : ''}.`);
    }
  }

  async create(dto: Omit<CreateProjectDto, 'templateId'>, user: ScopedUser) {
    this.need(user, ADDERS, 'Only administrators, project managers and store managers can add projects.');
    const tenantId = requireTenantId(user);
    const name = dto.name.trim();
    await this.checkName(tenantId, name);
    await this.checkLinks(tenantId, dto);
    this.checkDates(dto.startDate, dto.dueDate);
    const project = await this.prisma.project.create({
      data: { ...dto, name, description: dto.description?.trim() || null, tenantId, createdById: user.id },
    });
    await this.log(user, 'PROJECT_CREATED', project.id, { name });
    return project;
  }

  async update(id: string, dto: UpdateProjectDto, user: ScopedUser) {
    this.need(user, EDITORS, 'Only administrators and project managers can change projects.');
    const old = await this.find(id, user);
    const name = dto.name?.trim();
    if (name !== undefined && name !== old.name) await this.checkName(old.tenantId, name, id);
    await this.checkLinks(old.tenantId, dto);
    this.checkDates(dto.startDate === undefined ? old.startDate : dto.startDate, dto.dueDate === undefined ? old.dueDate : dto.dueDate);
    const project = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.project.update({ where: { id }, data: { ...dto, name: name || undefined } });
      if (name && name !== old.name) await this.renameText(tx, old.tenantId, old.name, name);
      return saved;
    }, TX);
    const changed = Object.keys(dto).filter((k) => (dto as any)[k] !== undefined && (old as any)[k] !== (project as any)[k]);
    if (changed.length) {
      const pick = (o: any) => Object.fromEntries(changed.map((k) => [k, o[k]]));
      await this.log(user, 'PROJECT_UPDATED', id, pick(project), pick(old));
    }
    return project;
  }

  async setArchived(id: string, archived: boolean, user: ScopedUser) {
    this.need(user, EDITORS, 'Only administrators and project managers can archive projects.');
    await this.find(id, user);
    const project = await this.prisma.project.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
    await this.log(user, archived ? 'PROJECT_ARCHIVED' : 'PROJECT_RESTORED', id, { name: project.name });
    return project;
  }

  /** Only a project nothing was done in can be deleted. Everything else is archived. */
  async remove(id: string, user: ScopedUser) {
    this.need(user, ADMINS, 'Only administrators can delete projects.');
    const p = await this.find(id, user);
    const byId = { projectId: id };
    const byName = { project: { equals: p.name, mode: 'insensitive' as const } };
    const [hours, uploads, leads, quotations, orders, invoices, bills, held, moves, buying, charges, renewals, requests, contents, campaigns, files] = await Promise.all([
      this.prisma.dailyWorkEntry.count({ where: byId }),
      this.prisma.projectDailyLog.count({ where: byId }),
      this.prisma.lead.count({ where: { ...byId, deletedAt: null } }),
      this.prisma.quotation.count({ where: { ...byId, deletedAt: null } }),
      this.prisma.order.count({ where: { ...byId, deletedAt: null } }),
      this.prisma.invoice.count({ where: byId }),
      this.bills(p).then((b) => b.length),
      this.prisma.projectStockPosition.count({ where: { tenantId: p.tenantId, deletedAt: null, ...byName } }),
      this.prisma.stockMovement.count({ where: { sku: { tenantId: p.tenantId }, ...byName } }),
      this.prisma.buyListItem.count({ where: { tenantId: p.tenantId, ...byName } }),
      this.prisma.projectCharge.count({ where: byId }),
      this.prisma.projectRenewal.count({ where: byId }),
      this.prisma.supportRequest.count({ where: byId }),
      this.prisma.contentItem.count({ where: byId }),
      this.prisma.campaign.count({ where: byId }),
      this.prisma.projectFile.count({ where: byId }),
    ]);
    const uses = [
      [hours + uploads, 'work hours'], [leads, 'leads'], [quotations, 'quotations'], [orders, 'orders'],
      [invoices, 'invoices'], [bills, 'bills'], [held + moves, 'stock'], [buying, 'items on the buying list'],
      [charges, 'amounts to invoice'], [renewals, 'contracts or licences'], [requests, 'support requests'], [contents, 'content'], [campaigns, 'campaigns'], [files, 'files'],
    ].filter(([n]) => n).map(([, word]) => word);
    if (uses.length) {
      throw new BadRequestException(`This project has ${uses.join(', ')}, so it cannot be deleted. Archive it instead: it leaves the lists and nothing is lost.`);
    }
    await this.prisma.project.delete({ where: { id } });
    await this.log(user, 'PROJECT_DELETED', id, null, { name: p.name });
    return { success: true };
  }

  // ─── Joining two projects ────────────────────────────────────────────────

  /** Moves everything from one project into another and removes the empty one. */
  async merge(id: string, intoId: string, user: ScopedUser) {
    this.need(user, ADMINS, 'Only administrators can join projects.');
    if (id === intoId) throw new BadRequestException('Choose another project.');
    const [from, into] = [await this.find(id, user), await this.find(intoId, user)];
    await this.prisma.$transaction(async (tx) => {
      const move = { where: { projectId: id }, data: { projectId: intoId } };
      await tx.dailyWorkEntry.updateMany(move);
      await tx.projectDailyLog.updateMany(move);
      await tx.projectTask.updateMany(move);
      await tx.lead.updateMany(move);
      await tx.quotation.updateMany(move);
      await tx.order.updateMany(move);
      await tx.invoice.updateMany(move);
      await tx.projectCharge.updateMany(move);
      await tx.projectRenewal.updateMany(move);
      await tx.supportRequest.updateMany(move);
      await tx.contentItem.updateMany(move);
      await tx.campaign.updateMany(move);
      await tx.projectFile.updateMany(move);
      // The kept project's own package stays as it is. The other project's approval link stops working.
      const kinds = (await tx.packageItem.findMany({ where: { projectId: intoId }, select: { kind: true } })).map((k) => k.kind);
      if (!kinds.length) await tx.packageItem.updateMany(move);
      const members = await tx.projectAssignment.findMany({ where: { projectId: id } });
      await tx.projectAssignment.createMany({
        data: members.map((m) => ({ projectId: intoId, userId: m.userId, roleInProject: m.roleInProject, assignedById: m.assignedById })),
        skipDuplicates: true,
      });
      const parts = await tx.projectPart.findMany({ where: { projectId: id }, orderBy: { createdAt: 'asc' } });
      if (parts.length) await addPartLines(tx, intoId, parts);
      // The same product in both: their items were added up, so the number to build is too
      const built = await tx.projectProduct.findMany({ where: { projectId: intoId } });
      for (const b of await tx.projectProduct.findMany({ where: { projectId: id } })) {
        const twin = built.find((t) => t.name.toLowerCase() === b.name.toLowerCase());
        if (twin) await tx.projectProduct.update({ where: { id: twin.id }, data: { quantity: { increment: b.quantity } } });
        else await tx.projectProduct.update({ where: { id: b.id }, data: { projectId: intoId } });
      }
      await this.renameText(tx, from.tenantId, from.name, into.name);
      // Details the kept project does not have yet
      const fill: any = {};
      for (const k of ['description', 'type', 'customerId', 'managerId', 'startDate', 'dueDate', 'budget'] as const) if (into[k] == null && from[k] != null) fill[k] = from[k];
      if (fill.startDate && into.dueDate && fill.startDate > into.dueDate) delete fill.startDate;
      if (fill.dueDate && (into.startDate || fill.startDate) && fill.dueDate < (into.startDate || fill.startDate)) delete fill.dueDate;
      if (Object.keys(fill).length) await tx.project.update({ where: { id: intoId }, data: fill });
      await tx.project.delete({ where: { id } });
    }, TX);
    await this.log(user, 'PROJECT_JOINED', intoId, { name: into.name, joined: from.name });
    return { success: true, id: intoId };
  }

  /** Bills, stock and the buying list hold the project's name, so a new name is written there too. */
  private async renameText(tx: any, tenantId: string, from: string, to: string) {
    const was = from.trim();
    await tx.$executeRaw`UPDATE "StockMovement" m SET "project" = ${to} FROM "Sku" s
      WHERE s."id" = m."skuId" AND s."tenantId" = ${tenantId} AND lower(trim(m."project")) = lower(${was}::text)`;
    await tx.$executeRaw`UPDATE "PurchaseBill" SET "project" = ${to} WHERE "tenantId" = ${tenantId} AND lower(trim("project")) = lower(${was}::text)`;
    await tx.$executeRaw`UPDATE "PurchaseBill" b SET "items" = (
        SELECT jsonb_agg(CASE WHEN jsonb_typeof(e) = 'object' AND lower(trim(e->>'project')) = lower(${was}::text)
          THEN jsonb_set(e, '{project}', to_jsonb(${to}::text)) ELSE e END ORDER BY n)
        FROM jsonb_array_elements(b."items") WITH ORDINALITY t(e, n))
      WHERE b."tenantId" = ${tenantId} AND jsonb_typeof(b."items") = 'array' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(b."items") e WHERE jsonb_typeof(e) = 'object' AND lower(trim(e->>'project')) = lower(${was}::text))`;

    const same = (name: string) => ({ tenantId, project: { equals: name, mode: 'insensitive' as const } });
    const exact = (rows: any[], name: string) => rows.filter((r) => r.project.trim().toLowerCase() === name.trim().toLowerCase());
    const renaming = was.toLowerCase() === to.trim().toLowerCase();

    const wanted = exact(await tx.buyListItem.findMany({ where: same(was) }), was);
    const listed = renaming ? [] : exact(await tx.buyListItem.findMany({ where: same(to) }), to);
    for (const w of wanted) {
      const there = listed.find((l) => l.skuId === w.skuId);
      if (there) {
        await tx.buyListItem.update({ where: { id: there.id }, data: { quantity: { increment: w.quantity } } });
        await tx.buyListItem.delete({ where: { id: w.id } });
      } else await tx.buyListItem.update({ where: { id: w.id }, data: { project: to } });
    }

    const mine = exact(await tx.projectStockPosition.findMany({ where: same(was) }), was);
    const theirs = renaming ? [] : exact(await tx.projectStockPosition.findMany({ where: { ...same(to), deletedAt: null } }), to);
    for (const p of mine) {
      const there = p.deletedAt || !p.skuId ? null : theirs.find((t) => t.skuId === p.skuId);
      if (!there) {
        await tx.projectStockPosition.update({ where: { id: p.id }, data: { project: to } });
        continue;
      }
      // The same item in both: one row, and bills that added stock to the old row now point at the kept one
      const sum = Object.fromEntries(['quantity', 'plannedRequirement', 'openingStock', 'inflow', 'outflow', 'presentStock'].map((k) => [k, there[k] + p[k]]));
      const short = Math.max(0, sum.plannedRequirement - sum.presentStock);
      Object.assign(there, sum);
      await tx.projectStockPosition.update({
        where: { id: there.id },
        data: {
          ...sum,
          shortage: short,
          status: short > 0 ? (sum.presentStock > 0 ? 'Shortage' : 'Critical Shortage') : sum.presentStock >= sum.plannedRequirement * 1.5 ? 'Surplus' : 'Sufficient',
        },
      });
      await tx.projectStockPosition.update({ where: { id: p.id }, data: { project: to, presentStock: 0, shortage: 0, plannedRequirement: 0, deletedAt: new Date() } });
      await tx.$executeRaw`UPDATE "PurchaseBill" SET "stockApplied" = replace("stockApplied"::text, ${p.id}, ${there.id})::jsonb, "items" = replace("items"::text, ${p.id}, ${there.id})::jsonb
        WHERE "tenantId" = ${tenantId} AND ("stockApplied"::text LIKE ${`%${p.id}%`} OR "items"::text LIKE ${`%${p.id}%`})`;
    }
  }

  // ─── Papers ──────────────────────────────────────────────────────────────

  private async openDocument(kind: DocKind, user: ScopedUser) {
    const access = await getEffectivePermissionsForUser(this.prisma, user as any);
    const doc = DOCS[kind];
    if (!canAccessPage(access, doc.page, 'create_edit')) throw new ForbiddenException(`You cannot change a ${doc.label}.`);
    const scope = { lead: () => this.scoping.getLeadScope(user), quotation: () => this.scoping.getQuotationScope(user), order: () => this.scoping.getOrderScope(user), invoice: () => this.scoping.getInvoiceScope(user) }[kind]();
    return { doc, table: (this.prisma as any)[kind], live: kind === 'invoice' ? {} : { deletedAt: null }, scope };
  }

  async link(id: string, dto: LinkDocumentDto, user: ScopedUser) {
    const project = await this.find(id, user);
    const { doc, table, scope, live } = await this.openDocument(dto.kind, user);
    const number = dto.number.trim();
    const near: any[] = await table.findMany({
      where: { AND: [scope, { ...live, [doc.number]: { equals: number, mode: 'insensitive' } }] },
      include: { project: { select: { id: true, name: true } } },
    });
    const found = near.find((d) => d[doc.number].toLowerCase() === number.toLowerCase());
    if (!found) throw new BadRequestException(`No ${doc.label} with the number "${number}" was found.`);
    if (found.project && found.project.id !== id) throw new BadRequestException(`This ${doc.label} already belongs to "${found.project.name}". Take it off there first.`);
    await table.update({ where: { id: found.id }, data: { projectId: id } });
    await this.log(user, 'PROJECT_DOCUMENT_ADDED', id, { name: project.name, [dto.kind]: found[doc.number] });
    return { success: true };
  }

  async unlink(id: string, dto: UnlinkDocumentDto, user: ScopedUser) {
    const project = await this.find(id, user);
    const { doc, table, scope } = await this.openDocument(dto.kind, user);
    const found = await table.findFirst({ where: { AND: [scope, { id: dto.id, projectId: id }] } });
    if (!found) throw new NotFoundException(`This ${doc.label} is not in the project.`);
    await table.update({ where: { id: found.id }, data: { projectId: null } });
    await this.log(user, 'PROJECT_DOCUMENT_REMOVED', id, { name: project.name, [dto.kind]: found[doc.number] });
    return { success: true };
  }

  // ─── Hours ───────────────────────────────────────────────────────────────

  /** Whether the customer pays for these hours. The hours themselves are only changed by the person, on the same day. */
  async setChargeable(id: string, entryId: string, chargeable: boolean, user: ScopedUser) {
    const project = await this.find(id, user);
    this.open(project);
    this.need(user, SEE_PROJECTS, 'Only managers and accountants can change this.');
    const { count } = await this.prisma.dailyWorkEntry.updateMany({ where: { id: entryId, projectId: id }, data: { chargeable } });
    if (!count) throw new NotFoundException('These hours are no longer there.');
    return { success: true };
  }

  // ─── Tasks ───────────────────────────────────────────────────────────────

  private async taskData(project: any, dto: UpdateTaskDto, old?: any) {
    if (dto.assigneeId && dto.assigneeId !== old?.assigneeId) await this.checkPerson(project.tenantId, dto.assigneeId);
    const status = dto.status ?? old?.status ?? 'todo';
    return {
      title: dto.title?.trim(),
      notes: dto.notes === undefined ? undefined : dto.notes.trim() || null,
      status,
      assigneeId: dto.assigneeId,
      dueDate: dto.dueDate,
      doneAt: status === 'done' ? old?.doneAt || new Date() : null,
    };
  }

  /** Whoever gets a task must be able to open the project */
  async addMember(projectId: string, userId: string | null | undefined, user: ScopedUser) {
    if (userId) await this.prisma.projectAssignment.createMany({ data: [{ projectId, userId, assignedById: user.id }], skipDuplicates: true });
  }

  open(project: any) {
    if (project.archivedAt) throw new BadRequestException('This project is archived. Restore it first.');
  }

  async addTask(id: string, dto: SaveTaskDto, user: ScopedUser) {
    const project = await this.find(id, user);
    this.open(project);
    const data = await this.taskData(project, dto);
    const task = await this.prisma.projectTask.create({ data: { ...data, title: data.title!, projectId: id, createdById: user.id } });
    await this.addMember(id, task.assigneeId, user);
    return task;
  }

  async updateTask(id: string, taskId: string, dto: UpdateTaskDto, user: ScopedUser) {
    const project = await this.find(id, user);
    this.open(project);
    const old = await this.prisma.projectTask.findFirst({ where: { id: taskId, projectId: id } });
    if (!old) throw new NotFoundException('Task not found.');
    const task = await this.prisma.projectTask.update({ where: { id: taskId }, data: await this.taskData(project, dto, old) });
    if (dto.assigneeId && dto.assigneeId !== old.assigneeId) await this.addMember(id, dto.assigneeId, user);
    return task;
  }

  async removeTask(id: string, taskId: string, user: ScopedUser) {
    const project = await this.find(id, user);
    this.open(project);
    const task = await this.prisma.projectTask.findFirst({ where: { id: taskId, projectId: id } });
    if (!task) throw new NotFoundException('Task not found.');
    if (task.createdById !== user.id && !is(user, SEE_ALL)) throw new ForbiddenException('Only the person who added this task, or a manager, can delete it.');
    await this.prisma.projectTask.delete({ where: { id: taskId } });
    return { success: true };
  }
}
