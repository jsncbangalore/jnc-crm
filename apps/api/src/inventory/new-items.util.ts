/** Items added by name only: the CRM makes the code, so nobody has to think of one. */
import { BadRequestException } from '@nestjs/common';
import { looksLikeService } from './stock.service';
import { KIND_CATEGORY } from './part-match.util';

export const plainName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** One at a time for a company: no double codes, and no item added twice. Call it first in the transaction. */
export const lockNewItems = (tx: any, tenantId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`project-items:${tenantId}`}))`;

export async function codeMaker(tx: any, tenantId: string) {
  let next = 1 + (await tx.sku.count({ where: { tenantId, skuCode: { startsWith: 'ITM-' } } }));
  return async (): Promise<string> => {
    for (;;) {
      const skuCode = `ITM-${String(next++).padStart(4, '0')}`;
      if (!(await tx.sku.findFirst({ where: { tenantId, skuCode: { equals: skuCode, mode: 'insensitive' } }, select: { id: true } }))) return skuCode;
    }
  };
}

/** `goods`: a part or product is always counted, also when its name sounds like work */
export async function addByName(tx: any, tenantId: string, makeCode: () => Promise<string>, name: string, more: { category?: string; unit?: string; goods?: boolean } = {}) {
  const isService = !more.goods && looksLikeService(name);
  return tx.sku.create({
    data: {
      tenantId, skuCode: await makeCode(), name, isService, category: more.category || (isService ? 'Services' : 'Uncategorized'), unit: more.unit || undefined,
      unitPrice: 0, costPrice: 0, reorderPoint: 0, reorderQty: 0,
    },
    select: { id: true, name: true, skuCode: true },
  });
}

/** Finds an item by its id, code or name. null = not in the inventory. */
export async function itemFinder(tx: any, tenantId: string, lines: { skuId?: string; name?: string }[]) {
  const ids = [...new Set(lines.flatMap((l) => (l.skuId ? [l.skuId] : [])))];
  const known = new Set((await tx.sku.findMany({ where: { tenantId, deletedAt: null, id: { in: ids } }, select: { id: true } })).map((s: any) => s.id));
  if (known.size !== ids.length) throw new BadRequestException('An item is no longer in the inventory. Open the page again.');
  const all: any[] = lines.some((l) => !l.skuId) ? await tx.sku.findMany({ where: { tenantId, deletedAt: null }, select: { id: true, name: true, skuCode: true } }) : [];
  const byCode = new Map(all.map((s) => [plainName(s.skuCode), s.id]));
  const byName = new Map<string, string[]>();
  for (const s of all) byName.set(plainName(s.name), [...(byName.get(plainName(s.name)) || []), s.id]);
  return (l: { skuId?: string; name?: string }): string | null => {
    if (l.skuId) return l.skuId;
    const key = plainName(l.name || '');
    if (!key) throw new BadRequestException('An item has no name.');
    const code = byCode.get(key);
    if (code) return code;
    const same = byName.get(key) || [];
    if (same.length > 1) throw new BadRequestException(`Two items are called "${l.name}". Use the item code instead.`);
    return same[0] || null;
  };
}

/** The code prefix of a category: Capacitor -> CAP, Resistor -> RES; others ITM */
export const prefixOf = (category?: string | null) => (Object.values(KIND_CATEGORY).find((k) => k.category.toLowerCase() === String(category || '').trim().toLowerCase()) || KIND_CATEGORY.other).prefix;

/** The next free code of the category's tidy series: CAP-0001, CAP-0002 ... (odd old codes such as RES-736569 do not move it) */
export async function nextCategoryCode(tx: any, tenantId: string, category?: string | null): Promise<string> {
  const prefix = prefixOf(category);
  const used = await tx.sku.findMany({ where: { tenantId, skuCode: { startsWith: `${prefix}-`, mode: 'insensitive' } }, select: { skuCode: true } });
  let n = used.reduce((m: number, s: any) => Math.max(m, Number(new RegExp(`^${prefix}-(\\d{4})$`, 'i').exec(s.skuCode)?.[1] || 0)), 0) + 1;
  for (;;) {
    const skuCode = `${prefix}-${String(n++).padStart(4, '0')}`;
    if (!(await tx.sku.findFirst({ where: { tenantId, skuCode: { equals: skuCode, mode: 'insensitive' } }, select: { id: true } }))) return skuCode;
  }
}
