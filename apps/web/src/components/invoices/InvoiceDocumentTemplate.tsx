/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Invoice, CompanyInvoiceProfile, SignatorySettings, DocumentType } from '../../types';
import { BRAND_CONFIG } from '../../config/brand';
import { resolveFileUrl } from '../../services/api';
import { format } from 'date-fns';

export interface InvoiceDocumentTemplateProps {
  invoice: Invoice;
  profile?: CompanyInvoiceProfile | null;
  signatoryConfig?: SignatorySettings | null;
  activeTemplate: DocumentType;
  invoiceLogo?: string;
  copyLabel?: string;
  paperSize?: 'A4' | 'A5';
  showLogoNotice?: boolean;
  onLogoNoticeClick?: () => void;
  // Print configuration toggles (all default to true)
  includeHeader?: boolean;
  includeDeliveryAddress?: boolean;
  includeBankDetails?: boolean;
  includeTerms?: boolean;
  includeSignatory?: boolean;
}

// ─── Indian GST State Codes ──────────────────────────────────────────────
export const STATE_TO_CODE_MAP: Record<string, string> = {
  'jammu and kashmir': '01',
  'himachal pradesh': '02',
  'punjab': '03',
  'chandigarh': '04',
  'uttarakhand': '05',
  'haryana': '06',
  'delhi': '07',
  'rajasthan': '08',
  'uttar pradesh': '09',
  'bihar': '10',
  'sikkim': '11',
  'arunachal pradesh': '12',
  'nagaland': '13',
  'manipur': '14',
  'mizoram': '15',
  'tripura': '16',
  'meghalaya': '17',
  'assam': '18',
  'west bengal': '19',
  'jharkhand': '20',
  'odisha': '21',
  'chhattisgarh': '22',
  'madhya pradesh': '23',
  'gujarat': '24',
  'daman and diu': '25',
  'dadra and nagar haveli': '26',
  'maharashtra': '27',
  'andhra pradesh': '37',
  'karnataka': '29',
  'goa': '30',
  'lakshadweep': '31',
  'kerala': '32',
  'tamil nadu': '33',
  'puducherry': '34',
  'andaman and nicobar islands': '35',
  'telangana': '36',
  'ladakh': '38',
  'other territory': '97',
  'centre jurisdiction': '99',
};

export function getIndianStateCode(stateName?: string, gstin?: string): string {
  if (gstin && gstin.trim().length >= 2 && /^\d{2}/.test(gstin.trim())) {
    return gstin.trim().slice(0, 2);
  }
  if (!stateName) return '29';
  const norm = stateName.trim().toLowerCase();
  return STATE_TO_CODE_MAP[norm] || (norm === 'ka' ? '29' : '');
}

// ─── Indian Currency Number to Words Converter ─────────────────────────────
export function numberToIndianWords(amount: number): string {
  const num = Number(amount);
  if (!num || isNaN(num) || num <= 0) return '';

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

  const integerPart = Math.floor(Math.abs(num));
  const decimalPart = Math.round((Math.abs(num) - integerPart) * 100);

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

export const formatDateDMY = (dateStr?: string) => {
  if (!dateStr) return '-';
  try {
    return format(new Date(dateStr), 'dd-MM-yyyy');
  } catch {
    return dateStr;
  }
};

export default function InvoiceDocumentTemplate({
  invoice,
  profile,
  signatoryConfig,
  activeTemplate,
  invoiceLogo,
  copyLabel,
  paperSize = 'A4',
  showLogoNotice = true,
  onLogoNoticeClick,
  includeHeader = true,
  includeDeliveryAddress = true,
  includeBankDetails = true,
  includeTerms = true,
  includeSignatory = true,
}: InvoiceDocumentTemplateProps) {
  const isCreditNote = activeTemplate === 'credit_note';
  const isPO = activeTemplate === 'purchase_order';
  const isDC = activeTemplate === 'delivery_challan';
  const isProforma = activeTemplate === 'proforma_invoice';
  const isSEZ = (activeTemplate === 'sez_invoice' || !!invoice.isSez) && !isCreditNote && !isPO && !isDC && !isProforma;

  // IGST vs CGST+SGST: follow what the document actually charged; compare states only when it charged no tax
  const isInterState = (() => {
    if (Number(invoice.igstAmount) > 0) return true;
    if (Number(invoice.cgstAmount) > 0 || Number(invoice.sgstAmount) > 0) return false;
    const code = (state?: string | null, gstin?: string | null) =>
      (state ? STATE_TO_CODE_MAP[state.trim().toLowerCase()] : '') || ((gstin || '').trim().slice(0, 2).match(/^\d\d$/) ? (gstin || '').trim().slice(0, 2) : '');
    const own = code(profile?.state, profile?.gstin);
    const other = code(invoice.customerState, invoice.customerGstin);
    return own && other ? own !== other : false;
  })();

  const effectiveSignatory = signatoryConfig || invoice.signatorySettings;
  const effectiveCompanyName = effectiveSignatory?.companyName || profile?.companyName || BRAND_CONFIG.displayName;

  // Resolve document logo
  const isProductLogoUrl = (url?: string | null) => {
    if (!url || typeof url !== 'string') return true;
    const lower = url.trim().toLowerCase();
    return lower === '/logo.png' || lower === 'logo.png' || lower.endsWith('/logo.png') || lower.includes('default-logo');
  };

  const rawCandidate =
    invoiceLogo && typeof invoiceLogo === 'string' && invoiceLogo.trim() !== '' && !isProductLogoUrl(invoiceLogo)
      ? invoiceLogo
      : profile?.logoUrl && typeof profile.logoUrl === 'string' && profile.logoUrl.trim() !== '' && !isProductLogoUrl(profile.logoUrl)
      ? profile.logoUrl
      : '';

  const resolvedLogo = rawCandidate ? (resolveFileUrl(rawCandidate) || '') : '';

  const [logoFailed, setLogoFailed] = React.useState(false);

  const lines = invoice.lines || [];
  const computedLineSum = lines.reduce((acc, l) => acc + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
  const totalQty = lines.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);
  const effectiveSubtotal = (invoice.subtotal && invoice.subtotal > 0) ? invoice.subtotal : computedLineSum;

  const effectiveTotal = isDC
    ? effectiveSubtotal
    : isSEZ
    ? effectiveSubtotal
    : (invoice.totalAmount && invoice.totalAmount > 0
        ? invoice.totalAmount
        : (effectiveSubtotal + (invoice.igstAmount || 0) + (invoice.cgstAmount || 0) + (invoice.sgstAmount || 0)));

  // BUG-10: the printed Total is rounded to the rupee, so show an explicit Round-off line and
  // write the amount in words for that same rounded figure.
  // Saved totals are now rounded by the backend: derive the round-off from total − (taxable + tax)
  const derivedRoundOff = !isDC && invoice.totalAmount
    ? Number((Number(invoice.totalAmount) - (effectiveSubtotal + (isSEZ ? 0 : (invoice.igstAmount || 0) + (invoice.cgstAmount || 0) + (invoice.sgstAmount || 0)))).toFixed(2))
    : 0;
  const storedRoundOff = invoice.roundOff !== undefined && invoice.roundOff !== null && Number(invoice.roundOff) !== 0
    ? Number(invoice.roundOff)
    : (Math.abs(derivedRoundOff) >= 0.005 && Math.abs(derivedRoundOff) < 0.995 ? derivedRoundOff : 0);
  const hasStoredRoundOff = storedRoundOff !== 0;
  const roundedTotal = Math.round(effectiveTotal);
  const roundOffValue = hasStoredRoundOff ? storedRoundOff : Number((roundedTotal - effectiveTotal).toFixed(2));
  const showRoundOff = !isDC && roundOffValue !== 0;
  const amountInWords = numberToIndianWords(isDC ? effectiveTotal : roundedTotal);
  const advancePercent = invoice.advancePercent || 50;
  // The milestone split must add up to the printed (rounded) Total. Older proformas stored an advance
  // worked out from the unrounded total (e.g. 20,124.88 + 20,124.87 = 40,249.75 under a 40,250 Total).
  const printedTotal = isDC ? effectiveTotal : roundedTotal;
  const advanceAmount = Number(((printedTotal * advancePercent) / 100).toFixed(2));
  const balanceAfterAdvance = Number((printedTotal - advanceAmount).toFixed(2));

  // Invoices made from orders before 2026-12-03 stored "Due on Receipt (Net 30 Days)", which contradicts
  // itself. Print just the credit period in that case.
  const rawTerms = (invoice.paymentTerms || '').trim();
  const contradictoryNet = /due on receipt/i.test(rawTerms) ? rawTerms.match(/\(\s*net\s*(\d+)\s*days?\s*\)/i) : null;
  const displayPaymentTerms = contradictoryNet ? `Net ${contradictoryNet[1]} Days` : rawTerms;

  const hasAdvanceAdjusted = !isProforma && !isDC && !isCreditNote && Number(invoice.advanceAdjusted || 0) > 0;
  // BUG-06: the state name is the source of truth for the state code (Karnataka = 29). A stored code or the
  // GSTIN prefix is only used when the state name is unknown.
  const resolvedCompanyStateCode =
    (profile?.state ? STATE_TO_CODE_MAP[profile.state.trim().toLowerCase()] : '') ||
    profile?.stateCode ||
    getIndianStateCode(profile?.state, profile?.gstin);

  // BUG-11: break GST down per rate instead of one hard-coded "18%" line
  const fmtAmt = (n: number) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const taxGroups: Array<[number, { igst: number; cgst: number; sgst: number }]> = (() => {
    const m = new Map<number, { igst: number; cgst: number; sgst: number }>();
    for (const l of lines as any[]) {
      const rate =
        Number(l.taxRate ?? l.gstRate ?? (Number(l.igstRate) || Number(l.cgstRate) * 2 || 0)) || 0;
      const taxable = (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0);
      const g = m.get(rate) || { igst: 0, cgst: 0, sgst: 0 };
      g.igst += Number(l.igstAmount) || (isInterState ? (taxable * rate) / 100 : 0);
      g.cgst += Number(l.cgstAmount) || (!isInterState ? (taxable * rate) / 200 : 0);
      g.sgst += Number(l.sgstAmount) || (!isInterState ? (taxable * rate) / 200 : 0);
      m.set(rate, g);
    }
    return [...m.entries()].filter(([r]) => r > 0).sort((a, b) => b[0] - a[0]);
  })();
  const invoiceTaxTotal = isInterState
    ? Number(invoice.igstAmount || 0)
    : Number(invoice.cgstAmount || 0) + Number(invoice.sgstAmount || 0);
  const groupTaxTotal = taxGroups.reduce((s, [, g]) => s + (isInterState ? g.igst : g.cgst + g.sgst), 0);
  // Only trust the per-line breakdown when it adds up to the saved invoice tax
  const useTaxGroups = taxGroups.length > 0 && Math.abs(groupTaxTotal - invoiceTaxTotal) <= 1;
  const fallbackRate = taxGroups.length === 1 ? taxGroups[0][0] : null;

  let totalsRowCount = 1; // Sub Total row
  if (isSEZ) {
    totalsRowCount += 1;
  } else if (useTaxGroups) {
    totalsRowCount += taxGroups.length * (isInterState ? 1 : 2);
  } else if (isInterState) {
    totalsRowCount += 1;
  } else {
    totalsRowCount += 2; // CGST + SGST
  }
  if (isProforma) {
    totalsRowCount += 2; // Advance + Balance
  }
  if (showRoundOff) {
    totalsRowCount += 1; // Round off
  }
  totalsRowCount += 1; // Total
  if (hasAdvanceAdjusted) {
    totalsRowCount += 2; // Less Advance + Net Balance Due
  }


  // SEZ supply under LUT: tax is not paid, so the summary lists taxable value per HSN with nil tax
  const sezHsnRows: Array<[string, { taxable: number; rate: number }]> = (() => {
    const m = new Map<string, { taxable: number; rate: number }>();
    for (const l of lines as any[]) {
      const hsn = l.hsnCode && l.hsnCode !== '-' ? String(l.hsnCode) : '-';
      const r = m.get(hsn) || { taxable: 0, rate: Number(l.taxRate ?? l.gstRate ?? 18) || 0 };
      r.taxable += (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0);
      m.set(hsn, r);
    }
    return [...m.entries()];
  })();

  const docTitle = isDC
    ? 'DELIVERY CHALLAN'
    : isProforma
    ? 'PROFORMA INVOICE'
    : isCreditNote
    ? 'CREDIT NOTE'
    : isPO
    ? 'PURCHASE ORDER'
    : isSEZ
    ? 'TAX INVOICE'
    : 'TAX INVOICE';

  const defaultCopyLabel = isDC
    ? 'ORIGINAL FOR CONSIGNEE'
    : isProforma
    ? 'CUSTOMER COPY'
    : isCreditNote
    ? 'ORIGINAL FOR RECIPIENT'
    : isPO
    ? 'ORIGINAL FOR SUPPLIER'
    : isSEZ
    ? 'ORIGINAL FOR RECIPIENT'
    : 'ORIGINAL FOR RECIPIENT';

  const effectiveCopyLabel = copyLabel || defaultCopyLabel;
  const companyAddressText = [
    profile?.addressLine1 || profile?.address,
    profile?.addressLine2,
    (profile?.addressLine1 || profile?.address || '').toLowerCase().includes((profile?.city || '').toLowerCase()) ? '' : profile?.city,
    profile?.pincode,
  ].filter((x) => x && String(x).trim()).join(', ');

  // ─── PURCHASE ORDER (PO) TEMPLATE ─────────────────────────────────────────
  if (isPO) {
    return (
      <div id="printable-tax-invoice" className={`w-full ${paperSize === 'A5' ? 'max-w-[559px] print:w-[148mm] paper-a5 text-[9.5px]' : 'max-w-[794px] print:w-[210mm] paper-a4 text-[11px]'} mx-auto bg-white text-black font-sans leading-[1.3] shadow-2xl box-border border-2 border-black print:border-black print:shadow-none print:max-w-none p-6 flex flex-col justify-between min-h-[1050px]`}>
        <div>
          {/* Top Company Header with Logo & Details */}
          <div className="text-center space-y-1 pb-2 border-b border-black">
            {resolvedLogo && !logoFailed ? (
              <div className="flex justify-center mb-1">
                <img
                  src={resolvedLogo}
                  alt={effectiveCompanyName}
                  className="h-10 object-contain"
                  onError={() => setLogoFailed(true)}
                />
              </div>
            ) : showLogoNotice ? (
              <div className="flex justify-center mb-1.5 print:hidden" data-testid="logo-not-added-badge">
                <button
                  type="button"
                  onClick={onLogoNoticeClick}
                  className="p-1.5 max-w-sm rounded bg-amber-50 border border-amber-300 text-[10px] text-amber-900 font-medium hover:bg-amber-100 transition-colors cursor-pointer text-center"
                  title="Configure Document Logo in Company Branding Settings"
                >
                  <div className="flex items-center justify-center gap-1.5 font-bold text-amber-800 text-[10.5px]">
                    <AlertCircle size={12} className="text-amber-600 shrink-0" />
                    <span>Document Logo Not Added</span>
                  </div>
                  <p className="text-[9.5px] text-amber-700 mt-0.5 leading-tight">
                    No official document logo configured. You can proceed with viewing/printing.
                  </p>
                </button>
              </div>
            ) : null}
            <h2 className="text-sm font-bold text-black uppercase tracking-wider">
              {effectiveCompanyName}
            </h2>
            {companyAddressText && <p className="text-[10px] text-black">{companyAddressText}</p>}
            {(profile?.phone || profile?.email) && (
              <p className="text-[10px] text-black">
                {[profile?.phone ? `Contact No: ${profile.phone}` : '', profile?.email ? `E-mail: ${profile.email}` : ''].filter(Boolean).join(', ')}
              </p>
            )}
            {profile?.gstin && <p className="text-[10px] font-bold text-black">GSTIN: {profile.gstin}</p>}
          </div>

          {/* Title Bar */}
          <div className="relative text-center font-bold text-xs py-1 border-b border-black bg-gray-50 uppercase tracking-wide text-black">
            <span>Purchase Order</span>
            <span className="absolute right-3 top-1 text-[9.5px] font-semibold text-black uppercase tracking-wider bg-white px-2 py-0.5 rounded border border-black/40">
              {effectiveCopyLabel}
            </span>
          </div>

          {/* Vendor TO & PO Metadata Grid */}
          <div className="grid grid-cols-2 border-b border-black divide-x divide-black text-[10.5px]">
            <div className="p-2 space-y-0.5">
              <p className="font-bold text-black">TO</p>
              <p className="font-bold text-xs text-black">{invoice.customerName || 'Vendor Name'}</p>
              {invoice.billingAddress && (
                <p className="text-black text-[10px]">{invoice.billingAddress}</p>
              )}
              {invoice.customerGstin && (
                <p className="font-bold text-[10px] text-black">GSTIN: {invoice.customerGstin}</p>
              )}
            </div>
            <div className="p-2 space-y-1 text-right">
              <p className="font-bold text-black">Date :- <span className="font-normal">{formatDateDMY(invoice.invoiceDate)}</span></p>
              <p className="font-bold text-black">PO-No :- <span className="font-mono font-bold">{invoice.invoiceNumber}</span></p>
            </div>
          </div>

          {/* PO Items Table */}
          <table className="w-full text-[10.5px] border-collapse border-b border-black">
            <thead>
              <tr className="border-b border-black font-bold text-center bg-gray-50">
                <th className="py-1 px-1 border-r border-black w-8">Sl.No</th>
                <th className="py-1 px-2 border-r border-black text-left">Description</th>
                <th className="py-1 px-2 border-r border-black w-16">HSN/SAC</th>
                <th className="py-1 px-2 border-r border-black w-20">QTY</th>
                <th className="py-1 px-2 border-r border-black w-16 text-right">Rate</th>
                <th className="py-1 px-3 w-24 text-right">Amount (INR)</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => (
                <tr key={line.id || idx} className="border-b border-black/30 align-top">
                  <td className="py-1 px-1 text-center border-r border-black">{idx + 1}</td>
                  <td className="py-1 px-2 border-r border-black font-medium">{line.description}</td>
                  <td className="py-1 px-2 text-center font-sans tabular-nums border-r border-black text-black">{line.hsnCode && line.hsnCode !== '-' ? line.hsnCode : '-'}</td>
                  <td className="py-1 px-2 text-center border-r border-black font-semibold whitespace-nowrap text-black">{line.quantity} {line.unit || 'Nos'}</td>
                  <td className="py-1 px-2 text-right font-sans tabular-nums border-r border-black text-black">
                    {fmtAmt(line.unitPrice || 0)}
                  </td>
                  <td className="py-1 px-3 text-right font-sans tabular-nums font-semibold text-black">
                    {fmtAmt((line.quantity || 0) * (line.unitPrice || 0))}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-black font-bold">
                <td colSpan={5} className="py-1 px-3 text-right border-r border-black text-black">
                  Total
                </td>
                <td className="py-1 px-3 text-right font-sans tabular-nums font-bold text-black">
                  {fmtAmt(effectiveSubtotal || 0)}
                </td>
              </tr>
              {(isInterState
                ? [[`IGST${fallbackRate ? ` @ ${fallbackRate}%` : ''}`, Number(invoice.igstAmount || 0)]]
                : [
                    [`CGST${fallbackRate ? ` @ ${fallbackRate / 2}%` : ''}`, Number(invoice.cgstAmount || 0)],
                    [`SGST${fallbackRate ? ` @ ${fallbackRate / 2}%` : ''}`, Number(invoice.sgstAmount || 0)],
                  ]
              ).map(([label, amt]) => (
                <tr key={String(label)} className="border-t border-black font-bold">
                  <td colSpan={5} className="py-1 px-3 text-right border-r border-black text-black">{label}</td>
                  <td className="py-1 px-3 text-right font-sans tabular-nums font-bold text-black">{fmtAmt(Number(amt))}</td>
                </tr>
              ))}
              <tr className="border-t border-black font-black text-xs bg-gray-100">
                <td colSpan={5} className="py-1.5 px-3 text-right border-r border-black text-black">
                  Total Amount (INR) Inc GST
                </td>
                <td className="py-1.5 px-3 text-right font-sans tabular-nums font-black text-black">
                  {fmtAmt(effectiveTotal || 0)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* PO Amount in Words */}
          <div className="p-1.5 px-3 border-b border-black font-bold text-[10.5px] bg-white text-black">
            In Words :- <span className="font-semibold">{numberToIndianWords(effectiveTotal || 0)}</span>
          </div>

          {/* Terms and Conditions */}
          {includeTerms && (
            <div className="p-3 text-[10px] space-y-1.5">
              <p className="font-bold underline text-black">Terms and Conditions</p>
              <div className="space-y-1 text-black">
                {/* goods come to us: when no separate site is given (or it is just the vendor's address), deliver to our address */}
                <p><strong className="font-bold">1. Delivery Address : </strong>{(invoice.deliveryAddress && invoice.deliveryAddress.trim() !== (invoice.billingAddress || '').trim() ? invoice.deliveryAddress : [effectiveCompanyName, companyAddressText].filter(Boolean).join(', ')) || '-'}</p>
                <p><strong className="font-bold">2. Delivery schedule : </strong>{invoice.deliverySchedule || 'As agreed'}</p>
                <p><strong className="font-bold">3. Billing Address : </strong>{/* on a PO the stored billing address is the vendor's (shown under TO); the vendor bills us */}{[effectiveCompanyName, profile?.addressLine1 || profile?.address, profile?.addressLine2, (profile?.addressLine1 || profile?.address || '').toLowerCase().includes((profile?.city || '').toLowerCase()) ? '' : profile?.city, profile?.pincode].filter(Boolean).join(', ')}</p>
                <p><strong className="font-bold">4. Payment : </strong>{displayPaymentTerms || 'Advance'}</p>
                <p><strong className="font-bold">5. Our GSTIN : </strong>{profile?.gstin || '-'}</p>
                <p><strong className="font-bold">6. Place of Supply : </strong>{profile?.state || 'Karnataka'}</p>
              </div>
            </div>
          )}
        </div>

        {/* PO Signatory Footer */}
        {includeSignatory && (
          <div className="pt-6 flex justify-between items-end">
            <div>
              {resolvedLogo && !logoFailed ? (
                <img
                  src={resolvedLogo}
                  alt={effectiveCompanyName}
                  style={{ maxHeight: '30px', maxWidth: '140px', width: 'auto', height: 'auto', objectFit: 'contain' }}
                  className="h-6 object-contain opacity-80"
                  onError={() => setLogoFailed(true)}
                />
              ) : null}
            </div>
            <div className="text-right space-y-8">
              <p className="font-bold text-[10.5px] text-black">For {effectiveCompanyName}</p>
              <p className="font-bold text-[10px] text-black">Authorised Signatory</p>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ─── STANDARD GST / DELIVERY CHALLAN / SEZ / PROFORMA / CREDIT NOTE ──────
  return (
    <div
      id="printable-tax-invoice"
      className={`w-full ${paperSize === 'A5' ? 'max-w-[559px] print:w-[148mm] paper-a5 text-[9.5px] min-h-[740px] print:min-h-[196mm]' : 'max-w-[794px] print:w-[210mm] paper-a4 text-[11px] min-h-[1050px] print:min-h-[278mm]'} mx-auto bg-white text-black font-sans leading-[1.25] shadow-2xl box-border border-2 border-black flex flex-col print:border-black print:shadow-none print:max-w-none select-none`}
    >
      <div className="shrink-0">
        {/* ── 1. TOP DOCUMENT TITLE & STATUTORY COPY BADGE ───────────────── */}
        <div className="relative text-center font-bold text-sm tracking-wide py-1.5 border-b border-black bg-white text-black">
          <span>{docTitle}</span>
          <span className="absolute right-3 top-1 text-[10px] font-semibold text-black uppercase tracking-wider bg-gray-100 px-2 py-0.5 rounded border border-black">
            {effectiveCopyLabel}
          </span>
        </div>

        {/* ── 2. SEZ STATUTORY UNDERTAKING SUBTITLE ──────────────────────── */}
        {isSEZ && (
          <div className="text-center font-normal text-[9.5px] py-0.5 px-2 border-b border-black bg-gray-50 italic leading-tight text-black">
            (Supply meant for export/Supply to SEZ unit or SEZ developer for authorised operations under bond or letter of undertaking without payment of IGST)
          </div>
        )}

        {/* ── 3. COMPANY HEADER & INVOICE METADATA TABLE ─────────────────── */}
        {includeHeader ? (
          <table className="w-full border-collapse border-b border-black bg-white text-black">
            <tbody>
              <tr>
                {/* Left Half (50%): Company Details + Logo */}
                <td className="w-1/2 p-2 align-top border-r border-black space-y-0.5 text-[10.5px]">
                  {/* Brand Logo */}
                  {resolvedLogo && !logoFailed ? (
                    <div className="mb-1 flex items-center">
                      <img
                        src={resolvedLogo}
                        alt={effectiveCompanyName}
                        style={{ maxHeight: '38px', maxWidth: '150px', width: 'auto', height: 'auto', objectFit: 'contain', display: 'block' }}
                        className="h-8 sm:h-9 object-contain"
                        onError={() => setLogoFailed(true)}
                      />
                    </div>
                  ) : showLogoNotice ? (
                    <div className="mb-1.5 print:hidden" data-testid="logo-not-added-badge">
                      <button
                        type="button"
                        onClick={onLogoNoticeClick}
                        className="w-full text-left p-1.5 rounded bg-amber-50 border border-amber-300 text-[10px] text-amber-900 font-medium hover:bg-amber-100 transition-colors cursor-pointer block"
                        title="Configure Document Logo in Company Branding Settings"
                      >
                        <div className="flex items-center gap-1.5 font-bold text-amber-800 text-[10.5px]">
                          <AlertCircle size={12} className="text-amber-600 shrink-0" />
                          <span>Document Logo Not Added</span>
                        </div>
                        <p className="text-[9.5px] text-amber-700 mt-0.5 leading-tight">
                          No official document logo configured. You can proceed with viewing/printing.
                        </p>
                      </button>
                    </div>
                  ) : null}

                  <p className="font-bold text-xs text-black leading-tight">{effectiveCompanyName}</p>
                  {(profile?.addressLine1 || profile?.address) ? (
                    <p className="text-black font-medium leading-tight">{profile.addressLine1 || profile.address}</p>
                  ) : null}
                  {profile && (profile.city || profile.pincode || profile.addressLine2) ? (
                    <p className="text-black font-medium leading-tight">{`${profile.addressLine2 || ''} ${profile.city || ''} ${profile.pincode || ''}`.trim()}</p>
                  ) : null}
                  {profile?.gstin ? (
                    <p className="font-bold text-black leading-tight">GST IN : {profile.gstin}</p>
                  ) : null}
                  {profile?.msmeUdyamNo ? (
                    <p className="text-black font-medium leading-tight">MSME UDYAM Reg No: {profile.msmeUdyamNo}</p>
                  ) : null}
                  {(profile?.state || resolvedCompanyStateCode) ? (
                    <p className="text-black font-medium leading-tight">State Name : {profile?.state || 'Karnataka'}, Code - {resolvedCompanyStateCode || '29'}</p>
                  ) : null}
                  {profile?.email ? (
                    <p className="text-black font-medium leading-tight">Email : {profile.email}</p>
                  ) : null}
                </td>

                {/* Right Half (50%): Invoice / DC Metadata Table */}
                <td className="w-1/2 p-0 align-top text-[10.5px]">
                  <table className="w-full h-full border-collapse">
                    <tbody>
                      <tr className="border-b border-black">
                        <td className="p-1.5 w-1/2 border-r border-black text-black">
                          <span className="font-bold text-black">{isDC ? 'DC No' : isCreditNote ? 'CN No' : isProforma ? 'Proforma No' : 'Invoice No'} : </span>
                          <span className="font-mono font-bold text-black">{invoice.invoiceNumber}</span>
                        </td>
                        <td className="p-1.5 w-1/2 text-black">
                          <span className="font-bold text-black">Dated: </span>
                          <span className="font-bold text-black">{formatDateDMY(invoice.invoiceDate)}</span>
                        </td>
                      </tr>

                      <tr className="border-b border-black">
                        <td className="p-1.5 w-1/2 border-r border-black text-black">
                          <p className="font-bold text-black">{isCreditNote ? 'Original Invoice No. & Date' : 'Reference No. & Date.'}</p>
                          <p className="text-black font-semibold">{invoice.referenceNo || invoice.order?.orderNumber || '-'}</p>
                        </td>
                        <td className="p-1.5 w-1/2 text-black">
                          {isDC ? (
                            <>
                              <p className="font-bold text-black">Dispatched Through:</p>
                              <p className="font-semibold text-black">
                                {Array.isArray((invoice as any).shipments) && (invoice as any).shipments.length > 0
                                  ? (invoice as any).shipments.map((sh: any) => `${sh.courierName} · AWB ${sh.trackingNumber}`).join(', ')
                                  : '-'}
                              </p>
                            </>
                          ) : isCreditNote ? (
                            <>
                              <p className="font-bold text-black">Reason:</p>
                              <p className="font-semibold text-black">{(invoice as any).notes || 'Sales return / rate difference'}</p>
                            </>
                          ) : (
                            <>
                              <p className="font-bold text-black">Mode/ Terms of Payment:</p>
                              <p className="font-semibold text-black">{displayPaymentTerms || 'Advance'}</p>
                            </>
                          )}
                        </td>
                      </tr>

                      <tr className={(isSEZ || isCreditNote) ? 'border-b border-black' : ''}>
                        <td className="p-1.5 w-1/2 border-r border-black text-black">
                          <p className="font-bold text-black">Buyer&apos;s Order No.</p>
                          <p className="text-black font-semibold">{invoice.buyerOrderNo || invoice.order?.orderNumber || '-'}</p>
                        </td>
                        <td className="p-1.5 w-1/2 text-black">
                          <p className="font-bold text-black">Order Date: <span className="font-semibold text-black">{invoice.poDate ? formatDateDMY(invoice.poDate) : formatDateDMY(invoice.invoiceDate)}</span></p>
                        </td>
                      </tr>

                      {/* LUT / Bond Box for SEZ */}
                      {isSEZ && (
                        <tr>
                          <td colSpan={2} className="p-1.5 bg-gray-50 text-black">
                            <p className="font-bold text-black">LUT/Bond No : <span className="font-mono font-bold text-black">{invoice.lutBondNo || profile?.lutBondNo || ''}</span></p>
                            <p className="text-black font-semibold">{invoice.lutValidity || profile?.lutValidity || ''}</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <div className="p-3 border-b border-black text-center text-xs font-semibold text-slate-400 bg-gray-50 italic">
            [Header & Logo Space Omitted for Pre-Printed Stationery]
          </div>
        )}

        {/* ── 4. BILLING & DELIVERY ADDRESS BOX (PERFECT 50% - 50% SPLIT) ─── */}
        <table className="w-full border-collapse border-b border-black bg-white text-black">
          <tbody>
            <tr>
              {/* Billing Address (Left 50%) */}
              <td className="w-1/2 p-2 align-top border-r border-black space-y-0.5 text-[10.5px]">
                <p className="font-bold text-[11px] text-black">Billing Address :</p>
                <p className="font-bold text-xs text-black">{invoice.customerName}</p>
                <p className="text-black font-medium leading-tight">{invoice.billingAddress || `${invoice.customerState || 'Karnataka'}, India`}</p>
                {(
                  <p className="font-bold text-[10.5px] pt-0.5 text-black">
                    GST No: {invoice.customerGstin || (invoice.company?.gstin ? invoice.company.gstin : '-')}
                  </p>
                )}
                <p className="font-medium text-[10px] text-black">
                  Place of Supply: {invoice.placeOfSupply || invoice.customerState || profile?.state || 'Karnataka'}
                </p>
              </td>

              {/* Delivery Address (Right 50%) */}
              <td className="w-1/2 p-2 align-top space-y-0.5 text-[10.5px]">
                {includeDeliveryAddress ? (
                  <>
                    <p className="font-bold text-[11px] text-black">Delivery Address :</p>
                    <p className="font-bold text-xs text-black">{invoice.customerName}</p>
                    <p className="text-black font-medium leading-tight">{invoice.deliveryAddress || invoice.billingAddress || `${invoice.customerState || 'Karnataka'}, India`}</p>
                  </>
                ) : (
                  <p className="text-gray-400 italic text-[10px]">Delivery address hidden</p>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* ── 5. ITEMS TABLE WITH SEAMLESS CONTINUOUS 50% VERTICAL LINE ─── */}
      <div className="flex-1 flex flex-col relative bg-white text-black">
        <table className="w-full h-full flex-1 text-[11px] table-fixed border-collapse border-b border-black bg-white">
          <thead>
            <tr style={{ height: '1px' }} className="border-b border-black font-bold text-center bg-gray-100 print:bg-transparent">
                <th className="py-2 px-2 w-[5.5%] border-r border-black font-bold text-black">Sl No</th>
                <th className="py-2 px-3 text-left w-[44.5%] border-r border-black font-bold text-black">Description of Goods</th>
                <th className="py-2 px-2 w-[11%] border-r border-black font-bold text-black">HSN/ SAC</th>
                <th className="py-2 px-2 w-[6.5%] border-r border-black font-bold text-black">Unit</th>
                <th className="py-2 px-2 w-[11%] text-right border-r border-black font-bold text-black">{isDC ? 'Rate' : 'Unit Rate'}</th>
                <th className="py-2 px-2 w-[6.5%] border-r border-black font-bold text-black">Qty</th>
                <th className="py-2 px-3 w-[15%] text-right font-bold text-black">{isDC ? 'Value' : 'Amount'}</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {lines.map((line, idx) => {
                const lineTaxable = (line.quantity || 0) * (line.unitPrice || 0);
                return (
                  <tr key={line.id || idx} style={{ height: '1px' }} className="align-top bg-white">
                    <td className="py-2 px-2 text-center border-r border-black text-black">{idx + 1}</td>
                    <td className="py-2 px-3 text-left border-r border-black font-medium whitespace-pre-line leading-relaxed text-black">
                      {line.description}
                    </td>
                    <td className="py-2 px-2 text-center border-r border-black font-sans tabular-nums text-black">
                      {line.hsnCode && line.hsnCode !== '-' ? line.hsnCode : '-'}
                    </td>
                    <td className="py-2 px-2 text-center border-r border-black text-black whitespace-nowrap">{line.unit || 'Nos'}</td>
                    <td className="py-2 px-2 text-right border-r border-black font-sans tabular-nums text-black">
                      {isDC && !Number(line.unitPrice) ? '-' : fmtAmt(line.unitPrice || 0)}
                    </td>
                    <td className="py-2 px-2 text-center border-r border-black font-semibold text-black">
                      {line.quantity || 0}
                    </td>
                    <td className="py-2 px-3 text-right font-sans tabular-nums font-semibold text-black">
                      {isDC && !lineTaxable ? '-' : fmtAmt(lineTaxable)}
                    </td>
                  </tr>
                );
              })}

              {/* Flexible Center Spacer Row: expands to fill remaining page height with continuous vertical borders */}
              <tr className="bg-white">
                <td className="border-r border-black"><div className="min-h-[40px]" /></td>
                <td className="border-r border-black"></td>
                <td className="border-r border-black"></td>
                <td className="border-r border-black"></td>
                <td className="border-r border-black"></td>
                <td className="border-r border-black"></td>
                <td></td>
              </tr>

              {/* ── DELIVERY CHALLAN TOTAL QUANTITY ROW ─────────────────── */}
              {isDC ? (
                <tr style={{ height: '1px' }} className="border-t border-black font-bold text-[11px] bg-gray-50 print:bg-transparent">
                  {/* Exactly covers Sl No (5.5%) + Description (44.5%) = 50.0% */}
                  <td colSpan={2} className="py-2 px-3 text-left font-semibold border-r border-black text-black text-[10px]">
                    Goods sent under delivery challan (not a sale invoice)
                  </td>
                  <td colSpan={3} className="py-2 px-3 text-right font-bold border-r border-black text-black">
                    Total
                  </td>
                  <td className="py-2 px-2 text-center font-sans tabular-nums font-bold border-r border-black text-black">
                    {totalQty}
                  </td>
                  <td className="py-2 px-3 text-right font-sans tabular-nums font-bold text-black">
                    {effectiveTotal ? fmtAmt(effectiveTotal) : '-'}
                  </td>
                </tr>
              ) : (
                /* ── TAX INVOICE / PROFORMA / SEZ FINANCIAL TOTALS ───────── */
                <>
                  {/* Sub Total Taxable Row */}
                  <tr style={{ height: '1px' }} className="border-t border-black bg-white">
                    {/* Left half (50%): Sl No (5.5%) + Description (44.5%) */}
                    <td colSpan={2} rowSpan={totalsRowCount} className="border-r border-black bg-white align-top p-2" />
                    <td colSpan={3} className="py-1 px-3 text-right font-bold border-r border-black text-black">
                      Sub Total
                    </td>
                    <td className="py-1 px-2 text-center font-sans tabular-nums font-semibold border-r border-black text-black">
                      {totalQty}
                    </td>
                    <td className="py-1 px-2 text-right font-sans tabular-nums font-bold text-black">
                      {(effectiveSubtotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>

                  {/* GST Tax Breakdown */}
                  {isSEZ ? (
                    <tr style={{ height: '1px' }} className="bg-white">
                      <td colSpan={4} className="py-1 px-3 text-right font-bold border-t border-r border-black italic text-[10px] text-black">
                        IGST Nil (supply under LUT)
                      </td>
                      <td className="py-1 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                        -
                      </td>
                    </tr>
                  ) : useTaxGroups ? (
                    taxGroups.map(([rate, g]) =>
                      isInterState ? (
                        <tr key={`igst-${rate}`} style={{ height: '1px' }} className="bg-white">
                          <td colSpan={4} className="py-1 px-3 text-right font-bold border-t border-r border-black text-black">
                            IGST {rate}%
                          </td>
                          <td className="py-1 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                            {fmtAmt(g.igst)}
                          </td>
                        </tr>
                      ) : (
                        <React.Fragment key={`gst-${rate}`}>
                          <tr style={{ height: '1px' }} className="bg-white">
                            <td colSpan={4} className="py-0.5 px-3 text-right font-bold border-t border-r border-black text-black">
                              CGST {rate / 2}%
                            </td>
                            <td className="py-0.5 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                              {fmtAmt(g.cgst)}
                            </td>
                          </tr>
                          <tr style={{ height: '1px' }} className="bg-white">
                            <td colSpan={4} className="py-0.5 px-3 text-right font-bold border-t border-r border-black text-black">
                              SGST {rate / 2}%
                            </td>
                            <td className="py-0.5 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                              {fmtAmt(g.sgst)}
                            </td>
                          </tr>
                        </React.Fragment>
                      )
                    )
                  ) : isInterState ? (
                    <tr style={{ height: '1px' }} className="bg-white">
                      <td colSpan={4} className="py-1 px-3 text-right font-bold border-t border-r border-black text-black">
                        IGST{fallbackRate ? ` ${fallbackRate}%` : ''}
                      </td>
                      <td className="py-1 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                        {(invoice.igstAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ) : (
                    <>
                      <tr style={{ height: '1px' }} className="bg-white">
                        <td colSpan={4} className="py-0.5 px-3 text-right font-bold border-t border-r border-black text-black">
                          CGST{fallbackRate ? ` ${fallbackRate / 2}%` : ''}
                        </td>
                        <td className="py-0.5 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                          {(invoice.cgstAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr style={{ height: '1px' }} className="bg-white">
                        <td colSpan={4} className="py-0.5 px-3 text-right font-bold border-t border-r border-black text-black">
                          SGST{fallbackRate ? ` ${fallbackRate / 2}%` : ''}
                        </td>
                        <td className="py-0.5 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                          {(invoice.sgstAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </>
                  )}

                  {/* Round off row */}
                  {showRoundOff && (
                    <tr style={{ height: '1px' }} className="bg-white">
                      <td colSpan={4} className="py-0.5 px-3 text-right font-bold border-t border-r border-black text-black">
                        Round off
                      </td>
                      <td className="py-0.5 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-black">
                        {roundOffValue > 0 ? `+${roundOffValue.toFixed(2)}` : roundOffValue.toFixed(2)}
                      </td>
                    </tr>
                  )}

                  {/* Grand Total Row */}
                  <tr style={{ height: '1px' }} className="font-bold text-xs bg-gray-100 print:bg-transparent">
                    <td colSpan={3} className="py-1.5 px-3 text-right border-t border-r border-black font-bold text-black">
                      Total
                    </td>
                    <td className="py-1.5 px-2 text-center font-sans tabular-nums font-bold border-t border-r border-black text-black">
                      {totalQty}
                    </td>
                    <td className="py-1.5 px-2 text-right font-sans tabular-nums font-black text-xs text-black border-t border-black">
                      {fmtAmt(hasStoredRoundOff ? effectiveTotal : roundedTotal)}
                    </td>
                  </tr>

                  {/* Proforma Advance Breakdown */}
                  {isProforma && (
                    <>
                      <tr style={{ height: '1px' }} className="bg-emerald-50">
                        <td colSpan={4} className="py-1 px-3 text-right font-bold border-t border-r border-black text-emerald-900">
                          Advance {advancePercent}% with PO
                        </td>
                        <td className="py-1 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-emerald-900">
                          {advanceAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr style={{ height: '1px' }} className="bg-white">
                        <td colSpan={4} className="py-0.5 px-3 text-right font-bold border-t border-r border-black text-slate-700 italic text-[10px]">
                          Balance {100 - advancePercent}% on Dispatch / Delivery
                        </td>
                        <td className="py-0.5 px-2 text-right font-sans tabular-nums font-semibold border-t border-black text-slate-700">
                          {balanceAfterAdvance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </>
                  )}

                  {/* Advance Adjusted for Final Tax Invoice */}
                  {hasAdvanceAdjusted && (
                    <>
                      <tr style={{ height: '1px' }} className="bg-emerald-50/50">
                        <td colSpan={4} className="py-1 px-3 text-right font-bold border-t border-r border-black text-emerald-900">
                          Less: Advance Received {invoice.transactionRef ? `(${invoice.transactionRef})` : ''}
                        </td>
                        <td className="py-1 px-2 text-right font-sans tabular-nums font-bold border-t border-black text-emerald-900">
                          - {(invoice.advanceAdjusted || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr style={{ height: '1px' }} className="font-bold text-xs bg-emerald-100/70 print:bg-transparent">
                        <td colSpan={4} className="py-1.5 px-3 text-right border-t border-r border-black font-bold text-black">
                          Net Balance Payable / Due
                        </td>
                        <td className="py-1.5 px-2 text-right font-sans tabular-nums font-black text-xs text-black border-t border-black">
                          {(invoice.balanceDue ?? Math.max(0, effectiveTotal - (invoice.advanceAdjusted || 0))).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </>
                  )}
                </>
              )}
            </tbody>
          </table>
      </div>

      {/* ── BOTTOM LOCKED FOOTER STACK (WORDS + DECLARATION + BANK + NOTICE) ── */}
      <div className="shrink-0">
        {/* ── 6. AMOUNT IN WORDS ROW ─────────────────────────────────────── */}
        {/* a challan without prices has no amount to write in words */}
        {!(isDC && !effectiveTotal) && (
          <div className="p-1.5 px-2 border-b border-black font-bold text-[10.5px] bg-white text-black">
            In Words :- <span className="font-semibold">{amountInWords}</span>
          </div>
        )}

        {/* ── 7. SEZ STATUTORY HSN/SAC SUMMARY TABLE ─────────────────────── */}
        {isSEZ && (
          <div className="border-b border-black bg-white text-black">
            <table className="w-full text-[10px] border-collapse bg-white">
              <thead>
                <tr className="border-b border-black bg-gray-100 font-bold text-center">
                  <th className="py-1 px-1.5 border-r border-black text-black">HSN/SAC</th>
                  <th className="py-1 px-1.5 border-r border-black text-right text-black">Taxable Value</th>
                  <th className="py-1 px-1.5 border-r border-black text-black">Rate</th>
                  <th className="py-1 px-1.5 border-r border-black text-right text-black">Integrated Tax Amount</th>
                  <th className="py-1 px-1.5 text-right text-black">Total Tax Amount</th>
                </tr>
              </thead>
              <tbody className="bg-white">
                {sezHsnRows.map(([hsn, r]) => (
                  <tr key={hsn} className="border-b border-black">
                    <td className="py-1 px-1.5 border-r border-black text-center font-sans tabular-nums text-black">{hsn}</td>
                    <td className="py-1 px-1.5 border-r border-black text-right font-sans tabular-nums text-black">{fmtAmt(r.taxable)}</td>
                    <td className="py-1 px-1.5 border-r border-black text-center font-sans tabular-nums text-black">{r.rate}%</td>
                    <td className="py-1 px-1.5 border-r border-black text-right font-sans tabular-nums text-black">0.00</td>
                    <td className="py-1 px-1.5 text-right font-sans tabular-nums font-bold text-black">0.00</td>
                  </tr>
                ))}
                <tr className="font-bold bg-gray-50">
                  <td className="py-1 px-1.5 border-r border-black text-right text-black">Total</td>
                  <td className="py-1 px-1.5 border-r border-black text-right font-sans tabular-nums text-black">{fmtAmt(effectiveSubtotal || 0)}</td>
                  <td className="py-1 px-1.5 border-r border-black text-center text-black text-[9.5px]">LUT</td>
                  <td className="py-1 px-1.5 border-r border-black text-right font-sans tabular-nums text-black">0.00</td>
                  <td className="py-1 px-1.5 text-right font-sans tabular-nums font-bold text-black">0.00</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* ── 8. BOTTOM DECLARATION & BANK DETAILS / SIGNATORY GRID ──────── */}
        <table className="w-full border-collapse bg-white text-black text-[10px]">
          <tbody>
            <tr>
              {/* Left Half (50%): Statutory Declaration */}
              <td className="w-1/2 p-2 align-top border-r border-black space-y-0.5 bg-white text-black">
                {includeTerms ? (
                  <>
                    <p className="font-bold text-[10.5px] text-black">
                      {isDC
                        ? 'Dispatch & Delivery Declaration:'
                        : isSEZ
                        ? 'SEZ / LUT Statutory Declaration:'
                        : isProforma
                        ? 'Proforma Terms & Conditions:'
                        : 'Declaration:'}
                    </p>
                    {isDC ? (
                      <ol className="list-decimal pl-3 space-y-0.5 text-black leading-tight text-[10px]">
                        <li>Goods dispatched in sound condition as per Buyer Purchase Order.</li>
                        <li>Any discrepancy, shortage, or damage must be reported within 2 working days of material receipt.</li>
                        <li>Consignee/Receiver to verify physical quantity, serial numbers & acknowledge with official stamp and signature.</li>
                        <li>This Delivery Challan is for material transit and transportation purposes only (NOT a Tax Invoice).</li>
                      </ol>
                    ) : isSEZ ? (
                      <ol className="list-decimal pl-3 space-y-0.5 text-black leading-tight text-[10px]">
                        <li>We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</li>
                        <li>Supply made to SEZ unit for authorized operations under LUT No. <strong>{invoice.lutBondNo || profile?.lutBondNo || ''}</strong> without payment of IGST.</li>
                        <li>Goods once sold will not be exchanged or taken back.</li>
                        <li>Payment should be made strictly as per agreed terms. Subject to {profile?.city || 'Local'} Jurisdiction.</li>
                      </ol>
                    ) : isProforma ? (
                      <ol className="list-decimal pl-3 space-y-0.5 text-black leading-tight text-[10px]">
                        <li>This is a Proforma Invoice and NOT a Tax Invoice. Final GST Tax Invoice will be issued upon delivery/dispatch.</li>
                        <li>Payment Terms: Advance payment as per milestone breakdown. Procurement/dispatch will commence upon advance confirmation.</li>
                        <li>Rates and terms quoted herein remain valid for 30 days from the document date.</li>
                        <li>Advance amount is non-refundable once procurement/fabrication has initiated.</li>
                      </ol>
                    ) : isCreditNote ? (
                      <ol className="list-decimal pl-3 space-y-0.5 text-black leading-tight text-[10px]">
                        <li>This credit note is issued under Section 34 of the CGST Act against the original invoice referred above.</li>
                        <li>The taxable value and GST shown here reduce the amount payable on that invoice.</li>
                        <li>The recipient should reverse the corresponding input tax credit, if already claimed.</li>
                        <li>We declare that the particulars given above are true and correct.</li>
                      </ol>
                    ) : (
                      <ol className="list-decimal pl-3 space-y-0.5 text-black leading-tight text-[10px]">
                        <li>Any complaints should be reported within 2 days on receipt of material after which no complaint will be entertained.</li>
                        <li>Goods once sold will not be exchanged or taken back.</li>
                        <li>Payment should be made strictly as per terms mentioned.</li>
                        <li>If non payment as per terms agreed, {effectiveCompanyName} will have rights to seize the materials & take back.</li>
                        <li>Advance amount will not be refunded for any circumstances.</li>
                      </ol>
                    )}
                  </>
                ) : (
                  <p className="text-gray-400 italic text-[10px]">[Declaration omitted per print settings]</p>
                )}
              </td>

              {/* Right Half (50%): Bank Details / Consignee Stamp & Signatory */}
              <td className="w-1/2 p-0 align-top bg-white text-black">
                <table className="w-full h-full border-collapse">
                  <tbody>
                    {/* Bank Details or Consignee Acknowledgment */}
                    <tr>
                      <td className="p-2 border-b border-black space-y-0.5 text-[10px]">
                        {!isDC ? (
                          includeBankDetails ? (
                            <>
                              <p className="font-bold text-[10.5px] text-black">Company's Bank Details</p>
                              <p><span className="font-medium">A/C Holder's Name : </span><strong>{profile?.bankDetails?.accountHolderName || effectiveCompanyName}</strong></p>
                              <p><span className="font-medium">Bank Name : </span><strong>{profile?.bankDetails?.bankName || ''}</strong></p>
                              <p><span className="font-medium">A/c No : </span><strong className="font-mono">{profile?.bankDetails?.accountNumber || ''}</strong></p>
                              <p><span className="font-medium">Branch & IFS Code : </span><strong>{profile?.bankDetails?.branch || ''} {profile?.bankDetails?.ifscCode ? `& ${profile.bankDetails.ifscCode}` : ''}</strong></p>
                            </>
                          ) : (
                            <p className="text-gray-400 italic text-[10px]">[Bank details omitted]</p>
                          )
                        ) : (
                          <div className="bg-gray-50 p-1.5 rounded space-y-0.5">
                            <p className="font-bold text-[10.5px] text-black">Consignee Acknowledgment & Stamp</p>
                            <p className="text-[9.5px] text-black font-medium">Received the above goods in sound condition & correct quantity.</p>
                            <div className="pt-3 flex justify-between items-end text-[9.5px] text-black font-medium">
                              <span>Receiver's Sign & Date</span>
                              <span className="font-mono text-black font-bold">Official Company Seal</span>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>

                    {/* Authorized Signatory Area */}
                    <tr>
                      <td className="p-2 text-right align-bottom min-h-[75px] bg-white text-black">
                        {includeSignatory ? (
                          <div className="flex flex-col justify-between min-h-[64px]">
                            <p className="font-bold text-[10.5px] text-black">FOR {effectiveCompanyName}</p>

                            <div className="relative my-0.5 min-h-[36px] flex items-center justify-end">
                              {effectiveSignatory?.stampImage && (
                                <img
                                  src={effectiveSignatory.stampImage}
                                  alt="Seal"
                                  className="w-12 h-12 object-contain opacity-85 absolute right-16 top-0 pointer-events-none"
                                />
                              )}
                              {effectiveSignatory?.signatureImage ? (
                                <img
                                  src={effectiveSignatory.signatureImage}
                                  alt="Signature"
                                  className="max-h-9 max-w-[120px] object-contain relative z-10"
                                />
                              ) : (
                                <div className="h-6"></div>
                              )}
                            </div>

                            <p className="text-[10px] font-bold text-black">
                              Authorised Signatory
                            </p>
                          </div>
                        ) : (
                          <div className="h-10"></div>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>

        {/* ── 9. COMPUTER GENERATED NOTICE FOOTER ─────────────────────────── */}
        <div className="text-center text-[9px] py-1 text-black font-medium bg-white border-t border-black">
          This is a Computer Generated {isDC ? 'Delivery Challan' : isProforma ? 'Proforma Invoice' : isCreditNote ? 'Credit Note' : isSEZ ? 'Tax Invoice (SEZ/LUT)' : 'Tax Invoice'}
        </div>
      </div>
    </div>
  );
}
