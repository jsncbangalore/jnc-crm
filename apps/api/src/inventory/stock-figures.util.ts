/** Free stock, and what each project has set aside or used. Read from stock itself, so there is no second number to keep right. */
import { Prisma } from '@prisma/client';
import { isGeneralProject } from '../projects/project-link.util';

export const USED = 'Used on project';
export const RETURNED = 'Returned from project';

const round = (n: number) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
const add = (map: Map<string, number>, key: string, n: number) => map.set(key, round((map.get(key) || 0) + n));
export const pair = (skuId: string, project: string) => `${skuId}|${project.trim().toLowerCase()}`;

export interface Figures {
  onHand: (skuId: string) => number;
  /** Not reserved for an order and not set aside for a project */
  free: (skuId: string) => number;
  /** Set aside by hand */
  marked: (skuId: string, project: string) => number;
  /** Set aside by hand or reserved by an order of this project */
  held: (skuId: string, project: string) => number;
}

export async function stockFigures(db: any, tenantId: string, skuIds: string[]): Promise<Figures> {
  const [stock, marks, orders] = await Promise.all([
    db.stockItem.findMany({ where: { skuId: { in: skuIds }, sku: { tenantId } }, select: { skuId: true, quantityOnHand: true, quantityReserved: true } }),
    db.projectStockPosition.findMany({
      where: { tenantId, skuId: { in: skuIds }, deletedAt: null, presentStock: { gt: 0 } },
      select: { skuId: true, project: true, presentStock: true },
    }),
    db.order.findMany({
      where: { tenantId, deletedAt: null, projectId: { not: null }, stockApplied: { path: ['state'], equals: 'reserved' }, lines: { some: { skuId: { in: skuIds } } } },
      select: { stockApplied: true, project: { select: { name: true } } },
    }),
  ]);
  const onHand = new Map<string, number>();
  const taken = new Map<string, number>(); // reserved or set aside
  for (const s of stock) {
    add(onHand, s.skuId, s.quantityOnHand);
    add(taken, s.skuId, s.quantityReserved);
  }
  const marked = new Map<string, number>();
  for (const m of marks) {
    if (isGeneralProject(m.project)) continue;
    add(marked, pair(m.skuId, m.project), m.presentStock);
    add(taken, m.skuId, m.presentStock);
  }
  const ordered = new Map<string, number>();
  for (const o of orders) {
    for (const e of (o.stockApplied as any)?.effects || []) if (skuIds.includes(e.skuId)) add(ordered, pair(e.skuId, o.project.name), Math.abs(e.qty));
  }
  // Goods set aside for a project and reserved by that project's own order are the same goods
  for (const [key, n] of ordered) add(taken, key.slice(0, key.indexOf('|')), -Math.min(n, marked.get(key) || 0));

  const of = (map: Map<string, number>, key: string) => map.get(key) || 0;
  return {
    onHand: (id) => of(onHand, id),
    free: (id) => Math.max(0, round(of(onHand, id) - of(taken, id))),
    marked: (id, project) => of(marked, pair(id, project)),
    held: (id, project) => Math.max(of(marked, pair(id, project)), of(ordered, pair(id, project))),
  };
}

/** Goods gone into each project: used from stock, sent with its orders, sold on its invoices. Returned goods are taken off. */
export async function usedByProject(db: any, tenantId: string, projects: { id: string; name: string }[], skuId?: string) {
  const used = new Map<string, number>(); // everything
  const issued = new Map<string, number>(); // only what can be returned to stock
  if (!projects.length) return { used, issued };
  const ids = projects.map((p) => p.id);
  const name = new Map(projects.map((p) => [p.id, p.name]));
  const [moves, orders, invoices] = await Promise.all([
    db.stockMovement.groupBy({
      by: ['skuId', 'project', 'reasonCode'],
      where: { sku: { tenantId }, project: { in: projects.map((p) => p.name) }, reasonCode: { in: [USED, RETURNED] }, ...(skuId ? { skuId } : {}) },
      _sum: { quantity: true },
    }),
    db.order.findMany({
      where: { tenantId, deletedAt: null, projectId: { in: ids }, stockApplied: { path: ['state'], equals: 'issued' } },
      select: { projectId: true, stockApplied: true },
    }),
    db.invoice.findMany({
      where: { tenantId, isVoided: false, projectId: { in: ids }, stockApplied: { not: Prisma.DbNull } },
      select: { projectId: true, stockApplied: true },
    }),
  ]);
  for (const m of moves) {
    const n = (m._sum.quantity || 0) * (m.reasonCode === RETURNED ? -1 : 1);
    add(used, pair(m.skuId, m.project), n);
    add(issued, pair(m.skuId, m.project), n);
  }
  // Effects hold the signed change of stock: goods that went out are minus
  const papers = [
    ...orders.map((o: any) => ({ id: o.projectId, effects: o.stockApplied?.effects })),
    ...invoices.map((i: any) => ({ id: i.projectId, effects: i.stockApplied })),
  ];
  for (const p of papers) for (const e of Array.isArray(p.effects) ? p.effects : []) add(used, pair(e.skuId, name.get(p.id)!), -e.qty);
  for (const [k, n] of used) if (n < 0) used.set(k, 0);
  return { used, issued };
}

/**
 * The same item can be in several groups of one project, but its stock is one number.
 * Used goods, then goods set aside, then free stock fill the groups from top to bottom.
 */
export function spread(needs: number[], have: { used: number; held: number; free: number }) {
  let { used, held, free } = have;
  return needs.map((need, i) => {
    const last = i === needs.length - 1; // extra goods show on the last line
    const u = last ? used : Math.min(used, need);
    used = round(used - u);
    let left = Math.max(0, round(need - u));
    const h = last ? held : Math.min(held, left);
    held = round(held - h);
    left = Math.max(0, round(left - h));
    const toSetAside = Math.min(free, left);
    free = round(free - toSetAside);
    return { used: u, held: h, toSetAside, missing: round(left - toSetAside) };
  });
}

/** Whole pieces that can be made from free stock. null = only services, so there is no limit. */
export function canMake(parts: { skuId: string; quantity: number; isService: boolean }[], free: (skuId: string) => number): number | null {
  const goods = parts.filter((p) => !p.isService);
  return goods.length ? Math.min(...goods.map((p) => Math.floor(round(free(p.skuId) / p.quantity) + 1e-9))) : null;
}
