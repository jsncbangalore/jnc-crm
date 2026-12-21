/**
 * Reads a parts list as people have it: a BOM (Item | Qty | Reference | Part Value | Package | Remark) or a buying
 * list (SL.NO | COMP NAME | Value | QTY | Total Qty). The serial-number column is never taken for the name.
 */
export interface BomRow { reference?: string; name?: string; value?: string; package?: string; remark?: string; quantity?: number }
export interface BomRead { rows: BomRow[]; columns: string[]; boards: number | null; head: number }

type Col = 'reference' | 'name' | 'value' | 'package' | 'remark' | 'quantity' | 'total' | 'serial';
const WORDS: Record<Col, string[]> = {
  serial: ['item', 'sl', 'slno', 'sno', 'sr', 'srno', 'serial', 'no', 'sino', 'line', '#'],
  reference: ['reference', 'references', 'ref', 'refs', 'designator', 'designators', 'refdes', 'location', 'position'],
  name: ['compname', 'componentname', 'component', 'components', 'comp', 'itemname', 'name', 'partname', 'description', 'material', 'type'],
  value: ['value', 'partvalue', 'partnumber', 'partno', 'mpn', 'manufacturerpartnumber', 'spec', 'specification', 'rating', 'model'],
  package: ['package', 'footprint', 'case', 'packagecase', 'size'],
  remark: ['remark', 'remarks', 'note', 'notes', 'comment', 'comments', 'fitted', 'dnp'],
  quantity: ['qty', 'quantity', 'qtyperboard', 'qtyperunit', 'quantityperboard', 'nos', 'count', 'perboard'],
  total: ['totalqty', 'totalquantity', 'total', 'qtytotal', 'requiredqty'],
};
const colOf = (cell: string): Col | null => {
  const h = cell.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z#]/g, '');
  return (Object.keys(WORDS) as Col[]).find((k) => WORDS[k].includes(h)) || null;
};
const num = (v: string) => { const n = Number(String(v).replace(/,/g, '').trim()); return Number.isFinite(n) && String(v).trim() !== '' ? n : null; };

export function readBom(cells: string[][]): BomRead {
  const head = cells.slice(0, 20).findIndex((r) => r.map(colOf).filter((k) => k && k !== 'serial').length >= 2);
  if (head < 0) {
    // no headings: one part per row, the first number is the quantity
    return { head, columns: [], boards: null, rows: cells.map((r) => ({ value: r.filter((c) => num(c) === null).join(' ').trim(), quantity: num(r.find((c) => num(c) !== null) || '') ?? undefined })).filter((r) => r.value) };
  }
  const labels = cells[head];
  const at: Partial<Record<Col, number>> = {};
  labels.forEach((l, i) => { const k = colOf(l); if (k && at[k] === undefined) at[k] = i; });
  const get = (r: string[], k: Col) => (at[k] === undefined ? '' : String(r[at[k]!] ?? '').trim());
  const rows: BomRow[] = [];
  const ratios: number[] = [];
  let lastRow: BomRow | null = null;
  for (const r of cells.slice(head + 1)) {
    if (!r.some((c) => String(c).trim())) continue;
    const reference = get(r, 'reference'), name = get(r, 'name'), value = get(r, 'value'), pack = get(r, 'package'), remark = get(r, 'remark');
    const q = num(get(r, 'quantity')), t = num(get(r, 'total'));
    // a reference that runs over two rows (R1,R4,... / R16,R17,...) belongs to the row above
    if (!value && !name && !pack && reference && lastRow && q === null) { lastRow.reference = `${lastRow.reference || ''},${reference}`.replace(/,,+/g, ','); continue; }
    if (!value && !name) continue;
    if (q && t) ratios.push(t / q);
    const row: BomRow = { reference: reference || undefined, name: name || undefined, value: value || undefined, package: pack || undefined, remark: remark || undefined, quantity: q ?? (t ?? undefined) };
    rows.push(row);
    lastRow = row;
  }
  // "QTY" per board and "Total Qty" for all boards: how many boards (450 when most rows say so)
  const most = ratios.length ? ratios.sort((a, b) => ratios.filter((x) => x === b).length - ratios.filter((x) => x === a).length)[0] : null;
  return { head, columns: labels, boards: most && Number.isInteger(most) && most > 1 ? most : null, rows };
}
