/** Turns saved papers into "what was typed before", so a form can fill itself. Newest first wins; older ones fill the gaps. */
export interface SavedPaper {
  at: Date;
  customerId?: string | null;
  name?: string | null;
  company?: string | null;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  state?: string | null;
  city?: string | null;
  billingAddress?: string | null;
  deliveryAddress?: string | null;
  paymentTerms?: string | null;
  terms?: string | null;
}
const DETAILS = ['company', 'phone', 'email', 'gstin', 'state', 'city', 'billingAddress', 'deliveryAddress', 'paymentTerms', 'terms'] as const;
export type RememberedCustomer = { id: string | null; name: string } & Partial<Record<(typeof DETAILS)[number], string>>;

export const plainName = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Forms save "Karnataka, India" when no address was given: that is not worth remembering */
const isFiller = (address: string, state?: string | null) => plainName(address) === plainName(`${state || 'Karnataka'}, India`);

export function customersFrom(papers: SavedPaper[], companies: { id: string; name: string; deleted: boolean }[], max = 3000): RememberedCustomer[] {
  const byId = new Map(companies.map((c) => [c.id, c]));
  const byName = new Map<string, typeof companies>();
  for (const c of companies) byName.set(plainName(c.name), [...(byName.get(plainName(c.name)) || []), c]);
  const found = new Map<string, RememberedCustomer>();
  for (const p of [...papers].sort((a, b) => b.at.getTime() - a.at.getTime())) {
    const name = String(p.name || '').trim();
    if (!name) continue;
    const same = byName.get(plainName(name)) || [];
    const company = (p.customerId && byId.get(p.customerId)) || (same.length === 1 ? same[0] : undefined);
    if (company?.deleted) continue; // archived on purpose
    // Two people can have one name: without an account, only the same name with the same phone is the same person
    const key = company ? company.id : `${plainName(name)}|${String(p.phone || '').replace(/\D/g, '').slice(-10)}`;
    let c = found.get(key);
    if (!c) {
      if (found.size >= max) continue;
      found.set(key, (c = { id: company?.id || null, name: company?.name || name }));
    }
    for (const k of DETAILS) {
      const value = String(p[k] || '').trim();
      if (!value || c[k]) continue;
      if ((k === 'billingAddress' || k === 'deliveryAddress') && isFiller(value, p.state)) continue;
      if (k === 'phone' && !/[1-9]\d{5}/.test(value.replace(/\D/g, ''))) continue;
      c[k] = value;
    }
  }
  return [...found.values()];
}

export interface SavedLine {
  description?: string | null;
  hsnCode?: string | null;
  unit?: string | null;
  unitPrice?: number | null;
  taxRate?: number | null;
}

/** Items typed by hand, newest first. `inventory` holds the names that are in the inventory: those come from there. */
export function itemsFrom(lines: SavedLine[], inventory: Set<string>, max = 1000) {
  const found = new Map<string, { name: string; description: string; hsnCode: string; unit: string; unitPrice: number; taxRate: number }>();
  for (const l of lines) {
    const description = String(l.description || '').replace(/ \(Exempt \/ Nil rated\)$/, '').trim();
    const name = description.split('\n')[0].trim();
    const key = plainName(name);
    if (!key || inventory.has(key) || found.has(key)) continue;
    if (found.size >= max) break;
    found.set(key, { name, description, hsnCode: l.hsnCode && l.hsnCode !== '-' ? l.hsnCode : '', unit: l.unit || 'Nos', unitPrice: Number(l.unitPrice) || 0, taxRate: Number(l.taxRate ?? 18) });
  }
  return [...found.values()];
}

/** Couriers used before. When the link held the tracking number, {awb} marks its place so the next link can be made. */
export function couriersFrom(rows: { courierName: string; trackingNumber: string; trackingUrl?: string | null }[]) {
  const found = new Map<string, { name: string; link: string }>();
  for (const r of rows) {
    const key = plainName(r.courierName);
    if (!key) continue;
    const number = (r.trackingNumber || '').trim();
    const link = r.trackingUrl && number.length >= 5 && r.trackingUrl.includes(number) ? r.trackingUrl.split(number).join('{awb}') : '';
    const there = found.get(key);
    if (!there) found.set(key, { name: r.courierName.trim(), link });
    else if (!there.link) there.link = link;
  }
  return [...found.values()];
}

/** Different texts, newest first */
export const textsFrom = (texts: (string | null | undefined)[], max = 15) => {
  const found = new Map<string, string>();
  for (const t of texts) if (String(t || '').trim() && !found.has(plainName(t))) found.set(plainName(t), String(t).trim());
  return [...found.values()].slice(0, max);
};
