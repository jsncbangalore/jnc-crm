/**
 * Purchase bill arithmetic for the form preview. The API recalculates and stores its own figures
 * (apps/api/src/inventory/bill-calculator.ts): change both together.
 */
import { GST_STATE_CODE_BY_NAME } from './taxValidation';

export const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100 || 0;

export const inr = (n: number) =>
  `${Number(n) < 0 ? '-' : ''}₹${Math.abs(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface BillLineNumbers {
  quantity: number;
  unitPrice: number;
  discountPct: number;
  taxRate: number;
}

export function lineAmounts(l: BillLineNumbers) {
  const subtotal = round2(l.quantity * l.unitPrice * (1 - l.discountPct / 100));
  const tax = round2((subtotal * l.taxRate) / 100);
  return { subtotal, tax, total: round2(subtotal + tax) };
}

export function billTotals(lines: BillLineNumbers[], interState: boolean, otherCharges: number, roundOff: number) {
  let subtotal = 0;
  let tax = 0;
  let cgst = 0;
  for (const l of lines) {
    const a = lineAmounts(l);
    subtotal += a.subtotal;
    tax += a.tax;
    if (!interState) cgst += round2(a.tax / 2);
  }
  const before = round2(subtotal + tax + otherCharges);
  return {
    subtotal: round2(subtotal),
    tax: round2(tax),
    cgst: round2(cgst),
    sgst: interState ? 0 : round2(tax - cgst),
    igst: interState ? round2(tax) : 0,
    beforeRoundOff: before,
    total: round2(before + roundOff),
  };
}

type GstParty = { gstin?: string | null; state?: string | null } | null | undefined;

const stateCode = (p: GstParty) => {
  const code = /^\d{2}/.exec((p?.gstin || '').trim())?.[0] || GST_STATE_CODE_BY_NAME[(p?.state || '').trim().toLowerCase()] || '';
  return code === '25' ? '26' : code;
};

export function isInterState(company: GstParty, supplier: GstParty): boolean {
  const a = stateCode(company);
  const b = stateCode(supplier);
  return Boolean(a && b && a !== b);
}

/** Today in the user's own time zone, as YYYY-MM-DD. */
export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export type BillState = 'draft' | 'cancelled' | 'paid' | 'overdue' | 'partial' | 'unpaid';

export const dueDay = (b: any): string | null => (b?.dueDate ? String(b.dueDate).slice(0, 10) : null);
export const billDay = (b: any): string =>
  String(b?.invoiceDateReal || b?.invoiceDate || b?.createdAt || '').slice(0, 10);

export function billState(b: any, today = todayLocal()): BillState {
  if (b.status === 'draft' || b.status === 'cancelled') return b.status;
  if (b.paymentStatus === 'paid') return 'paid';
  const due = dueDay(b);
  if (due && due < today) return 'overdue';
  return b.paidAmount > 0 ? 'partial' : 'unpaid';
}

export const BILL_STATE_LABEL: Record<BillState, string> = {
  draft: 'Draft',
  cancelled: 'Cancelled',
  paid: 'Paid',
  overdue: 'Overdue',
  partial: 'Part paid',
  unpaid: 'To pay',
};

/** What the server said, in its own words, or a plain fallback. */
export function serverMessage(err: any, fallback: string): string {
  const data = err?.response?.data;
  if (!err?.response) return 'Could not reach the server. Check your internet and try again.';
  const fields = Array.isArray(data?.fieldErrors) ? data.fieldErrors.map((f: any) => f?.message).filter(Boolean) : [];
  if (fields.length) return fields.join(' ');
  const m = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
  return typeof m === 'string' && m ? m : fallback;
}
