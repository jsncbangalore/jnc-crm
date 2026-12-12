/**
 * Purchase bill arithmetic. Pure functions, no database.
 * The web form shows the same figures from apps/web/src/utils/billTotals.ts: change both together.
 */
export interface BillLineInput {
  quantity: number;
  unitPrice: number;
  discountPct?: number;
  taxRate?: number;
}

export const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100 || 0;

export function calculateBill(
  lines: BillLineInput[],
  opts: { interState: boolean; otherCharges?: number; roundOff?: number },
) {
  const computed = lines.map((l) => {
    const quantity = Number(l.quantity) || 0;
    const unitPrice = Number(l.unitPrice) || 0;
    const discountPct = Number(l.discountPct) || 0;
    // 0% is a real rate and must stay 0, never turn into a guessed 18
    const taxRate = Number(l.taxRate ?? 0) || 0;
    const subtotal = round2(quantity * unitPrice * (1 - discountPct / 100));
    const taxAmount = round2((subtotal * taxRate) / 100);
    const igst = opts.interState ? taxAmount : 0;
    const cgst = opts.interState ? 0 : round2(taxAmount / 2);
    const sgst = opts.interState ? 0 : round2(taxAmount - cgst);
    return { quantity, unitPrice, discountPct, taxRate, subtotal, cgst, sgst, igst, taxAmount, total: round2(subtotal + taxAmount) };
  });
  const sum = (k: 'subtotal' | 'cgst' | 'sgst' | 'igst' | 'taxAmount') => round2(computed.reduce((s, l) => s + l[k], 0));
  const subtotal = sum('subtotal');
  const totalTax = sum('taxAmount');
  const otherCharges = round2(opts.otherCharges || 0);
  const roundOff = round2(opts.roundOff || 0);
  const rates = Array.from(new Set(computed.map((l) => l.taxRate)));
  return {
    lines: computed,
    subtotal,
    cgst: sum('cgst'),
    sgst: sum('sgst'),
    igst: sum('igst'),
    totalTax,
    otherCharges,
    roundOff,
    grandTotal: round2(subtotal + totalTax + otherCharges + roundOff),
    // One rate on every line: that rate. Mixed rates: the effective rate, for the old single-rate views.
    taxRate: rates.length === 1 ? rates[0] : subtotal > 0 ? round2((totalTax / subtotal) * 100) : 0,
  };
}

const STATE_CODES: Record<string, string> = {
  'jammu and kashmir': '01', 'himachal pradesh': '02', punjab: '03', chandigarh: '04', uttarakhand: '05', haryana: '06',
  delhi: '07', rajasthan: '08', 'uttar pradesh': '09', bihar: '10', sikkim: '11', 'arunachal pradesh': '12', nagaland: '13',
  manipur: '14', mizoram: '15', tripura: '16', meghalaya: '17', assam: '18', 'west bengal': '19', jharkhand: '20',
  odisha: '21', chhattisgarh: '22', 'madhya pradesh': '23', gujarat: '24', 'dadra and nagar haveli and daman and diu': '26',
  'daman and diu': '26', 'dadra and nagar haveli': '26', maharashtra: '27', karnataka: '29', goa: '30', lakshadweep: '31',
  kerala: '32', 'tamil nadu': '33', puducherry: '34', 'andaman and nicobar islands': '35', telangana: '36',
  'andhra pradesh': '37', ladakh: '38',
};

type GstParty = { gstin?: string | null; state?: string | null } | null | undefined;

/** GST state code from the GSTIN's first two digits, else from the state name, else ''. */
export function gstStateCode(party: GstParty): string {
  const fromGstin = /^\d{2}/.exec((party?.gstin || '').trim())?.[0];
  const code = fromGstin || STATE_CODES[(party?.state || '').trim().toLowerCase()] || '';
  return code === '25' ? '26' : code;
}

/** IGST applies when both states are known and differ. Unknown state: treated as the same state. */
export function isInterState(company: GstParty, supplier: GstParty): boolean {
  const a = gstStateCode(company);
  const b = gstStateCode(supplier);
  return Boolean(a && b && a !== b);
}
