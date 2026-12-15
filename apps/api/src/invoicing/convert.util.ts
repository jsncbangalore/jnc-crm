/** Which document can become which, and how much of it is still left. */
export type Target = 'tax_invoice' | 'sez_invoice' | 'delivery_challan' | 'credit_note';
/** A tax invoice and an SEZ invoice both bill the goods; a challan sends them; a credit note takes them back */
export type Group = 'billed' | 'sent' | 'credited';

export const groupOf = (docType: string): Group | null =>
  docType === 'tax_invoice' || docType === 'sez_invoice' ? 'billed' : docType === 'delivery_challan' ? 'sent' : docType === 'credit_note' ? 'credited' : null;

export const TARGETS: Record<string, Target[]> = {
  proforma_invoice: ['tax_invoice', 'sez_invoice', 'delivery_challan'],
  delivery_challan: ['tax_invoice', 'sez_invoice'],
  tax_invoice: ['delivery_challan', 'credit_note'],
  sez_invoice: ['delivery_challan', 'credit_note'],
};

export interface DocLine {
  skuId?: string | null;
  description: string;
  quantity: number;
  sourceKey?: string | null;
}
export interface Doc {
  id: string;
  docType: string;
  isVoided: boolean;
  lines: DocLine[];
}

/** The same item on two documents has the same key, also after its other details were changed */
export const keyOf = (l: DocLine) => (l.skuId ? `sku:${l.skuId}` : `txt:${l.description.split('\n')[0].trim().toLowerCase().replace(/\s+/g, ' ')}`);

const round = (n: number) => Math.round(n * 10000) / 10000;
const add = (map: Map<string, number>, key: string, n: number) => map.set(key, round((map.get(key) || 0) + n));

/** How much of each item was already turned into a bill, a challan or a credit note. Voided documents do not count. */
export function usedOf(source: Doc, children: Doc[], grandChildren: (Doc & { parentId: string })[] = []): Record<Group, Map<string, number>> {
  const used = { billed: new Map<string, number>(), sent: new Map<string, number>(), credited: new Map<string, number>() };
  for (const child of children) {
    const group = groupOf(child.docType);
    if (!group || child.isVoided) continue;
    for (const l of child.lines) if (l.sourceKey) add(used[group], l.sourceKey, l.quantity);
    // Proforma -> challan -> invoice: the invoice also bills the proforma
    if (group !== 'sent' || source.docType !== 'proforma_invoice') continue;
    const back = new Map(child.lines.filter((l) => l.sourceKey).map((l) => [keyOf(l), l.sourceKey!]));
    for (const g of grandChildren) {
      if (g.parentId !== child.id || g.isVoided || groupOf(g.docType) !== 'billed') continue;
      for (const l of g.lines) if (l.sourceKey && back.has(l.sourceKey)) add(used.billed, back.get(l.sourceKey)!, l.quantity);
    }
  }
  return used;
}

/** What is left of each line. The same item on two lines is filled from top to bottom. */
export function leftOf(lines: DocLine[], used: Map<string, number>): number[] {
  const rest = new Map(used);
  return lines.map((l) => {
    const taken = Math.min(l.quantity, rest.get(keyOf(l)) || 0);
    rest.set(keyOf(l), (rest.get(keyOf(l)) || 0) - taken);
    return round(l.quantity - taken);
  });
}

/** Items of which more is asked than there is left */
export function tooMuch(source: DocLine[], used: Map<string, number>, wanted: DocLine[]): string[] {
  const left = new Map<string, number>();
  for (const l of source) add(left, keyOf(l), l.quantity);
  for (const [k, n] of used) if (left.has(k)) add(left, k, -n);
  const want = new Map<string, { n: number; name: string }>();
  for (const l of wanted) if (l.sourceKey) want.set(l.sourceKey, { n: (want.get(l.sourceKey)?.n || 0) + l.quantity, name: l.description.split('\n')[0] });
  return [...want].filter(([k, w]) => left.has(k) && w.n > Math.max(0, left.get(k)!) + 1e-6).map(([, w]) => w.name);
}

/** Edited lines keep the link to the document they came from */
export function keepSource<T extends DocLine>(before: DocLine[], after: T[]): (T & { sourceKey: string | null })[] {
  const rest = [...before];
  const out = after.map((l) => {
    const at = rest.findIndex((b) => keyOf(b) === keyOf(l));
    return { ...l, sourceKey: at < 0 ? null : rest.splice(at, 1)[0].sourceKey || null, found: at >= 0 };
  });
  // One line got another name and one old line is left over: that is the same line
  const open = out.filter((l) => !l.found);
  if (open.length === 1 && rest.length === 1) open[0].sourceKey = rest[0].sourceKey || null;
  return out.map(({ found: _found, ...l }) => l as unknown as T & { sourceKey: string | null });
}
