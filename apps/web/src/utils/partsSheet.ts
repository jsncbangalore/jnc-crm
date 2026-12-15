/** Reads a list as people have it (SL.NO, COMP NAME, Value...) and turns each row into an item name and a quantity. */

export interface SheetColumns {
  /** Row of the headings, or -1 when the sheet has none */
  head: number;
  labels: string[];
  /** Column numbers, -1 = not in the sheet */
  name: number;
  detail: number;
  quantity: number;
  unit: number;
}
export interface SheetRow {
  name: string;
  category: string;
  quantity: string;
  unit: string;
}

type Kind = 'serial' | 'name' | 'detail' | 'quantity' | 'unit' | 'other';
const WORDS: Record<Exclude<Kind, 'other'>, string[]> = {
  serial: ['sl', 'slno', 'sno', 'sr', 'srno', 'serial', 'serialno', 'no', 'sino'],
  name: ['compname', 'componentname', 'component', 'components', 'comp', 'item', 'items', 'itemname', 'name', 'partname', 'part', 'parts', 'material', 'materials', 'materialname', 'product', 'productname', 'medicine', 'medicinename', 'drug', 'drugname', 'particulars', 'goods'],
  detail: ['value', 'partvalue', 'spec', 'specs', 'specification', 'rating', 'size', 'description', 'details', 'type', 'model', 'strength', 'partnumber', 'partno'],
  quantity: ['quantity', 'qty', 'nos', 'count', 'stock', 'instock', 'qtyperboard', 'qtyperunit', 'quantityforproduct', 'required', 'needed', 'available', 'balance'],
  unit: ['unit', 'units', 'uom'],
};
const kindOf = (cell: unknown): Kind => {
  const h = String(cell ?? '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z]/g, '');
  return (Object.keys(WORDS) as (keyof typeof WORDS)[]).find((k) => WORDS[k].includes(h)) || 'other';
};
const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const isNumber = (v: string) => /^[\d,]+(\.\d+)?$/.test(v);

/** Rows copied from Excel come with a tab between the cells */
export function cellsFromText(pasted: string): string[][] {
  return pasted
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => (l.includes('\t') ? l.split('\t') : l.includes(',') && !l.includes('  ') ? l.split(',') : l.trim().split(/ {2,}/)).map((c) => text(c.replace(/^"(.*)"$/, '$1'))));
}

export async function cellsFromFile(file: File): Promise<string[][]> {
  const XLSX = await import('xlsx');
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  for (const name of book.SheetNames) {
    const cells = (XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: false }) as unknown[][]).map((r) => r.map(text)).filter((r) => r.some(Boolean));
    if (cells.length) return cells;
  }
  return [];
}

/** Which column is what. Headings decide; without headings the look of the columns does. */
export function findColumns(cells: string[][]): SheetColumns {
  const wide = Math.max(0, ...cells.map((r) => r.length));
  const head = cells.slice(0, 15).findIndex((r) => {
    const kinds = r.map(kindOf).filter((k) => k !== 'other');
    return kinds.includes('name') || new Set(kinds).size > 1;
  });
  const none: SheetColumns = { head, labels: Array.from({ length: wide }, (_, i) => (head >= 0 && cells[head][i]) || `Column ${i + 1}`), name: -1, detail: -1, quantity: -1, unit: -1 };
  if (head >= 0) {
    const kinds = Array.from({ length: wide }, (_, i) => kindOf(cells[head][i]));
    const found = { ...none, name: kinds.indexOf('name'), detail: kinds.indexOf('detail'), quantity: kinds.indexOf('quantity'), unit: kinds.indexOf('unit') };
    // "Value" alone, or a heading nobody knows: the first column that is not a serial number is the name
    if (found.name < 0) {
      const other = kinds.indexOf('other');
      found.name = other >= 0 ? other : found.detail;
      if (found.name === found.detail) found.detail = -1;
    }
    return found;
  }
  const column = (i: number) => cells.map((r) => r[i] || '').filter(Boolean);
  const serial = wide > 1 && column(0).every((v, n) => v.replace(/\.$/, '') === String(n + 1));
  const left = Array.from({ length: wide }, (_, i) => i).filter((i) => !(serial && i === 0) && column(i).length);
  const [name = -1, second = -1, third = -1] = left;
  const numbers = (i: number) => i >= 0 && column(i).every(isNumber);
  if (second >= 0 && third < 0 && numbers(second)) return { ...none, name, quantity: second };
  return { ...none, name, detail: second, quantity: numbers(third) ? third : -1 };
}

const FULL: Record<string, string> = { RES: 'Resistor', CAP: 'Capacitor' };
/** "POWER TRANSISTOR" -> "Power Transistor", "IC U1" stays as it is */
const readable = (s: string) => s.split(' ').map((w) => FULL[w.replace(/\.$/, '').toUpperCase()] || (/^[A-Z]{4,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' ');

export function rowsFrom(cells: string[][], c: SheetColumns): SheetRow[] {
  const rows: SheetRow[] = [];
  let above = '';
  for (const r of cells.slice(c.head + 1)) {
    const at = (i: number) => (i >= 0 ? text(r[i]) : '');
    const detail = at(c.detail);
    // A name written once for several rows (joined cells) counts for the rows below it
    const own = at(c.name) || (detail ? above : '');
    if (!own) continue;
    above = own;
    if (/^(grand )?total$/i.test(own)) continue;
    const first = readable(own);
    const name = detail && !detail.toLowerCase().startsWith(own.toLowerCase()) ? `${first} ${detail}` : detail || first;
    const quantity = at(c.quantity).replace(/,/g, '');
    rows.push({
      name: name.slice(0, 150),
      category: detail ? first.replace(/ [A-Z]{1,2}\d+$/, '').slice(0, 100) : '',
      quantity: /^\d+(\.\d+)?/.exec(quantity)?.[0] ?? quantity,
      unit: at(c.unit).slice(0, 20),
    });
  }
  return rows;
}

/** "IC U1 14pin ICBase +NE556N" -> two items */
export function splitName(name: string): [string, string] | null {
  const at = name.indexOf('+', 1);
  const [a, b] = [name.slice(0, at).trim(), name.slice(at + 1).trim()];
  return at > 0 && a.length > 1 && b.length > 1 ? [a, b] : null;
}
