import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { canAccessPage } from '../common/roles-permissions';
import { requireTenantId } from '../common/tenant.util';
import { ItemsService } from '../inventory/items.service';
import { addByName, codeMaker, itemFinder, lockNewItems, plainName } from '../inventory/new-items.util';
import { roundQty } from '../inventory/stock.service';
import { ProjectPartsService } from './project-parts.service';
import { ProjectsService } from './projects.service';
import { findProjectByName, isGeneralProject, sameName } from './project-link.util';
import { SaveProjectItemsDto } from './project-items.dto';

const TX = { timeout: 30000, maxWait: 10000 };
const MAX_PARTS = 2000;

/**
 * Inventory > Project items: which products a project builds, how many, and the items for one of them.
 * It is kept in the project's parts list (the product is the group), so stock and the buying list agree with it.
 */
@Injectable()
export class ProjectItemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly parts: ProjectPartsService,
    private readonly items: ItemsService,
  ) {}

  private async seesCustomers(user: ScopedUser) {
    const access = await getEffectivePermissionsForUser(this.prisma, user as any);
    return ['leads', 'ledger', 'invoices', 'orders', 'quotations'].some((page) => canAccessPage(access, page, 'view')); // as on the Customers page
  }

  /** Projects to choose from, the newest change first, with what they build */
  async list(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const customers = await this.seesCustomers(user);
    const projects = await this.prisma.project.findMany({
      where: { tenantId, archivedAt: null },
      select: {
        id: true, name: true, updatedAt: true, customer: { select: { id: true, name: true } },
        products: { select: { name: true, quantity: true }, orderBy: { createdAt: 'asc' } },
        _count: { select: { parts: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 2000,
    });
    return {
      projects: projects.map(({ _count, customer, ...p }) => ({ ...p, customer: customers ? customer : null, items: _count.parts })),
      customers: customers
        ? await this.prisma.company.findMany({ where: { tenantId, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 5000 })
        : null,
    };
  }

  private async find(id: string, user: ScopedUser) {
    const project = await this.prisma.project.findFirst({ where: { id, tenantId: requireTenantId(user) }, include: { customer: { select: { id: true, name: true } } } });
    if (!project) throw new NotFoundException('Project not found.');
    return project;
  }

  async get(id: string, user: ScopedUser) {
    const project = await this.find(id, user);
    const [rows, built, customers] = await Promise.all([
      this.parts.rows(project),
      this.prisma.projectProduct.findMany({ where: { projectId: id }, orderBy: { createdAt: 'asc' } }),
      this.seesCustomers(user),
    ]);
    const products = built.map((b) => ({ name: b.name, count: b.quantity, items: [] as any[] }));
    for (const r of rows) {
      let home = products.find((p) => sameName(p.name, r.group));
      // Items added elsewhere, without a number to build: their quantity is the total
      if (!home) products.push((home = { name: r.group, count: 1, items: [] }));
      home.items.push({
        skuId: r.skuId, skuCode: r.skuCode, name: r.name, unit: r.unit, isService: r.isService, deleted: r.deleted, note: r.note,
        forOne: roundQty(r.needed / home.count), needed: r.needed,
        // What this project has already counts too, not only what is free
        have: r.isService ? null : roundQty((r.held || 0) + (r.used || 0)), free: r.free, toBuy: r.deleted ? 0 : r.missing, buying: r.buying,
      });
    }
    return { id: project.id, name: project.name, archived: Boolean(project.archivedAt), customer: customers ? project.customer : null, products };
  }

  /** The items given are the whole list of this product: what is not in it any more is taken off. */
  async save(dto: SaveProjectItemsDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const product = dto.product.trim();
    if (!product) throw new BadRequestException('Enter the product you want to build.');
    if (dto.customerId) {
      const there = (await this.seesCustomers(user)) && (await this.prisma.company.findFirst({ where: { id: dto.customerId, tenantId, deletedAt: null }, select: { id: true } }));
      if (!there) throw new BadRequestException('The chosen customer was not found.');
    }
    const result = await this.prisma.$transaction(async (tx: any) => {
      // Also keeps two people from making the same project or product twice
      await lockNewItems(tx, tenantId);
      let project: any;
      if (dto.projectId) project = await tx.project.findFirst({ where: { id: dto.projectId, tenantId } });
      else {
        const name = (dto.projectName || '').trim();
        if (!name) throw new BadRequestException('Choose a project or type a new name.');
        if (isGeneralProject(name)) throw new BadRequestException('Give the project its own name.');
        project = (await findProjectByName(tx, tenantId, name)) || (await tx.project.create({ data: { tenantId, name, status: 'active', createdById: user.id, customerId: dto.customerId || null } }));
      }
      if (!project) throw new NotFoundException('Project not found.');
      if (project.archivedAt) throw new BadRequestException('This project is archived.');

      const lineOf = await itemFinder(tx, tenantId, dto.items);
      const fresh = new Map<string, string>(); // plain name -> name as typed
      for (const l of dto.items) if (!lineOf(l)) fresh.set(plainName(l.name!), fresh.get(plainName(l.name!)) || l.name!.trim());
      if (fresh.size && !dto.addNew) {
        throw new BadRequestException({ code: 'NEW_ITEMS', message: `Not in the inventory: ${[...fresh.values()].slice(0, 10).join(', ')}${fresh.size > 10 ? ` and ${fresh.size - 10} more` : ''}.` });
      }
      const added: any[] = [];
      const made = new Map<string, string>();
      const makeCode = await codeMaker(tx, tenantId);
      for (const [key, name] of fresh) {
        const sku = await addByName(tx, tenantId, makeCode, name);
        made.set(key, sku.id);
        added.push(sku);
      }

      const sums = new Map<string, { quantity: number; note: string }>();
      for (const l of dto.items) {
        const skuId = lineOf(l) || made.get(plainName(l.name!))!;
        const there = sums.get(skuId);
        sums.set(skuId, { quantity: (there?.quantity || 0) + l.quantity, note: [there?.note, l.note?.trim()].filter(Boolean).join(', ').slice(0, 200) });
      }

      const built: any[] = await tx.projectProduct.findMany({ where: { projectId: project.id } });
      const parts: any[] = await tx.projectPart.findMany({ where: { projectId: project.id }, select: { id: true, groupName: true } });
      const old = dto.oldProduct;
      const taken = [...built.map((b) => b.name), ...parts.map((p) => p.groupName)].some((n) => sameName(n, product));
      if (taken && (old === undefined || !sameName(old, product))) {
        throw new BadRequestException(`"${project.name}" already has "${product}". Open it to change it, or use another name.`);
      }
      const mine = parts.filter((p) => sameName(p.groupName, old ?? product));
      if (parts.length - mine.length + sums.size > MAX_PARTS) throw new BadRequestException(`A project can have ${MAX_PARTS} items at most.`);
      await tx.projectPart.deleteMany({ where: { id: { in: mine.map((p) => p.id) } } });
      const now = Date.now();
      await tx.projectPart.createMany({
        data: [...sums].map(([skuId, l], n) => ({ projectId: project.id, skuId, groupName: product, quantity: Math.max(0.0001, roundQty(l.quantity * dto.count)), note: l.note || null, createdAt: new Date(now + n) })),
      });
      const row = built.find((b) => sameName(b.name, old ?? product));
      if (row) await tx.projectProduct.update({ where: { id: row.id }, data: { name: product, quantity: dto.count } });
      else await tx.projectProduct.create({ data: { projectId: project.id, name: product, quantity: dto.count } });
      await tx.project.update({ where: { id: project.id }, data: { updatedAt: new Date(), ...(dto.customerId ? { customerId: dto.customerId } : {}) } });
      return { id: project.id, name: project.name, added };
    }, TX);
    await this.projects.log(user, 'PROJECT_ITEMS_SAVED', result.id, { name: result.name, product, count: dto.count, items: dto.items.length, newItems: result.added.map((a) => a.name) });
    return { id: result.id, added: result.added.length };
  }

  async remove(id: string, name: string, user: ScopedUser) {
    const project = await this.find(id, user);
    const is = { equals: name, mode: 'insensitive' as const };
    await this.prisma.$transaction(async (tx: any) => {
      const parts = (await tx.projectPart.findMany({ where: { projectId: id, groupName: is }, select: { id: true, groupName: true } })).filter((p: any) => sameName(p.groupName, name));
      const built = (await tx.projectProduct.findMany({ where: { projectId: id, name: is } })).filter((p: any) => sameName(p.name, name));
      if (!parts.length && !built.length) throw new NotFoundException('This product is no longer on the list.');
      await tx.projectPart.deleteMany({ where: { id: { in: parts.map((p: any) => p.id) } } });
      await tx.projectProduct.deleteMany({ where: { id: { in: built.map((p: any) => p.id) } } });
    }, TX);
    await this.projects.log(user, 'PROJECT_PRODUCT_REMOVED', id, { name: project.name, product: name });
    return { success: true };
  }

  async buy(id: string, user: ScopedUser) {
    const project = await this.find(id, user);
    if (project.archivedAt) throw new BadRequestException('This project is archived.');
    const missing = new Map<string, number>();
    for (const r of await this.parts.rows(project)) if (!r.deleted && r.missing) missing.set(r.skuId, roundQty((missing.get(r.skuId) || 0) + r.missing));
    if (!missing.size) throw new BadRequestException('Nothing is missing.');
    // The number to buy is worked out here, so a changed list also changes the buying list
    await this.items.addToBuyList({ lines: [...missing].map(([skuId, quantity]) => ({ skuId, project: project.name, quantity })) }, user);
    return { count: missing.size };
  }
}
