/**
 * Inventory > Possible duplicates: items that are most likely the same part (same name in another spelling, or the
 * same value, rating and package: "1N4148" and "IN 4148", "102" and "1nF"). An admin keeps one and merges the
 * others into it: stock, history, quotation / order / invoice lines, parts lists, projects and the buying list move
 * to the kept item; the others are removed (soft delete, so old papers still open). Logged.
 */
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { isAdminOrSubAdminRole, normalizeRole } from '../common/roles-permissions';
import { KIND_CATEGORY, PART_CATEGORIES, partKey, suggestName } from './part-match.util';
import { nextCategoryCode, plainName } from './new-items.util';

const round = (n: number) => Math.round(n * 10000) / 10000;
const family = (k: string) => (k === 'zener' ? 'diode' : k);

@Injectable()
export class DuplicatesService {
  constructor(private readonly prisma: PrismaService) {}

  mayMerge(user: ScopedUser) {
    return isAdminOrSubAdminRole(user.role) || normalizeRole(user.role) === 'store_inventory_manager';
  }

  async find(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const items = await this.prisma.sku.findMany({ where: { tenantId, deletedAt: null, isService: false }, select: { id: true, skuCode: true, name: true, category: true, packageType: true, createdAt: true } });
    // join items that share a key (union-find)
    const parent = new Map(items.map((i) => [i.id, i.id]));
    const top = (x: string): string => { const p = parent.get(x)!; if (p === x) return x; const r = top(p); parent.set(x, r); return r; };
    const why = new Map<string, Set<string>>();
    const seen = new Map<string, string>();
    for (const i of items) {
      const k = partKey({ name: i.name, package: i.packageType || '', category: i.category });
      const keys: [string, string][] = [[`n:${plainName(i.name).replace(/[\s\-_.,]/g, '')}`, 'Same name']];
      if (k.value) keys.push([`k:${family(k.kind)}|${k.value}|${k.rating}|${k.package}`, `Same ${k.value.startsWith('C:') ? 'capacitance' : k.value.startsWith('R:') ? 'resistance' : 'part'}${k.package ? ' and package' : ''}`]);
      for (const [key, w] of keys) {
        const first = seen.get(key);
        if (!first) { seen.set(key, i.id); continue; }
        const a = top(first), b = top(i.id);
        if (a !== b) parent.set(b, a);
        const g = why.get(key) || new Set(); g.add(w); why.set(key, g);
      }
    }
    const groups = new Map<string, typeof items>();
    for (const i of items) { const r = top(i.id); groups.set(r, [...(groups.get(r) || []), i]); }
    const many = [...groups.values()].filter((g) => g.length > 1);
    if (!many.length) return { groups: [], mayMerge: this.mayMerge(user) };
    const ids = many.flat().map((i) => i.id);
    const [stock, moves, lines] = await Promise.all([
      this.prisma.stockItem.groupBy({ by: ['skuId'], where: { skuId: { in: ids } }, _sum: { quantityOnHand: true } }),
      this.prisma.stockMovement.groupBy({ by: ['skuId'], where: { skuId: { in: ids } }, _count: true }),
      Promise.all([this.prisma.quotationLine.groupBy({ by: ['skuId'], where: { skuId: { in: ids } }, _count: true }), this.prisma.orderLine.groupBy({ by: ['skuId'], where: { skuId: { in: ids } }, _count: true }), this.prisma.invoiceLine.groupBy({ by: ['skuId'], where: { skuId: { in: ids } }, _count: true })]),
    ]);
    const onHand = new Map(stock.map((s) => [s.skuId, s._sum.quantityOnHand || 0]));
    const moved = new Map(moves.map((s) => [s.skuId, s._count]));
    const used = new Map<string, number>();
    for (const list of lines) for (const l of list as any[]) if (l.skuId) used.set(l.skuId, (used.get(l.skuId) || 0) + l._count);
    const reasonOf = (g: typeof items) => {
      const out = new Set<string>();
      for (const [key, w] of why) if (g.some((i) => seen.get(key) === i.id)) w.forEach((x) => out.add(x));
      return [...out].join(', ') || 'Alike';
    };
    return {
      mayMerge: this.mayMerge(user),
      groups: many.map((g) => ({
        why: reasonOf(g),
        items: g.map((i) => ({ ...i, stock: round(onHand.get(i.id) || 0), movements: moved.get(i.id) || 0, onPapers: used.get(i.id) || 0 }))
          // the item most used first: it is usually the one to keep
          .sort((a, b) => b.movements + b.onPapers - (a.movements + a.onPapers) || +a.createdAt - +b.createdAt),
      })).sort((a, b) => b.items.length - a.items.length),
    };
  }

  async merge(keepId: string, mergeIds: string[], user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (!this.mayMerge(user)) throw new ForbiddenException('Only an administrator, sub-administrator or inventory manager can merge items.');
    const others = [...new Set(mergeIds)].filter((id) => id !== keepId);
    if (!others.length) throw new BadRequestException('Choose at least one item to merge into the one you keep.');
    return this.prisma.$transaction(async (tx: any) => {
      const all = await tx.sku.findMany({ where: { tenantId, deletedAt: null, id: { in: [keepId, ...others] } } });
      const keep = all.find((s: any) => s.id === keepId);
      if (!keep || all.length !== others.length + 1) throw new NotFoundException('An item was not found. Open the page again.');
      if (all.some((s: any) => s.isService !== keep.isService)) throw new BadRequestException('A service and a stock item cannot be merged.');
      const fill: Record<string, any> = {};
      for (const s of all.filter((x: any) => x.id !== keepId)) {
        // stock: same store, shelf and batch are added up
        for (const row of await tx.stockItem.findMany({ where: { skuId: s.id } })) {
          const twin = await tx.stockItem.findFirst({ where: { skuId: keepId, warehouseId: row.warehouseId, binId: row.binId, batchNo: row.batchNo } });
          if (twin) { await tx.stockItem.update({ where: { id: twin.id }, data: { quantityOnHand: round(twin.quantityOnHand + row.quantityOnHand), quantityReserved: round(twin.quantityReserved + row.quantityReserved) } }); await tx.stockItem.delete({ where: { id: row.id } }); }
          else await tx.stockItem.update({ where: { id: row.id }, data: { skuId: keepId } });
        }
        for (const model of ['stockMovement', 'quotationLine', 'orderLine', 'invoiceLine', 'stockTransfer', 'stockCheck', 'projectStockPosition']) await tx[model].updateMany({ where: { skuId: s.id }, data: { skuId: keepId } });
        // as a part of products: one line per product, quantities added
        for (const p of await tx.skuPart.findMany({ where: { skuId: s.id } })) {
          if (p.productId === keepId) { await tx.skuPart.delete({ where: { id: p.id } }); continue; }
          const twin = await tx.skuPart.findUnique({ where: { productId_skuId: { productId: p.productId, skuId: keepId } } });
          if (twin) { await tx.skuPart.update({ where: { id: twin.id }, data: { quantity: round(twin.quantity + p.quantity) } }); await tx.skuPart.delete({ where: { id: p.id } }); }
          else await tx.skuPart.update({ where: { id: p.id }, data: { skuId: keepId } });
        }
        // its own parts list moves only when the kept item has none
        if (!(await tx.skuPart.count({ where: { productId: keepId } }))) await tx.skuPart.updateMany({ where: { productId: s.id, skuId: { not: keepId } }, data: { productId: keepId } });
        await tx.skuPart.deleteMany({ where: { productId: s.id } });
        for (const p of await tx.projectPart.findMany({ where: { skuId: s.id } })) {
          const twin = await tx.projectPart.findFirst({ where: { projectId: p.projectId, skuId: keepId, groupName: p.groupName } });
          if (twin) { await tx.projectPart.update({ where: { id: twin.id }, data: { quantity: round(twin.quantity + p.quantity) } }); await tx.projectPart.delete({ where: { id: p.id } }); }
          else await tx.projectPart.update({ where: { id: p.id }, data: { skuId: keepId } });
        }
        for (const b of await tx.buyListItem.findMany({ where: { skuId: s.id } })) {
          const twin = await tx.buyListItem.findFirst({ where: { tenantId, skuId: keepId, project: b.project } });
          if (twin) { await tx.buyListItem.update({ where: { id: twin.id }, data: { quantity: round(twin.quantity + b.quantity) } }); await tx.buyListItem.delete({ where: { id: b.id } }); }
          else await tx.buyListItem.update({ where: { id: b.id }, data: { skuId: keepId } });
        }
        if (!(await tx.skuPhoto.count({ where: { skuId: keepId } }))) await tx.skuPhoto.updateMany({ where: { skuId: s.id }, data: { skuId: keepId } });
        await tx.skuPhoto.deleteMany({ where: { skuId: s.id } });
        for (const f of ['hsnCode', 'packageType', 'datasheetUrl', 'location', 'preferredSupplierId', 'description', 'unit']) if (!keep[f] && !fill[f] && s[f]) fill[f] = s[f];
        await tx.sku.update({ where: { id: s.id }, data: { deletedAt: new Date() } });
      }
      if (Object.keys(fill).length) await tx.sku.update({ where: { id: keepId }, data: fill });
      await tx.auditLog.create({ data: { tenantId, actorId: user.id, actorName: (user as any).name || user.employeeCode, action: 'ITEMS_MERGED', entityName: 'Sku', entityId: keepId, beforeState: JSON.stringify(all.filter((x: any) => x.id !== keepId).map((x: any) => ({ id: x.id, skuCode: x.skuCode, name: x.name }))), afterState: JSON.stringify({ kept: keep.skuCode, name: keep.name }) } });
      return { kept: { id: keepId, skuCode: keep.skuCode, name: keep.name }, merged: others.length };
    }, { timeout: 60_000 });
  }

  /** For a new item: the category its name suggests and the next code of that category */
  async suggest(name: string, pack: string, category: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const k = partKey({ name, package: pack, category });
    const suggested = k.kind === 'other' ? null : KIND_CATEGORY[k.kind].category;
    const use = suggested || category || '';
    return { category: suggested, code: await nextCategoryCode(this.prisma, tenantId, use), name: k.kind === 'other' || !k.value ? null : suggestName(k, name) };
  }

  /** Items filed under no real category (General, Uncategorized...) whose name says what they are */
  async categoryFixes(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const known = new Set(PART_CATEGORIES.map((c) => c.toLowerCase()));
    const items = await this.prisma.sku.findMany({ where: { tenantId, deletedAt: null, isService: false }, select: { id: true, skuCode: true, name: true, category: true, packageType: true }, orderBy: { name: 'asc' } });
    const out = [];
    for (const i of items) {
      const k = partKey({ name: i.name, package: i.packageType || '', category: i.category });
      if (k.kind === 'other') continue;
      const to = KIND_CATEGORY[k.kind].category;
      if (i.category.toLowerCase() === to.toLowerCase()) continue;
      // a category the company chose on purpose stays, unless it is a loose word for the same thing
      if (!known.has(i.category.toLowerCase()) && !/^(general|uncategori[sz]ed|other|others|misc|electronics?|components?|parts?|items?|z ?diode|power transistor)$/i.test(i.category.trim())) continue;
      out.push({ ...i, suggested: to });
    }
    return { items: out, categories: PART_CATEGORIES };
  }

  async fixCategories(changes: { id: string; category: string }[], user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (!this.mayMerge(user)) throw new ForbiddenException('Only an administrator, sub-administrator or inventory manager can change categories in bulk.');
    let changed = 0;
    for (const c of changes) changed += (await this.prisma.sku.updateMany({ where: { id: c.id, tenantId, deletedAt: null }, data: { category: c.category } })).count;
    await this.prisma.auditLog.create({ data: { tenantId, actorId: user.id, actorName: (user as any).name || user.employeeCode, action: 'CATEGORIES_TIDIED', entityName: 'Sku', entityId: changes[0]?.id || 'none', afterState: JSON.stringify({ changed }) } }).catch(() => undefined);
    return { changed };
  }
}
