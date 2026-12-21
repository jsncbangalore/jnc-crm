import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { AuditService } from '../audit/audit.service';
import { isTenantAdminRole } from '../common/roles-permissions';
import { requireTenantId } from '../common/tenant.util';
import { StockService, roundQty } from './stock.service';
import { AddToBuyListDto, BulkItemsDto, StockActionDto, UpdateWarehouseDto } from './dto/item.dto';
import { isGeneralProject, projectNameFor } from '../projects/project-link.util';
import { USED, pair, usedByProject } from './stock-figures.util';

const TX = { timeout: 30000, maxWait: 10000 };
const DAY = 86400000;
const IDLE_DAYS = 90;
const PAGE = 25;
const COST_ROLES = new Set([
  'platform_super_admin', 'platform_admin', 'administrator', 'tenant_admin', 'admin', 'store_inventory_manager', 'accountant', 'finance_specialist',
]);
export const seesCost = (user: ScopedUser) => COST_ROLES.has(user.role);
const money = (n: number) => Math.round(n * 100) / 100;
const who = (user: any) => user.name || user.employeeCode || null;

type Status = 'service' | 'out' | 'low' | 'ok';
type Query = Record<string, string | undefined>;

/** Products and open projects that need these items */
export async function listsUsing(db: any, skuIds: string[]): Promise<{ skuId: string; name: string }[]> {
  const [products, projects] = await Promise.all([
    db.skuPart.findMany({ where: { skuId: { in: skuIds }, product: { deletedAt: null } }, select: { skuId: true, product: { select: { name: true } } } }),
    db.projectPart.findMany({
      where: { skuId: { in: skuIds }, project: { archivedAt: null, status: { notIn: ['completed', 'cancelled'] } } },
      select: { skuId: true, project: { select: { name: true } } },
    }),
  ]);
  return [...products.map((p: any) => ({ skuId: p.skuId, name: p.product.name })), ...projects.map((p: any) => ({ skuId: p.skuId, name: p.project.name }))];
}

/** Everything the Inventory page shows and does: one row per item, one stock figure. */
@Injectable()
export class ItemsService {
  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
    private stock: StockService,
  ) {}

  // ─── List ────────────────────────────────────────────────────────────────

  private async rows(tenantId: string, user: ScopedUser, warehouseId?: string, skuId?: string) {
    const cost = seesCost(user);
    const one = skuId ? { skuId } : {};
    const [skus, lastMoves, transfers, checks, needs] = await Promise.all([
      this.prisma.sku.findMany({
        where: { tenantId, deletedAt: null, ...(skuId ? { id: skuId } : {}) },
        include: {
          preferredSupplier: { select: { id: true, name: true } },
          stockItems: { include: { warehouse: { select: { id: true, name: true } } } },
          projectStock: { where: { deletedAt: null }, select: { project: true, presentStock: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.stockMovement.groupBy({
        by: ['skuId'],
        where: { sku: { tenantId }, ...one, OR: [{ referenceType: null }, { referenceType: { not: 'join' } }] },
        _max: { createdAt: true },
      }),
      this.prisma.stockTransfer.groupBy({ by: ['skuId'], where: { tenantId, status: 'in_transit', ...one }, _sum: { quantity: true } }),
      this.prisma.stockCheck.findMany({ where: { tenantId, resolvedAt: null, ...one }, select: { skuId: true } }),
      this.prisma.projectPart.findMany({ where: { project: { tenantId, archivedAt: null }, ...one }, select: { skuId: true, quantity: true, project: { select: { id: true, name: true } } } }),
    ]);
    // The panel of one item names every project that used it; the long list only needs the projects with a parts list
    const projectsUsing = skuId
      ? await this.prisma.project.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true } })
      : [...new Map(needs.map((n) => [n.project.id, n.project])).values()];
    const { used } = await usedByProject(this.prisma, tenantId, projectsUsing, skuId);
    const needed = new Map<string, Map<string, number>>(); // item, project, quantity
    for (const n of needs) {
      const mine = needed.get(n.skuId) || new Map<string, number>();
      needed.set(n.skuId, mine.set(n.project.name, roundQty((mine.get(n.project.name) || 0) + n.quantity)));
    }
    const usedIn = (id: string) => (skuId ? projectsUsing.map((p) => p.name).filter((name) => !isGeneralProject(name) && used.get(pair(id, name))) : []);
    const moved = new Map(lastMoves.map((m) => [m.skuId, m._max.createdAt]));
    const coming = new Map(transfers.map((t) => [t.skuId, t._sum.quantity || 0]));
    const checking = new Set(checks.map((c) => c.skuId));
    const idleBefore = Date.now() - IDLE_DAYS * DAY;

    return skus.map((s) => {
      const byWarehouse = new Map<string, { id: string; name: string; onHand: number; reserved: number }>();
      for (const i of s.stockItems) {
        const w = byWarehouse.get(i.warehouseId) || { id: i.warehouseId, name: i.warehouse.name, onHand: 0, reserved: 0 };
        w.onHand = roundQty(w.onHand + i.quantityOnHand);
        w.reserved = roundQty(w.reserved + i.quantityReserved);
        byWarehouse.set(i.warehouseId, w);
      }
      const places = [...byWarehouse.values()].filter((w) => !warehouseId || w.id === warehouseId);
      const onHand = s.isService ? 0 : roundQty(places.reduce((a, w) => a + w.onHand, 0));
      const reserved = s.isService ? 0 : roundQty(places.reduce((a, w) => a + w.reserved, 0));
      const available = roundQty(onHand - reserved);
      const status: Status = s.isService ? 'service' : onHand <= 0 ? 'out' : available <= s.reorderPoint ? 'low' : 'ok';
      const held = new Map<string, number>();
      for (const p of s.projectStock) if (!isGeneralProject(p.project)) held.set(p.project, roundQty((held.get(p.project) || 0) + p.presentStock));
      const planned = needed.get(s.id) || new Map<string, number>();
      const projects = s.isService
        ? []
        : [...new Set([...planned.keys(), ...held.keys(), ...usedIn(s.id)])].map((project) => {
            const row = { project, held: held.get(project) || 0, needed: planned.get(project) || 0, used: used.get(pair(s.id, project)) || 0 };
            return { ...row, short: Math.max(0, roundQty(row.needed - row.held - row.used)) };
          });
      const unitCost = s.avgCost ?? s.costPrice ?? 0;
      const lastMovedAt = moved.get(s.id) || null;
      return {
        id: s.id,
        skuCode: s.skuCode,
        name: s.name,
        description: s.description,
        category: s.category,
        unit: s.unit || 'Nos',
        hsnCode: s.hsnCode,
        isService: s.isService,
        taxRate: s.taxRate,
        unitPrice: s.unitPrice,
        datasheetUrl: s.datasheetUrl,
        location: s.location,
        costPrice: cost ? s.costPrice : null,
        avgCost: cost ? money(unitCost) : null,
        value: cost && !s.isService ? money(Math.max(0, onHand) * unitCost) : null,
        reorderPoint: s.reorderPoint,
        reorderQty: s.reorderQty,
        supplier: s.preferredSupplier,
        onHand,
        reserved,
        available,
        inTransit: coming.get(s.id) || 0,
        status,
        toBuy: status === 'low' || status === 'out' ? Math.max(s.reorderQty, roundQty(s.reorderPoint - available), 1) : 0,
        idle: !s.isService && onHand > 0 && (lastMovedAt || s.createdAt).getTime() < idleBefore,
        lastMovedAt,
        warehouses: places,
        projects,
        toCheck: checking.has(s.id),
      };
    });
  }

  async list(user: ScopedUser, q: Query = {}) {
    const tenantId = requireTenantId(user);
    const [tenant, made] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { inventoryMode: true } }),
      q.kind === 'materials' ? this.prisma.sku.findMany({ where: { tenantId, deletedAt: null, parts: { some: {} } }, select: { id: true } }) : [],
    ]);
    const products = new Set(made.map((m) => m.id));
    const [all, warehouses] = await Promise.all([
      this.rows(tenantId, user, q.warehouse).then((rows) => (products.size ? rows.filter((x) => !products.has(x.id)) : rows)),
      this.prisma.warehouse.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, name: true, code: true, city: true, address: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    type Row = (typeof all)[number];
    const goods = all.filter((r) => !r.isService);
    const idle = goods.filter((r) => r.idle);
    const sum = (rows: Row[]) => (seesCost(user) ? money(rows.reduce((s, r) => s + (r.value || 0), 0)) : null);

    const inStatus = (r: Row) => {
      switch (q.status) {
        case undefined:
        case '':
          return true;
        case 'needs':
          return r.status === 'low' || r.status === 'out';
        case 'idle':
          return r.idle;
        case 'check':
          return r.toCheck;
        default:
          return r.status === q.status;
      }
    };
    const words = String(q.search || '').toLowerCase().split(/\s+/).filter(Boolean);
    const found = all.filter((r) => {
      if (!inStatus(r)) return false;
      if (q.warehouse && !r.warehouses.length) return false;
      if (q.category && r.category !== q.category) return false;
      if (q.supplier && r.supplier?.id !== q.supplier) return false;
      if (q.project && !r.projects.some((p) => p.project === q.project)) return false;
      const text = [r.name, r.skuCode, r.category, r.hsnCode, r.location, r.supplier?.name, ...r.projects.map((p) => p.project)].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });

    const rank: Record<Status, number> = { out: 0, low: 1, ok: 2, service: 3 };
    const sorters: Record<string, (r: Row) => string | number> = {
      name: (r) => r.name.toLowerCase(),
      category: (r) => r.category.toLowerCase(),
      onHand: (r) => r.onHand,
      reserved: (r) => r.reserved,
      available: (r) => r.available,
      value: (r) => r.value || 0,
      status: (r) => rank[r.status],
    };
    const value = sorters[q.sort || ''] || sorters.name;
    const dir = q.dir === 'desc' ? -1 : 1;
    found.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return x < y ? -dir : x > y ? dir : a.name.localeCompare(b.name);
    });

    const everything = q.all === '1'; // Excel export
    const pages = everything ? 1 : Math.max(1, Math.ceil(found.length / PAGE));
    const page = Math.min(Math.max(1, Math.floor(Number(q.page)) || 1), pages);
    const items = everything ? found : found.slice((page - 1) * PAGE, page * PAGE);
    const photos = everything ? [] : await this.prisma.skuPhoto.findMany({ where: { skuId: { in: items.map((i) => i.id) } } });
    const photo = new Map(photos.map((p) => [p.skuId, p.data]));
    const unique = (list: string[]) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const suppliers = new Map(all.flatMap((r) => (r.supplier ? [[r.supplier.id, r.supplier] as const] : [])));

    return {
      items: items.map((i) => ({ ...i, photo: photo.get(i.id) || null })),
      total: found.length,
      page,
      pages,
      canSeeCost: seesCost(user),
      /** full | stock | make: how much of the page this company wants to see */
      mode: tenant?.inventoryMode || 'full',
      cards: {
        items: goods.length,
        services: all.length - goods.length,
        value: sum(goods),
        low: goods.filter((r) => r.status === 'low').length,
        out: goods.filter((r) => r.status === 'out').length,
        idle: idle.length,
        idleValue: sum(idle),
        toCheck: all.filter((r) => r.toCheck).length,
      },
      filters: {
        categories: unique(all.map((r) => r.category)),
        projects: unique(all.flatMap((r) => r.projects.map((p) => p.project))),
        suppliers: [...suppliers.values()].sort((a, b) => a.name.localeCompare(b.name)),
        warehouses,
      },
    };
  }

  // ─── One item ────────────────────────────────────────────────────────────

  async get(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const [row] = await this.rows(tenantId, user, undefined, id);
    if (!row) throw new NotFoundException('Item not found.');
    const cost = seesCost(user);
    const [photo, movements, orders, bills, sales, check, parts, partOf] = await Promise.all([
      this.prisma.skuPhoto.findUnique({ where: { skuId: id } }),
      this.movements(user, { skuId: id }),
      this.prisma.order.findMany({
        where: { tenantId, deletedAt: null, lines: { some: { skuId: id } }, stockApplied: { path: ['state'], equals: 'reserved' } },
        select: { id: true, orderNumber: true, customerName: true, stockApplied: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      cost
        ? this.prisma.purchaseBill.findMany({
            where: { tenantId, deletedAt: null, status: 'posted', items: { array_contains: [{ skuId: id }] } },
            select: { id: true, invoiceNumber: true, vendorName: true, invoiceDate: true, createdAt: true, items: true },
            orderBy: { createdAt: 'desc' },
            take: 10,
          })
        : Promise.resolve([]),
      this.prisma.invoiceLine.findMany({
        where: { skuId: id, invoice: { tenantId, isVoided: false, docType: { in: ['tax_invoice', 'sez_invoice', 'bill_of_supply'] } } },
        select: { quantity: true, unitPrice: true, invoice: { select: { id: true, invoiceNumber: true, customerName: true, invoiceDate: true } } },
        orderBy: { invoice: { invoiceDate: 'desc' } },
        take: 10,
      }),
      this.prisma.stockCheck.findFirst({ where: { tenantId, skuId: id, resolvedAt: null } }),
      this.prisma.skuPart.count({ where: { productId: id } }),
      this.prisma.skuPart.findMany({ where: { skuId: id, product: { deletedAt: null } }, select: { quantity: true, product: { select: { id: true, name: true } } }, orderBy: { product: { name: 'asc' } } }),
    ]);
    return {
      ...row,
      photo: photo?.data || null,
      canSeeCost: cost,
      check,
      /** More than 0: a product with its own parts list */
      parts,
      partOf: partOf.map((p) => ({ ...p.product, quantity: p.quantity })),
      movements: movements.items,
      reservedFor: orders.flatMap((o) => {
        const effects: any[] = (o.stockApplied as any)?.effects || [];
        const quantity = roundQty(effects.filter((e) => e.skuId === id).reduce((a, e) => a + e.qty, 0));
        return quantity > 0 ? [{ id: o.id, orderNumber: o.orderNumber, customerName: o.customerName, quantity }] : [];
      }),
      purchases: bills.flatMap((b) =>
        (b.items as any[])
          .filter((i) => i.skuId === id)
          .map((i) => ({
            billId: b.id,
            billNumber: b.invoiceNumber,
            supplier: b.vendorName,
            date: b.invoiceDate || b.createdAt,
            quantity: i.quantity,
            unitPrice: i.quantity ? money(i.subtotal / i.quantity) : i.unitPrice,
          })),
      ),
      sales: sales.map((l) => ({
        invoiceId: l.invoice.id,
        invoiceNumber: l.invoice.invoiceNumber,
        customer: l.invoice.customerName,
        date: l.invoice.invoiceDate,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
      })),
    };
  }

  async movements(user: ScopedUser, q: Query = {}) {
    const tenantId = requireTenantId(user);
    const limit = q.skuId ? 30 : 50;
    const like = { contains: q.search, mode: 'insensitive' as const };
    const and: any[] = [
      // Older versions wrote a line when an order only reserved stock: nothing moved
      { OR: [{ reasonCode: null }, { reasonCode: { not: 'stock_reservation' } }] },
    ];
    if (q.kind === 'in') and.push({ OR: [{ change: { gt: 0 } }, { change: null, type: 'inward' }] });
    if (q.kind === 'out') and.push({ OR: [{ change: { lt: 0 } }, { change: null, type: 'outward' }] });
    if (q.kind === 'transfer') and.push({ type: { startsWith: 'transfer' } });
    if (q.kind === 'adjustment') and.push({ type: 'adjustment' });
    if (q.warehouse) and.push({ OR: [{ sourceWarehouseId: q.warehouse }, { destWarehouseId: q.warehouse }] });
    // Days are Indian calendar days
    const day = (s: string | undefined, add: number) =>
      s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(new Date(`${s}T00:00:00+05:30`).getTime() + add) : undefined;
    const where: any = {
      sku: { tenantId, ...(q.search ? { OR: [{ name: like }, { skuCode: like }] } : {}) },
      ...(q.skuId ? { skuId: q.skuId } : {}),
      ...(q.from || q.to ? { createdAt: { gte: day(q.from, 0), lt: day(q.to, DAY) } } : {}),
      AND: and,
    };

    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    const [found, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          sku: { select: { id: true, name: true, skuCode: true, unit: true } },
          supplier: { select: { name: true } },
          sourceWarehouse: { select: { name: true } },
          destWarehouse: { select: { name: true } },
          performedBy: { select: { name: true } },
        },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);

    // Names of the documents behind the movements
    const ids = (...types: string[]) => found.filter((m) => m.referenceId && types.includes(m.referenceType || '')).map((m) => m.referenceId!);
    const [orders, invoices, bills] = await Promise.all([
      this.prisma.order.findMany({ where: { tenantId, id: { in: ids('order') } }, select: { id: true, orderNumber: true } }),
      this.prisma.invoice.findMany({ where: { tenantId, id: { in: ids('invoice') } }, select: { id: true, invoiceNumber: true } }),
      this.prisma.purchaseBill.findMany({
        where: { tenantId, invoiceNumber: { in: ids('purchase', 'purchase_reversal') } },
        select: { invoiceNumber: true },
      }),
    ]);
    const document = (m: (typeof found)[number]) => {
      if (m.referenceType === 'order') return { label: orders.find((o) => o.id === m.referenceId)?.orderNumber || 'Order', page: 'orders' };
      if (m.referenceType === 'invoice') return { label: invoices.find((i) => i.id === m.referenceId)?.invoiceNumber || 'Invoice', page: 'invoices' };
      if (bills.some((b) => b.invoiceNumber === m.referenceId)) return { label: m.referenceId!, page: 'bills' };
      return null;
    };

    return {
      items: found.map((m) => {
        const change = m.change ?? (m.type === 'outward' || m.type === 'transfer_out' ? -m.quantity : m.quantity);
        return {
          id: m.id,
          at: m.createdAt,
          sku: m.sku,
          type: m.type,
          change,
          balance: m.balanceAfter,
          warehouse: (change > 0 ? m.destWarehouse : m.sourceWarehouse)?.name || null,
          project: m.project,
          reason: m.reasonCode,
          note: m.note,
          supplier: m.supplier?.name || null,
          by: m.performedBy?.name || null,
          document: document(m),
        };
      }),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  // ─── Change stock ────────────────────────────────────────────────────────

  async act(dto: StockActionDto, user: ScopedUser) {
    await this.prisma.$transaction((tx: any) => this.apply(tx, dto, user), TX);
    return this.get(dto.skuId, user);
  }

  /** One stock action inside the caller's transaction */
  async apply(tx: any, dto: StockActionDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const qty = roundQty(dto.quantity);
    let project = dto.project?.trim() || '';
    const reason = dto.reason?.trim() || '';
    if (dto.action !== 'count' && !(qty > 0)) throw new BadRequestException('Enter a quantity more than zero.');
    if (['issue', 'mark', 'unmark'].includes(dto.action) && isGeneralProject(project)) throw new BadRequestException('Choose the project.');
    if (dto.action === 'out' && !reason) throw new BadRequestException('Give a reason for taking the stock out.');

    const sku = await tx.sku.findFirst({ where: { id: dto.skuId, tenantId, deletedAt: null } });
    if (!sku) throw new NotFoundException('Item not found.');
    if (sku.isService) throw new BadRequestException('This is a service, so it has no stock.');
    if (dto.action !== 'count') project = await projectNameFor(tx, tenantId, project, user.id);
    if (dto.action === 'mark' || dto.action === 'unmark') return this.markForProject(tx, tenantId, sku, project, qty, dto.action, user);

    const base = {
      tenantId,
      skuId: sku.id,
      warehouseId: dto.warehouseId || null,
      note: dto.note,
      user,
      allowNegative: Boolean(dto.allowNegativeStock) && isTenantAdminRole(user.role),
    };
    if (dto.action === 'in') {
      await this.stock.move(tx, { ...base, change: qty, project, reason: reason || 'Stock added', unitCost: dto.unitCost });
    } else if (dto.action === 'out') {
      await this.stock.move(tx, { ...base, change: -qty, project, reason });
    } else if (dto.action === 'issue') {
      await this.stock.move(tx, { ...base, change: -qty, project, reason: USED });
    } else {
      await tx.sku.update({ where: { id: sku.id }, data: { updatedAt: new Date() } }); // lock before reading the quantity
      const rows: any[] = await tx.stockItem.findMany({ where: { skuId: sku.id, ...(dto.warehouseId ? { warehouseId: dto.warehouseId } : {}) } });
      const now = roundQty(rows.reduce((s, r) => s + r.quantityOnHand, 0));
      await this.stock.move(tx, { ...base, change: qty - now, type: 'adjustment', reason: reason || 'Count corrected' });
    }
  }

  private async markForProject(tx: any, tenantId: string, sku: any, project: string, qty: number, action: 'mark' | 'unmark', user: ScopedUser) {
    const unit = sku.unit || 'Nos';
    await tx.sku.update({ where: { id: sku.id }, data: { updatedAt: new Date() } }); // lock
    const marks: any[] = await tx.projectStockPosition.findMany({ where: { tenantId, skuId: sku.id, deletedAt: null } });
    const held = (list: any[]) => roundQty(list.reduce((s, p) => s + p.presentStock, 0));
    if (action === 'mark') {
      const free = roundQty((await this.stock.total(tx, sku.id)) - held(marks.filter((p) => !isGeneralProject(p.project))));
      if (qty > free) throw new BadRequestException(`Only ${Math.max(0, free)} ${unit} are not yet marked for a project.`);
    } else {
      const here = held(marks.filter((p) => p.project.toLowerCase() === project.toLowerCase()));
      if (qty > here) throw new BadRequestException(`Only ${here} ${unit} are marked for ${project}.`);
    }
    await this.stock.mark(tx, tenantId, sku, project, action === 'mark' ? qty : -qty);
    // Rows for "general" stock give way to a real project
    await this.stock.trimMarks(tx, tenantId, sku.id, await this.stock.total(tx, sku.id));
    await this.auditService.log(
      {
        tenantId,
        actorId: user.id,
        actorName: who(user),
        action: action === 'mark' ? 'STOCK_MARKED' : 'STOCK_UNMARKED',
        entityName: 'Sku',
        entityId: sku.id,
        afterState: { project, quantity: qty },
      } as any,
      tx,
    );
  }

  // ─── The two old numbers ─────────────────────────────────────────────────

  async checks(user: ScopedUser) {
    const rows = await this.prisma.stockCheck.findMany({
      where: { tenantId: requireTenantId(user), resolvedAt: null, sku: { deletedAt: null } },
      include: { sku: { select: { id: true, name: true, skuCode: true, unit: true, stockItems: { select: { quantityOnHand: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(({ sku, ...c }) => ({
      id: c.id,
      projectQty: c.projectQty,
      warehouseQty: c.warehouseQty,
      now: roundQty(sku.stockItems.reduce((s, i) => s + i.quantityOnHand, 0)),
      sku: { id: sku.id, name: sku.name, skuCode: sku.skuCode, unit: sku.unit || 'Nos' },
    }));
  }

  async resolveCheck(id: string, quantity: number, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    await this.prisma.$transaction(async (tx: any) => {
      const won = await tx.stockCheck.updateMany({
        where: { id, tenantId, resolvedAt: null },
        data: { resolvedAt: new Date(), resolvedById: user.id, resolvedQty: quantity },
      });
      if (!won.count) throw new NotFoundException('This item was already checked.');
      const check = await tx.stockCheck.findFirst({ where: { id, tenantId } });
      await tx.sku.update({ where: { id: check.skuId }, data: { updatedAt: new Date() } }); // lock
      await this.stock.move(tx, {
        tenantId,
        skuId: check.skuId,
        change: quantity - (await this.stock.total(tx, check.skuId)),
        type: 'adjustment',
        reason: 'Correct number chosen',
        note: `Page showed ${check.projectQty}, warehouse said ${check.warehouseQty}`,
        user,
      });
    }, TX);
    return { success: true };
  }

  // ─── Photo, bulk edit, delete, warehouses ────────────────────────────────

  private async own(id: string, tenantId: string) {
    const sku = await this.prisma.sku.findFirst({ where: { id, tenantId, deletedAt: null } });
    if (!sku) throw new NotFoundException('Item not found.');
    return sku;
  }

  async setPhoto(id: string, data: string, user: ScopedUser) {
    await this.own(id, requireTenantId(user));
    if (data) await this.prisma.skuPhoto.upsert({ where: { skuId: id }, create: { skuId: id, data }, update: { data } });
    else await this.prisma.skuPhoto.deleteMany({ where: { skuId: id } });
    return { success: true };
  }

  async bulk(dto: BulkItemsDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const data: any = {};
    if (dto.category?.trim()) data.category = dto.category.trim();
    if (dto.preferredSupplierId) {
      const s = await this.prisma.supplier.findFirst({ where: { id: dto.preferredSupplierId, tenantId, deletedAt: null } });
      if (!s) throw new BadRequestException('The supplier was not found.');
      data.preferredSupplierId = s.id;
    }
    for (const k of ['taxRate', 'reorderPoint', 'reorderQty'] as const) if (dto[k] !== undefined) data[k] = dto[k];
    if (!Object.keys(data).length) throw new BadRequestException('Fill in at least one field to change.');
    const res = await this.prisma.sku.updateMany({ where: { id: { in: dto.ids }, tenantId, deletedAt: null }, data });
    await this.auditService.log({
      tenantId,
      actorId: user.id,
      actorName: who(user),
      action: 'BULK_EDIT_ITEMS',
      entityName: 'Sku',
      entityId: tenantId,
      afterState: { ...data, count: res.count },
    } as any);
    return { count: res.count };
  }

  /** Hides the item everywhere. Its past orders, bills and movements stay. */
  async remove(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const sku = await this.own(id, tenantId);
    await this.prisma.$transaction(async (tx: any) => {
      const rows: any[] = await tx.stockItem.findMany({ where: { skuId: id } });
      if (rows.some((r) => r.quantityReserved > 0)) {
        throw new BadRequestException('This item is reserved for an open order, so it cannot be deleted.');
      }
      const [inUse] = await listsUsing(tx, [id]);
      if (inUse) throw new BadRequestException(`This item is on the parts list of "${inUse.name}". Take it off that list first.`);
      await tx.skuPart.deleteMany({ where: { productId: id } });
      const now = new Date();
      await tx.sku.update({ where: { id }, data: { deletedAt: now } });
      await tx.projectStockPosition.updateMany({ where: { skuId: id, tenantId, deletedAt: null }, data: { deletedAt: now } });
      await tx.buyListItem.deleteMany({ where: { skuId: id } });
      await tx.stockCheck.updateMany({ where: { skuId: id, resolvedAt: null }, data: { resolvedAt: now, resolvedById: user.id } });
      await this.auditService.log(
        {
          tenantId,
          actorId: user.id,
          actorName: who(user),
          action: 'DELETE',
          entityName: 'Sku',
          entityId: id,
          beforeState: { skuCode: sku.skuCode, name: sku.name, stock: rows.reduce((s, r) => s + r.quantityOnHand, 0) },
        } as any,
        tx,
      );
    }, TX);
    return { success: true };
  }

  async updateWarehouse(id: string, dto: UpdateWarehouseDto, user: ScopedUser) {
    if (dto.name !== undefined && !dto.name.trim()) throw new BadRequestException('Give the warehouse a name.');
    const res = await this.prisma.warehouse.updateMany({ where: { id, tenantId: requireTenantId(user), deletedAt: null }, data: { ...dto } });
    if (!res.count) throw new NotFoundException('The warehouse was not found.');
    return { success: true };
  }

  // ─── Shared buying list ──────────────────────────────────────────────────

  async buyList(user: ScopedUser) {
    const rows = await this.prisma.buyListItem.findMany({
      where: { tenantId: requireTenantId(user), sku: { deletedAt: null } },
      include: { sku: { include: { preferredSupplier: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true, city: true, state: true } }, stockItems: { select: { quantityOnHand: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    const cost = seesCost(user);
    return rows.map((r) => ({
      id: r.id,
      skuId: r.skuId,
      skuCode: r.sku.skuCode,
      name: r.sku.name,
      category: r.sku.category,
      packageType: r.sku.packageType,
      hsnCode: r.sku.hsnCode,
      unit: r.sku.unit || 'Nos',
      project: r.project,
      quantity: r.quantity,
      onHand: roundQty(r.sku.stockItems.reduce((s, i) => s + i.quantityOnHand, 0)),
      costPrice: cost ? r.sku.costPrice : null,
      taxRate: r.sku.taxRate,
      supplier: r.sku.preferredSupplier,
      addedBy: r.addedByName,
      addedAt: r.createdAt,
    }));
  }

  async addToBuyList(dto: AddToBuyListDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const skus = await this.prisma.sku.findMany({
      where: { tenantId, deletedAt: null, isService: false, id: { in: dto.lines.map((l) => l.skuId) } },
      select: { id: true },
    });
    const ok = new Set(skus.map((s) => s.id));
    for (const l of dto.lines.filter((x) => ok.has(x.skuId))) {
      const project = isGeneralProject(l.project) ? '' : await projectNameFor(this.prisma, tenantId, l.project, user.id);
      await this.prisma.buyListItem.upsert({
        where: { tenantId_skuId_project: { tenantId, skuId: l.skuId, project } },
        create: { tenantId, skuId: l.skuId, project, quantity: l.quantity, addedByName: who(user) },
        update: { quantity: l.quantity },
      });
    }
    return this.buyList(user);
  }

  async setBuyQuantity(id: string, quantity: number, user: ScopedUser) {
    const res = await this.prisma.buyListItem.updateMany({ where: { id, tenantId: requireTenantId(user) }, data: { quantity } });
    if (!res.count) throw new NotFoundException('This line is no longer on the list.');
    return { success: true };
  }

  /** No id clears the whole list. */
  async removeFromBuyList(user: ScopedUser, id?: string) {
    await this.prisma.buyListItem.deleteMany({ where: { tenantId: requireTenantId(user), ...(id ? { id } : {}) } });
    return { success: true };
  }
}
