import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ScopedUser } from '../auth/scoping.service';
import { isTenantAdminRole } from '../common/roles-permissions';
import { isGeneralProject, projectNameFor } from '../projects/project-link.util';

/** What one document did to stock in one warehouse. Kept on the document so exactly that can be undone. */
export interface StockEffect {
  skuId: string;
  warehouseId: string;
  qty: number;
  name: string;
}

export interface OrderStock {
  state: 'none' | 'reserved' | 'issued';
  effects: StockEffect[];
  /** Shipped or cancelled before 12 Dec 2026: what it did to stock is not known */
  legacy?: boolean;
}

export interface StockMove {
  tenantId: string;
  skuId: string;
  /** Plus adds to stock, minus takes out */
  change: number;
  /** Leave out: additions go to the main warehouse, removals come from wherever there is stock */
  warehouseId?: string | null;
  reason: string;
  note?: string | null;
  type?: string;
  referenceType?: string | null;
  referenceId?: string | null;
  documentUrl?: string | null;
  supplierId?: string | null;
  batchNo?: string | null;
  /** Also change the part marked for this project */
  project?: string | null;
  /** Buying cost per unit, for the average cost */
  unitCost?: number | null;
  user?: ScopedUser | null;
  allowNegative?: boolean;
  /** Leave project marks alone, e.g. while goods only move between warehouses */
  keepMarks?: boolean;
  /** The other warehouse, for transfers */
  otherWarehouseId?: string | null;
}

const EPS = 0.0001;
export const roundQty = (n: number) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;

export { isGeneralProject };

const SERVICE_WORDS = /\b(install|installation|wiring|service|services|labou?r|commissioning|amc|maintenance|transport|freight|charges?)\b/i;
/** Work typed as a free line must not become a stock item */
export const looksLikeService = (name: string, hsnCode?: string | null) => /^99/.test(String(hsnCode || '').trim()) || SERVICE_WORDS.test(name);

const SHIPPED = new Set(['dispatched', 'shipped', 'delivered', 'completed']);

export function markFields(planned: number, present: number) {
  const shortage = Math.max(0, roundQty(planned - present));
  let status = 'Sufficient';
  if (shortage > 0) status = present > 0 ? 'Shortage' : 'Critical Shortage';
  else if (present >= planned * 1.5) status = 'Surplus';
  return { presentStock: roundQty(present), shortage, status };
}

/**
 * The one way stock changes.
 * StockItem holds the real quantity per warehouse. ProjectStockPosition.presentStock is the part marked for a project.
 * Every method takes the caller's transaction, so stock and the document that moves it are saved together or not at all.
 */
@Injectable()
export class StockService {
  async mainWarehouse(tx: any, tenantId: string): Promise<{ id: string; name: string }> {
    const found = await tx.warehouse.findFirst({ where: { tenantId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
    return found || tx.warehouse.create({ data: { tenantId, code: 'MAIN-01', name: 'Main Warehouse', city: 'Headquarters' } });
  }

  /** Locks the item, so two people changing the same stock wait for each other. */
  private async lockSku(tx: any, tenantId: string, skuId: string) {
    const sku = await tx.sku.findFirst({ where: { id: skuId, tenantId } });
    if (!sku) throw new BadRequestException('The item was not found.');
    await tx.sku.update({ where: { id: skuId }, data: { updatedAt: new Date() } });
    // Read again: the average cost may have changed while waiting
    return tx.sku.findFirst({ where: { id: skuId, tenantId } });
  }

  async total(tx: any, skuId: string): Promise<number> {
    const rows = await tx.stockItem.findMany({ where: { skuId } });
    return roundQty(rows.reduce((s: number, r: any) => s + r.quantityOnHand, 0));
  }

  async move(tx: any, m: StockMove): Promise<StockEffect[]> {
    const change = roundQty(m.change);
    if (Math.abs(change) < EPS) return [];
    const sku = await this.lockSku(tx, m.tenantId, m.skuId);
    if (sku.isService) return [];
    if (m.project) m = { ...m, project: await projectNameFor(tx, m.tenantId, m.project, m.user?.id) };

    if (m.warehouseId) {
      const wh = await tx.warehouse.findFirst({ where: { id: m.warehouseId, tenantId: m.tenantId } });
      if (!wh) throw new BadRequestException('The warehouse was not found.');
    }
    const rows: any[] = await tx.stockItem.findMany({ where: { skuId: m.skuId } });
    const before = roundQty(rows.reduce((s, r) => s + r.quantityOnHand, 0));

    const parts = new Map<string, number>(); // warehouse → signed quantity
    const add = async (row: any | undefined, warehouseId: string, qty: number) => {
      if (row) {
        row.quantityOnHand = roundQty(row.quantityOnHand + qty);
        await tx.stockItem.update({ where: { id: row.id }, data: { quantityOnHand: row.quantityOnHand } });
      } else {
        rows.push(
          await tx.stockItem.create({
            data: { skuId: m.skuId, warehouseId, quantityOnHand: qty, quantityReserved: 0, batchNo: m.batchNo || null },
          }),
        );
      }
      parts.set(warehouseId, roundQty((parts.get(warehouseId) || 0) + qty));
    };

    if (change > 0) {
      const warehouseId = m.warehouseId || (await this.mainWarehouse(tx, m.tenantId)).id;
      await add(rows.find((r) => r.warehouseId === warehouseId), warehouseId, change);
    } else {
      const usable = rows
        .filter((r) => r.quantityOnHand > 0 && (!m.warehouseId || r.warehouseId === m.warehouseId))
        .sort((a, b) => b.quantityOnHand - a.quantityOnHand);
      const have = roundQty(usable.reduce((s, r) => s + r.quantityOnHand, 0));
      let left = -change;
      if (have + EPS < left && !m.allowNegative) this.notEnough(sku, have, left, m.user);
      for (const row of usable) {
        if (left < EPS) break;
        const take = Math.min(row.quantityOnHand, left);
        await add(row, row.warehouseId, -take);
        left = roundQty(left - take);
      }
      if (left >= EPS) {
        const warehouseId = m.warehouseId || usable[0]?.warehouseId || rows[0]?.warehouseId || (await this.mainWarehouse(tx, m.tenantId)).id;
        await add(rows.find((r) => r.warehouseId === warehouseId), warehouseId, -left);
      }
    }

    const after = roundQty(before + change);
    if (m.unitCost != null && m.unitCost >= 0) await this.averageCost(tx, sku, before, change, Number(m.unitCost));

    let note = m.note?.trim() || '';
    if (m.project && !isGeneralProject(m.project)) await this.mark(tx, m.tenantId, sku, m.project, change);
    if (change < 0 && !m.keepMarks) {
      const trimmed = await this.trimMarks(tx, m.tenantId, sku.id, after);
      if (trimmed) note = [note, trimmed].filter(Boolean).join('. ');
    }

    let balance = before;
    for (const [warehouseId, qty] of parts) {
      balance = roundQty(balance + qty);
      await tx.stockMovement.create({
        data: {
          skuId: sku.id,
          type: m.type || (qty > 0 ? 'inward' : 'outward'),
          quantity: Math.abs(qty),
          change: qty,
          balanceAfter: balance,
          unitCost: m.unitCost ?? null,
          supplierId: m.supplierId || null,
          destWarehouseId: qty > 0 ? warehouseId : m.otherWarehouseId || null,
          sourceWarehouseId: qty < 0 ? warehouseId : m.otherWarehouseId || null,
          batchNo: m.batchNo || null,
          reasonCode: m.reason,
          note: note || null,
          project: m.project && !isGeneralProject(m.project) ? m.project : null,
          referenceType: m.referenceType || null,
          referenceId: m.referenceId || null,
          documentUrl: m.documentUrl || null,
          performedById: m.user?.id || null,
        },
      });
    }
    return [...parts].map(([warehouseId, qty]) => ({ skuId: sku.id, warehouseId, qty, name: sku.name }));
  }

  /** Undo effects exactly where they happened. */
  async undo(tx: any, effects: StockEffect[], how: Omit<StockMove, 'skuId' | 'change' | 'warehouseId'>) {
    for (const e of effects) await this.move(tx, { ...how, skuId: e.skuId, warehouseId: e.warehouseId, change: -e.qty });
  }

  private notEnough(sku: any, have: number, need: number, user?: ScopedUser | null): never {
    const admin = isTenantAdminRole(user?.role);
    throw new ConflictException({
      statusCode: 409,
      code: admin ? 'NOT_ENOUGH_STOCK_CONFIRM' : 'NOT_ENOUGH_STOCK',
      message: `Not enough stock of "${sku.name}": ${have} in stock, ${need} needed.${
        admin ? '' : ' Add the missing stock first, or ask an administrator to continue.'
      }`,
    });
  }

  private async averageCost(tx: any, sku: any, before: number, change: number, unitCost: number) {
    const old = sku.avgCost ?? sku.costPrice ?? 0;
    const was = Math.max(0, before);
    const now = was + change;
    let avg: number;
    if (change > 0) avg = was > 0 ? (was * old + change * unitCost) / now : unitCost;
    else if (now > EPS) avg = (was * old + change * unitCost) / now; // a cancelled purchase
    else return;
    if (!Number.isFinite(avg) || avg < 0) return;
    await tx.sku.update({
      where: { id: sku.id },
      data: { avgCost: Math.round(avg * 100) / 100, ...(!sku.costPrice && change > 0 ? { costPrice: unitCost } : {}) },
    });
  }

  // ─── Project marks ───────────────────────────────────────────────────────

  private marks(tx: any, tenantId: string, skuId: string): Promise<any[]> {
    return tx.projectStockPosition.findMany({ where: { tenantId, skuId, deletedAt: null } });
  }

  async setMark(tx: any, position: any, present: number) {
    const diff = roundQty(present - position.presentStock);
    await tx.projectStockPosition.update({
      where: { id: position.id },
      data: {
        ...markFields(position.plannedRequirement, present),
        ...(diff > 0 ? { inflow: roundQty(position.inflow + diff) } : diff < 0 ? { outflow: roundQty(position.outflow - diff) } : {}),
      },
    });
  }

  /** Mark more (or less) of the stock we already have for a project. */
  async mark(tx: any, tenantId: string, sku: any, project: string, change: number) {
    const name = project.trim();
    const position = (await this.marks(tx, tenantId, sku.id)).find((p) => p.project.toLowerCase() === name.toLowerCase());
    if (position) return this.setMark(tx, position, Math.max(0, roundQty(position.presentStock + change)));
    if (change <= 0) return;
    await tx.projectStockPosition.create({
      data: {
        tenantId,
        skuId: sku.id,
        project: name,
        reference: '-',
        itemCode: sku.skuCode,
        partValue: sku.name,
        package: sku.packageType || null,
        unit: sku.unit || 'Nos',
        quantity: change,
        bomQtyPerUnit: 1,
        batchQty: 1,
        plannedRequirement: 0,
        openingStock: 0,
        inflow: change,
        outflow: 0,
        ...markFields(0, change),
      },
    });
  }

  /** Projects cannot hold more than there is. Unassigned rows give way first, then the project holding the most. */
  async trimMarks(tx: any, tenantId: string, skuId: string, onHand: number): Promise<string> {
    const marks = (await this.marks(tx, tenantId, skuId)).filter((p) => p.presentStock > 0);
    let over = roundQty(marks.reduce((s, p) => s + p.presentStock, 0) - Math.max(0, onHand));
    if (over < EPS) return '';
    marks.sort((a, b) => Number(isGeneralProject(b.project)) - Number(isGeneralProject(a.project)) || b.presentStock - a.presentStock);
    const from: string[] = [];
    for (const p of marks) {
      if (over < EPS) break;
      const take = Math.min(p.presentStock, over);
      await this.setMark(tx, p, roundQty(p.presentStock - take));
      over = roundQty(over - take);
      if (!isGeneralProject(p.project)) from.push(`${roundQty(take)} from ${p.project}`);
    }
    return from.length ? `Used stock marked for a project: ${from.join(', ')}` : '';
  }

  // ─── Orders ──────────────────────────────────────────────────────────────

  /**
   * Brings an order's stock in line with its status: open = reserved, dispatched = taken out, cancelled = given back.
   * Safe to call again: a second shipment of the same order takes nothing twice.
   */
  async syncOrder(tx: any, orderId: string, user: ScopedUser, opts: { state?: OrderStock['state']; allowNegative?: boolean } = {}) {
    await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() } }); // lock
    const order = await tx.order.findFirst({ where: { id: orderId }, include: { lines: true, shipments: { select: { id: true } } } });
    const tenantId = order.tenantId;
    const now: OrderStock = order.stockApplied || { state: 'none', effects: [] };
    const target: OrderStock['state'] =
      opts.state ||
      (order.status === 'cancelled' ? 'none' : SHIPPED.has(order.status) || order.shipments?.length ? 'issued' : 'reserved');
    if (now.legacy && now.state === target) return;

    const want = new Map<string, number>();
    if (target !== 'none') {
      for (const l of order.lines) if (l.skuId && l.quantity > 0) want.set(l.skuId, (want.get(l.skuId) || 0) + l.quantity);
      const skus = await tx.sku.findMany({ where: { id: { in: [...want.keys()] }, tenantId } });
      for (const id of [...want.keys()]) {
        const s = skus.find((x: any) => x.id === id);
        if (!s || s.isService) want.delete(id);
      }
    }
    const have = new Map<string, number>();
    for (const e of now.effects) have.set(e.skuId, roundQty((have.get(e.skuId) || 0) + Math.abs(e.qty)));
    const same = want.size === have.size && [...want].every(([k, v]) => Math.abs((have.get(k) ?? -1) - v) < EPS);
    if (now.state === target && same && order.stockApplied) return;

    const ref = { tenantId, user, referenceType: 'order', referenceId: order.id, note: order.orderNumber };
    if (now.state === 'reserved') for (const e of now.effects) await this.reserve(tx, e, -1);
    if (now.state === 'issued') {
      await this.undo(tx, now.effects, { ...ref, reason: target === 'none' ? 'Order cancelled: goods back in stock' : 'Order changed: goods back in stock' });
    }

    const effects: StockEffect[] = [];
    for (const [skuId, qty] of want) {
      if (target === 'issued') {
        const allowNegative = Boolean(opts.allowNegative) && isTenantAdminRole(user.role);
        effects.push(...(await this.move(tx, { ...ref, skuId, change: -qty, reason: 'Order dispatched', allowNegative })));
      } else {
        const e = await this.reservation(tx, tenantId, skuId, qty);
        await this.reserve(tx, e, 1);
        effects.push(e);
      }
    }
    await tx.order.update({ where: { id: order.id }, data: { stockApplied: { state: target, effects } } });
  }

  /** Reserving more than there is is allowed: it shows up as a negative "available". */
  private async reservation(tx: any, tenantId: string, skuId: string, qty: number): Promise<StockEffect> {
    const sku = await this.lockSku(tx, tenantId, skuId);
    const rows: any[] = await tx.stockItem.findMany({ where: { skuId } });
    rows.sort((a, b) => b.quantityOnHand - b.quantityReserved - (a.quantityOnHand - a.quantityReserved));
    const warehouseId = rows[0]?.warehouseId || (await this.mainWarehouse(tx, tenantId)).id;
    return { skuId, warehouseId, qty, name: sku.name };
  }

  private async reserve(tx: any, e: StockEffect, sign: 1 | -1) {
    const rows: any[] = await tx.stockItem.findMany({ where: { skuId: e.skuId } });
    const row = rows.find((r) => r.warehouseId === e.warehouseId) || rows[0];
    if (row) {
      await tx.stockItem.update({ where: { id: row.id }, data: { quantityReserved: Math.max(0, roundQty(row.quantityReserved + sign * e.qty)) } });
    } else if (sign > 0) {
      await tx.stockItem.create({ data: { skuId: e.skuId, warehouseId: e.warehouseId, quantityOnHand: 0, quantityReserved: e.qty } });
    }
  }
}
