/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { BRAND_CONFIG } from '../common/brand';

export interface CompanyInvoiceProfile {
  companyName: string;
  tradingName: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  phone: string;
  email: string;
  website: string;
  gstin: string;
  msmeUdyamNo: string;
  lutBondNo: string;
  lutValidity: string;
  bankDetails: {
    accountHolderName: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    branch: string;
  };
}

export interface TaxBreakdown {
  taxableAmount: number;
  isInterState: boolean;
  isSez: boolean;
  sezType?: 'lut' | 'igst';
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTax: number;
  grandTotal: number;
  roundOff: number;
}

/**
 * Computes 100% accurate CGST + SGST vs IGST vs SEZ/LUT based on customer delivery state and SEZ flag.
 * For an SEZ customer, charges IGST (or zero rate under LUT with legal wording), NEVER CGST+SGST.
 */
export function calculateGst(
  taxableAmount: number,
  customerState: string = 'Karnataka',
  taxRatePercent: number = 18,
  isSez: boolean = false,
  sezType: 'lut' | 'igst' = 'lut',
): TaxBreakdown {
  const normState = (customerState || '').trim().toLowerCase();
  const isInterState = normState !== 'karnataka' && normState !== 'ka' && normState !== '29';

  // If SEZ:
  if (isSez) {
    if (sezType === 'igst') {
      // SEZ on payment of IGST (Rule 96 of CGST Rules): charge IGST directly, NEVER CGST+SGST
      const igstAmount = Number(((taxableAmount * taxRatePercent) / 100).toFixed(2));
      const rawTotal = taxableAmount + igstAmount;
      const rounded = Math.round(rawTotal);
      const roundOff = Number((rounded - rawTotal).toFixed(2));
      return {
        taxableAmount,
        isInterState: true,
        isSez: true,
        sezType: 'igst',
        cgstRate: 0,
        cgstAmount: 0,
        sgstRate: 0,
        sgstAmount: 0,
        igstRate: taxRatePercent,
        igstAmount,
        totalTax: igstAmount,
        grandTotal: rawTotal,
        roundOff,
      };
    } else {
      // SEZ zero-rated under LUT/Bond without payment of IGST (Rule 96A)
      const theoreticalIgst = (taxableAmount * taxRatePercent) / 100;
      return {
        taxableAmount,
        isInterState: true,
        isSez: true,
        sezType: 'lut',
        cgstRate: 0,
        cgstAmount: 0,
        sgstRate: 0,
        sgstAmount: 0,
        igstRate: taxRatePercent,
        igstAmount: theoreticalIgst, // Recorded for statutory SEZ summary table
        totalTax: 0, // Zero billed under LUT
        grandTotal: taxableAmount,
        roundOff: 0,
      };
    }
  }

  if (isInterState) {
    const igstAmount = Number(((taxableAmount * taxRatePercent) / 100).toFixed(2));
    const rawTotal = taxableAmount + igstAmount;
    const rounded = Math.round(rawTotal);
    const roundOff = Number((rounded - rawTotal).toFixed(2));

    return {
      taxableAmount,
      isInterState: true,
      isSez: false,
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: taxRatePercent,
      igstAmount,
      totalTax: igstAmount,
      grandTotal: rawTotal,
      roundOff,
    };
  }

  // Intra-state (Karnataka): 50% CGST + 50% SGST
  const splitRate = taxRatePercent / 2;
  const cgstAmount = Number(((taxableAmount * splitRate) / 100).toFixed(2));
  const sgstAmount = Number(((taxableAmount * splitRate) / 100).toFixed(2));
  const totalTax = Number((cgstAmount + sgstAmount).toFixed(2));
  const rawTotal = taxableAmount + totalTax;
  const rounded = Math.round(rawTotal);
  const roundOff = Number((rounded - rawTotal).toFixed(2));

  return {
    taxableAmount,
    isInterState: false,
    isSez: false,
    cgstRate: splitRate,
    cgstAmount,
    sgstRate: splitRate,
    sgstAmount,
    igstRate: 0,
    igstAmount: 0,
    totalTax,
    grandTotal: rawTotal,
    roundOff,
  };
}

/** Invoice totals are rounded to the nearest rupee (as on the printed invoice). Round-off = total − (taxable + tax). */
export function roundInvoiceTotal(rawTotal: number): number {
  return Math.round(Number((Number(rawTotal) || 0).toFixed(2)));
}

/** Round-off of a saved invoice, derived from its stored figures (no DB column needed). */
export function deriveInvoiceRoundOff(inv: {
  totalAmount?: number | null; subtotal?: number | null; cgstAmount?: number | null;
  sgstAmount?: number | null; igstAmount?: number | null; isSez?: boolean | null; docType?: string | null;
}): number {
  if (!inv || inv.docType === 'delivery_challan') return 0;
  const tax = inv.isSez ? 0 : (Number(inv.cgstAmount) || 0) + (Number(inv.sgstAmount) || 0) + (Number(inv.igstAmount) || 0);
  const diff = Number(((Number(inv.totalAmount) || 0) - ((Number(inv.subtotal) || 0) + tax)).toFixed(2));
  return Math.abs(diff) < 0.995 ? diff : 0; // anything bigger isn't rounding
}

/** GST grouped by rate from an invoice's lines: [[rate, { igst, cgst, sgst }], …] highest rate first. */
export function groupInvoiceTaxByRate(lines: any[]): Array<[number, { igst: number; cgst: number; sgst: number }]> {
  const m = new Map<number, { igst: number; cgst: number; sgst: number }>();
  for (const l of lines || []) {
    const rate = Number(l.taxRate ?? (Number(l.igstRate) || Number(l.cgstRate) * 2 || 0)) || 0;
    if (rate <= 0) continue;
    const g = m.get(rate) || { igst: 0, cgst: 0, sgst: 0 };
    g.igst += Number(l.igstAmount) || 0;
    g.cgst += Number(l.cgstAmount) || 0;
    g.sgst += Number(l.sgstAmount) || 0;
    m.set(rate, g);
  }
  return [...m.entries()].sort((a, b) => b[0] - a[0]);
}

/**
 * Indian Currency Number to Words Converter (Lakhs, Crores, Thousands, Paise)
 */
export function numberToIndianWords(amount: number): string {
  if (!amount || isNaN(amount)) return 'Indian Rupees Zero Only';

  const single = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertChunk = (n: number): string => {
    let str = '';
    if (n >= 100) {
      str += single[Math.floor(n / 100)] + ' Hundred ';
      n %= 100;
    }
    if (n >= 20) {
      str += tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + single[n % 10] : '') + ' ';
    } else if (n > 0) {
      str += single[n] + ' ';
    }
    return str;
  };

  const integerPart = Math.floor(Math.abs(amount));
  const decimalPart = Math.round((Math.abs(amount) - integerPart) * 100);

  const crore = Math.floor(integerPart / 10000000);
  let remainder = integerPart % 10000000;
  const lakh = Math.floor(remainder / 100000);
  remainder = remainder % 100000;
  const thousand = Math.floor(remainder / 1000);
  const hundreds = remainder % 1000;

  let words = '';
  if (crore > 0) words += convertChunk(crore) + 'Crore ';
  if (lakh > 0) words += convertChunk(lakh) + 'Lakh ';
  if (thousand > 0) words += convertChunk(thousand) + 'Thousand ';
  if (hundreds > 0) words += convertChunk(hundreds);

  words = words.trim();
  if (!words) words = 'Zero';

  words = words.charAt(0).toUpperCase() + words.slice(1);

  if (decimalPart > 0) {
    words += ' and ' + convertChunk(decimalPart).trim() + ' Paise';
  }
  return 'Indian Rupees ' + words + ' Only';
}
