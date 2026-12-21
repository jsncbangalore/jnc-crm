/**
 * Inventory > Check a list: a parts list (BOM or a buying list in Excel) checked against the inventory.
 * Nothing changes while checking. Each line is Found (one clear item), Maybe (a person chooses), New, Choose
 * (the list gives two values) or Skipped (not fitted, N/A). Lines that are the same part are joined (seven red
 * LEDs = one line). Applying makes the new items (codes by category: CAP-0001) and puts what is short on the
 * buying list.
 */
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { KIND_CATEGORY, PART_CATEGORIES, PartKey, matchPart, partKey, suggestName } from './part-match.util';
import { lockNewItems, nextCategoryCode, plainName } from './new-items.util';
import { ApplyListDto, CheckListDto } from './dto/list-check.dto';

const round = (n: number) => Math.round(n * 10000) / 10000;
const notFitted = (s?: string) => /^\s*(n\/?a|dnp|dnf|not fitted|no fit|nc)\s*$/i.test(s || '');

@Injectable()
export class ListCheckService {
  constructor(private readonly prisma: PrismaService) {}

  private async items(tenantId: string) {
    const rows = await this.prisma.sku.findMany({ where: { tenantId, deletedAt: null }, select: { id: true, name: true, skuCode: true, category: true, packageType: true, unit: true, isService: true } });
    return rows.map((r) => ({ ...r, key: partKey({ name: r.name, package: r.packageType || '', category: r.category }) }));
  }

  private async stockOf(tenantId: string, ids: string[]) {
    const [stock, buying] = await Promise.all([
      this.prisma.stockItem.groupBy({ by: ['skuId'], where: { skuId: { in: ids } }, _sum: { quantityOnHand: true, quantityReserved: true } }),
      this.prisma.buyListItem.groupBy({ by: ['skuId'], where: { tenantId, skuId: { in: ids } }, _sum: { quantity: true } }),
    ]);
    const s = new Map(stock.map((x) => [x.skuId, round((x._sum.quantityOnHand || 0) - (x._sum.quantityReserved || 0))]));
    const b = new Map(buying.map((x) => [x.skuId, x._sum.quantity || 0]));
    return { free: (id: string) => s.get(id) || 0, buying: (id: string) => b.get(id) || 0 };
  }

  async check(dto: CheckListDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const boards = dto.boards || 1;
    const all = await this.items(tenantId);
    const byId = new Map(all.map((i) => [i.id, i]));

    // 1. read every line; join lines that are the same part
    type Line = { n: number; references: string[]; text: string; package: string; quantity: number; key: PartKey; row: CheckListDto['rows'][number]; skipped?: string; options?: string[] };
    const lines: Line[] = [];
    const same = new Map<string, Line>();
    dto.rows.forEach((row, i) => {
      const text = [row.name, row.value].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (!text && !row.reference) return;
      const quantity = row.quantity ?? 1;
      const skipped = notFitted(row.remark) || notFitted(row.value) || quantity === 0 ? 'Not fitted (N/A or quantity 0)' : undefined;
      const options = /\bor\b/i.test(row.value || '') ? String(row.value).split(/\s+or\s+/i).map((s) => s.trim()).filter((s) => s && !notFitted(s)) : undefined;
      const key = partKey({ name: row.name, value: options ? options[0] : row.value, package: row.package, reference: row.reference, category: row.name });
      const line: Line = { n: i + 1, references: row.reference ? [row.reference] : [], text, package: row.package || '', quantity, key, row, skipped, options };
      const join = !skipped && !options && key.value ? `${key.kind}|${key.value}|${key.rating}|${key.package}` : '';
      if (join && same.has(join)) {
        const first = same.get(join)!;
        first.quantity = round(first.quantity + quantity);
        first.references.push(...line.references);
        return;
      }
      if (join) same.set(join, line);
      lines.push(line);
    });

    // 2. find each in the inventory
    const ids = new Set<string>();
    const out = lines.map((l) => {
      const base = { n: l.n, reference: l.references.join(', '), text: l.text, package: l.package, quantity: l.quantity, needed: round(l.quantity * boards),
        joined: l.references.length > 1 ? l.references.length : 0,
        suggestion: { name: suggestName(l.key, l.text), category: KIND_CATEGORY[l.key.kind].category, packageType: l.key.package } };
      if (l.skipped) return { ...base, status: 'skipped' as const, why: l.skipped };
      if (l.options) {
        const alternatives = l.options.map((o) => {
          const k = partKey({ name: l.row.name, value: o, package: l.row.package, reference: l.row.reference });
          const m = matchPart({ name: l.row.name, value: o, package: l.row.package, reference: l.row.reference }, all);
          const id = m.status === 'found' ? m.id : null;
          if (id) ids.add(id);
          return { text: o, itemId: id, suggestion: { name: suggestName(k, o), category: KIND_CATEGORY[k.kind].category, packageType: k.package } };
        });
        const optional = /\bn\/?a\b/i.test(l.row.value || '');
        const why = optional ? `Optional part: the list says "${l.row.value}". Choose it, or untick To buy if it is not fitted.` : `The list gives ${l.options.length} values (${l.options.join(' or ')}): choose one`;
        return { ...base, status: 'choose' as const, why, optional, alternatives };
      }
      const m = matchPart({ name: l.row.name, value: l.row.value, package: l.row.package, reference: l.row.reference, category: l.row.name }, all);
      if (m.status === 'found') { ids.add(m.id); return { ...base, status: 'found' as const, why: m.why, itemId: m.id }; }
      if (m.status === 'maybe') { m.ids.forEach((x) => ids.add(x)); return { ...base, status: 'maybe' as const, why: m.why, candidateIds: m.ids }; }
      return { ...base, status: 'new' as const, why: 'Not in the inventory' };
    });

    // 3. stock of every item named, and the shortage of the clear ones
    const stock = await this.stockOf(tenantId, [...ids]);
    const item = (id: string) => { const i = byId.get(id)!; return { id, skuCode: i.skuCode, name: i.name, category: i.category, packageType: i.packageType, unit: i.unit, free: stock.free(id), onBuyingList: stock.buying(id) }; };
    const result = out.map((l: any) => {
      const it = l.itemId ? item(l.itemId) : null;
      return {
        ...l, itemId: undefined, candidateIds: undefined,
        item: it,
        candidates: l.candidateIds ? l.candidateIds.map(item) : undefined,
        alternatives: l.alternatives?.map((a: any) => ({ ...a, item: a.itemId ? item(a.itemId) : null, itemId: undefined })),
        shortage: it ? round(Math.max(0, l.needed - it.free)) : l.status === 'new' ? l.needed : null,
      };
    });
    const count = (s: string) => result.filter((r) => r.status === s).length;
    return { boards, lines: result, counts: { found: count('found'), maybe: count('maybe'), choose: count('choose'), new: count('new'), skipped: count('skipped') }, categories: PART_CATEGORIES };
  }

  /** Make the new items (codes by category) and put the chosen quantities on the buying list */
  async apply(dto: ApplyListDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (dto.lines.some((l) => !l.skuId === !l.create)) throw new BadRequestException('Each line needs an inventory item or a new item.');
    const project = (dto.project || '').trim();
    const who = (user as any).name || user.employeeCode || 'User';
    return this.prisma.$transaction(async (tx: any) => {
      await lockNewItems(tx, tenantId);
      const ok = new Set((await tx.sku.findMany({ where: { tenantId, deletedAt: null, id: { in: dto.lines.flatMap((l) => (l.skuId ? [l.skuId] : [])) } }, select: { id: true } })).map((s: any) => s.id));
      if (dto.lines.some((l) => l.skuId && !ok.has(l.skuId))) throw new BadRequestException('An item is no longer in the inventory. Check the list again.');
      const all = await tx.sku.findMany({ where: { tenantId, deletedAt: null }, select: { id: true, name: true, skuCode: true, category: true, packageType: true } });
      const made: { id: string; skuCode: string; name: string }[] = [];
      let added = 0;
      const buy = new Map<string, number>();
      for (const l of dto.lines) {
        let id = l.skuId;
        if (l.create) {
          // already there by the same name (pressed twice, or made by a line above): use it, never a second one
          const same = all.find((i: any) => plainName(i.name) === plainName(l.create!.name));
          if (same) id = same.id;
          else {
            const skuCode = await nextCategoryCode(tx, tenantId, l.create.category);
            const s = await tx.sku.create({ data: { tenantId, skuCode, name: l.create.name.trim(), category: l.create.category, packageType: l.create.packageType || null, unitPrice: 0, costPrice: 0, reorderPoint: 0, reorderQty: 0, unit: 'Nos' }, select: { id: true, skuCode: true, name: true, category: true, packageType: true } });
            all.push(s);
            made.push(s);
            id = s.id;
          }
        }
        if (dto.addToBuyList !== false && l.buy > 0) buy.set(id!, round((buy.get(id!) || 0) + l.buy));
      }
      for (const [skuId, quantity] of buy) {
        const there = await tx.buyListItem.findUnique({ where: { tenantId_skuId_project: { tenantId, skuId, project } } });
        if (there) await tx.buyListItem.update({ where: { id: there.id }, data: { quantity: round(there.quantity + quantity) } });
        else await tx.buyListItem.create({ data: { tenantId, skuId, project, quantity, addedByName: who } });
        added++;
      }
      await tx.auditLog.create({ data: { tenantId, actorId: user.id, actorName: who, action: 'LIST_CHECKED', entityName: 'Sku', entityId: made[0]?.id || 'list', afterState: JSON.stringify({ made: made.map((m) => m.skuCode), toBuy: added, project }) } }).catch(() => undefined);
      return { made, addedToBuyingList: added };
    }, { timeout: 60_000 });
  }
}
