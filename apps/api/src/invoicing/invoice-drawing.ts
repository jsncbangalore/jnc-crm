/**
 * The invoice, challan, proforma, credit note and purchase order as a PDF.
 * It is the same design as InvoiceDocumentTemplate.tsx on the screen: change both together.
 */
import { numberToIndianWords } from './invoice-config';
import { Pen, Run, TextStyle } from './pdf-pen';

const STATE_CODES: Record<string, string> = {
  'jammu and kashmir': '01', 'himachal pradesh': '02', punjab: '03', chandigarh: '04', uttarakhand: '05', haryana: '06', delhi: '07', rajasthan: '08', 'uttar pradesh': '09', bihar: '10', sikkim: '11',
  'arunachal pradesh': '12', nagaland: '13', manipur: '14', mizoram: '15', tripura: '16', meghalaya: '17', assam: '18', 'west bengal': '19', jharkhand: '20', odisha: '21', chhattisgarh: '22', 'madhya pradesh': '23',
  gujarat: '24', 'daman and diu': '25', 'dadra and nagar haveli': '26', maharashtra: '27', karnataka: '29', goa: '30', lakshadweep: '31', kerala: '32', 'tamil nadu': '33', puducherry: '34',
  'andaman and nicobar islands': '35', telangana: '36', 'andhra pradesh': '37', ladakh: '38', 'other territory': '97', 'centre jurisdiction': '99',
};
const GREY = '#f3f4f6';
const PALE = '#f9fafb';

export interface Pictures {
  logo?: Buffer | string | null;
  stamp?: Buffer | null;
  signature?: Buffer | null;
}
export interface DrawOptions {
  docType: string;
  /** One set of pages for each */
  copies: string[];
  a5: boolean;
  /** False for paper that has the company's head printed on it */
  head: boolean;
  company: any;
  signatory: any;
  pictures: Pictures;
}

const money = (n: unknown) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The server runs on world time; the date on the paper is the Indian one */
const day = (d: unknown) => {
  const t = d ? new Date(d as string).getTime() : NaN;
  if (Number.isNaN(t)) return '-';
  const [y, m, dd] = new Date(t + 330 * 60000).toISOString().slice(0, 10).split('-');
  return `${dd}-${m}-${y}`;
};
const codeOf = (state?: string | null, gstin?: string | null) => (state ? STATE_CODES[state.trim().toLowerCase()] : '') || /^\d\d/.exec((gstin || '').trim())?.[0] || '';

/** Everything the paper says, worked out once */
function figures(invoice: any, o: DrawOptions) {
  const is = (t: string) => o.docType === t;
  const [cn, po, dc, proforma] = [is('credit_note'), is('purchase_order'), is('delivery_challan'), is('proforma_invoice')];
  const sez = (is('sez_invoice') || Boolean(invoice.isSez)) && !cn && !po && !dc && !proforma;
  const lines: any[] = invoice.lines?.length ? invoice.lines : [];
  const n = (v: unknown) => Number(v) || 0;
  const inter = n(invoice.igstAmount) > 0 ? true : n(invoice.cgstAmount) > 0 || n(invoice.sgstAmount) > 0 ? false : (() => {
    const [a, b] = [codeOf(o.company.state, o.company.gstin), codeOf(invoice.customerState, invoice.customerGstin)];
    return Boolean(a && b && a !== b);
  })();
  const subtotal = n(invoice.subtotal) > 0 ? n(invoice.subtotal) : lines.reduce((s, l) => s + n(l.quantity) * n(l.unitPrice), 0);
  const tax = n(invoice.igstAmount) + n(invoice.cgstAmount) + n(invoice.sgstAmount);
  const total = dc ? subtotal : n(invoice.totalAmount) > 0 ? n(invoice.totalAmount) : subtotal + (sez ? 0 : tax);
  const derived = !dc && n(invoice.totalAmount) ? Number((n(invoice.totalAmount) - (subtotal + (sez ? 0 : tax))).toFixed(2)) : 0;
  const stored = n(invoice.roundOff) || (Math.abs(derived) >= 0.005 && Math.abs(derived) < 0.995 ? derived : 0);
  const rounded = Math.round(total);
  const roundOff = dc ? 0 : stored || Number((rounded - total).toFixed(2));

  const groups = new Map<number, { igst: number; cgst: number; sgst: number }>();
  for (const l of lines) {
    const rate = n(l.taxRate ?? l.gstRate ?? (n(l.igstRate) || n(l.cgstRate) * 2));
    const base = n(l.quantity) * n(l.unitPrice);
    const g = groups.get(rate) || { igst: 0, cgst: 0, sgst: 0 };
    g.igst += n(l.igstAmount) || (inter ? (base * rate) / 100 : 0);
    g.cgst += n(l.cgstAmount) || (!inter ? (base * rate) / 200 : 0);
    g.sgst += n(l.sgstAmount) || (!inter ? (base * rate) / 200 : 0);
    groups.set(rate, g);
  }
  const rates = [...groups].filter(([r]) => r > 0).sort((a, b) => b[0] - a[0]);
  const taxOfLines = rates.reduce((s, [, g]) => s + (inter ? g.igst : g.cgst + g.sgst), 0);
  const taxOfPaper = inter ? n(invoice.igstAmount) : n(invoice.cgstAmount) + n(invoice.sgstAmount);
  const pct = (r: number) => `${Number(r.toFixed(2))}%`;
  const taxRows: [string, number][] = [];
  if (rates.length && Math.abs(taxOfLines - taxOfPaper) <= 1) for (const [r, g] of rates) inter ? taxRows.push([`IGST ${pct(r)}`, g.igst]) : taxRows.push([`CGST ${pct(r / 2)}`, g.cgst], [`SGST ${pct(r / 2)}`, g.sgst]);
  else {
    const one = rates.length === 1 ? rates[0][0] : null;
    inter ? taxRows.push([`IGST${one ? ` ${pct(one)}` : ''}`, n(invoice.igstAmount)]) : taxRows.push([`CGST${one ? ` ${pct(one / 2)}` : ''}`, n(invoice.cgstAmount)], [`SGST${one ? ` ${pct(one / 2)}` : ''}`, n(invoice.sgstAmount)]);
  }
  const hsn = new Map<string, { base: number; rate: number }>();
  for (const l of lines) {
    const key = l.hsnCode && l.hsnCode !== '-' ? String(l.hsnCode) : '-';
    const h = hsn.get(key) || { base: 0, rate: n(l.taxRate ?? 18) };
    h.base += n(l.quantity) * n(l.unitPrice);
    hsn.set(key, h);
  }
  const printed = dc ? total : rounded;
  const advancePercent = n(invoice.advancePercent) || 50;
  const advance = Number(((printed * advancePercent) / 100).toFixed(2));
  const raw = String(invoice.paymentTerms || '').trim();
  const net = /due on receipt/i.test(raw) ? raw.match(/\(\s*net\s*(\d+)\s*days?\s*\)/i) : null;
  return {
    cn, po, dc, proforma, sez, inter, lines, subtotal, total, roundOff, taxRows, hsn: [...hsn], advancePercent, advance, rest: Number((printed - advance).toFixed(2)),
    grand: stored ? total : rounded, words: numberToIndianWords(dc || po ? total : rounded), quantity: lines.reduce((s, l) => s + n(l.quantity), 0),
    terms: net ? `Net ${net[1]} Days` : raw, adjusted: !proforma && !dc && !cn ? n(invoice.advanceAdjusted) : 0, due: invoice.balanceDue ?? Math.max(0, total - n(invoice.advanceAdjusted)),
    name: String(o.signatory?.companyName || o.company.companyName || '').trim(), bank: o.company.bankDetails || {},
    stateCode: codeOf(o.company.state, o.company.gstin) || '29',
    title: dc ? 'DELIVERY CHALLAN' : proforma ? 'PROFORMA INVOICE' : cn ? 'CREDIT NOTE' : po ? 'PURCHASE ORDER' : 'TAX INVOICE',
    notice: `This is a Computer Generated ${dc ? 'Delivery Challan' : proforma ? 'Proforma Invoice' : cn ? 'Credit Note' : sez ? 'Tax Invoice (SEZ/LUT)' : 'Tax Invoice'}`,
  };
}
type Figures = ReturnType<typeof figures>;

const DECLARATIONS = (f: Figures, invoice: any, company: any): [string, (string | Run[])[]] =>
  f.dc
    ? ['Dispatch & Delivery Declaration:', [
        'Goods dispatched in sound condition as per Buyer Purchase Order.',
        'Any discrepancy, shortage, or damage must be reported within 2 working days of material receipt.',
        'Consignee/Receiver to verify physical quantity, serial numbers & acknowledge with official stamp and signature.',
        'This Delivery Challan is for material transit and transportation purposes only (NOT a Tax Invoice).',
      ]]
    : f.sez
    ? ['SEZ / LUT Statutory Declaration:', [
        'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
        [{ t: 'Supply made to SEZ unit for authorized operations under LUT No. ' }, { t: invoice.lutBondNo || company.lutBondNo || '', w: 700 }, { t: ' without payment of IGST.' }],
        'Goods once sold will not be exchanged or taken back.',
        `Payment should be made strictly as per agreed terms. Subject to ${company.city || 'Local'} Jurisdiction.`,
      ]]
    : f.proforma
    ? ['Proforma Terms & Conditions:', [
        'This is a Proforma Invoice and NOT a Tax Invoice. Final GST Tax Invoice will be issued upon delivery/dispatch.',
        'Payment Terms: Advance payment as per milestone breakdown. Procurement/dispatch will commence upon advance confirmation.',
        'Rates and terms quoted herein remain valid for 30 days from the document date.',
        'Advance amount is non-refundable once procurement/fabrication has initiated.',
      ]]
    : f.cn
    ? ['Declaration:', [
        'This credit note is issued under Section 34 of the CGST Act against the original invoice referred above.',
        'The taxable value and GST shown here reduce the amount payable on that invoice.',
        'The recipient should reverse the corresponding input tax credit, if already claimed.',
        'We declare that the particulars given above are true and correct.',
      ]]
    : ['Declaration:', [
        'Any complaints should be reported within 2 days on receipt of material after which no complaint will be entertained.',
        'Goods once sold will not be exchanged or taken back.',
        'Payment should be made strictly as per terms mentioned.',
        `If non payment as per terms agreed, ${f.name} will have rights to seize the materials & take back.`,
        'Advance amount will not be refunded for any circumstances.',
      ]];

const W = 733; // 194 mm, the width of the printed sheet
const H = 1062;

export function drawInvoice(doc: any, invoice: any, o: DrawOptions) {
  const k = o.a5 ? 0.5337 : 0.75;
  const margin = (o.a5 ? 5 : 8) * 2.83465;
  const f = figures(invoice, o);
  const mid = W / 2;
  let first = true;
  const newPage = () => {
    if (!first) doc.addPage();
    first = false;
  };

  for (const label of o.copies) {
    newPage();
    const start = doc.bufferedPageRange().count - 1;
    // Printed paper has its own head: 30 mm stay free
    const p = new Pen(doc, k, margin, margin + (o.head ? 0 : 85.04));
    const bottom = o.head ? H : H - 85.04 / k;
    if (f.po) drawOrder(p, invoice, o, f, label, bottom, () => { doc.addPage(); p.oy = margin; });
    else drawSale(p, invoice, o, f, label, bottom, () => { doc.addPage(); p.oy = margin; });

    const count = doc.bufferedPageRange().count - start;
    if (count > 1) {
      for (let i = 0; i < count; i++) {
        doc.switchToPage(start + i);
        new Pen(doc, k, margin, margin).text(`Page ${i + 1} of ${count}`, 0, H + 1, W, { size: 8, align: 'right', color: '#4b5563' });
      }
      doc.switchToPage(start + count - 1);
    }
  }

  /** Title line with the name of the copy */
  function titleBar(p: Pen, y: number, label: string, more = ''): number {
    p.text(f.title + more, 0, y + 6, W, { size: 14, w: 700, px: 20, align: 'center' });
    const text = label.toUpperCase();
    const width = p.wrap(text, 400, { size: 10, w: 600 })[0].reduce((s, x) => s + x.width, 0) + 18;
    p.box(W - 12 - width, y + 6.5, width, 19, 1, 4, GREY);
    p.text(text, W - 12 - width, y + 6.5, width, { size: 10, w: 600, px: 19, align: 'center' });
    p.line(0, y + 32, W, y + 32);
    return y + 32;
  }

  function drawSale(p: Pen, inv: any, opt: DrawOptions, fig: Figures, label: string, bottomY: number, turn: () => void) {
    const { company, signatory, pictures } = opt;
    const widths = [5.5, 44.5, 11, 6.5, 11, 6.5, 15].map((w) => (w * W) / 100);
    const at = widths.reduce<number[]>((a, w) => [...a, a[a.length - 1] + w], [0]);
    let bottom = bottomY;

    let y = titleBar(p, 0, label);
    if (fig.sez) {
      const st: TextStyle = { size: 9.5, align: 'center' };
      const t = '(Supply meant for export/Supply to SEZ unit or SEZ developer for authorised operations under bond or letter of undertaking without payment of IGST)';
      const h = p.height(t, W - 16, st) + 5;
      p.fill(1, y + 0.5, W - 2, h - 0.5, PALE);
      p.text(t, 8, y + 2.5, W - 16, st);
      y += h;
      p.line(0, y, W, y);
    }

    // ── Company on the left, numbers and dates on the right
    const small: TextStyle = { size: 10.5, w: 500 };
    const left: [string, TextStyle][] = [];
    if (opt.head) left.push([fig.name, { size: 12, w: 700 }]);
    if (opt.head) {
      const address = company.addressLine1 || company.address;
      if (address) left.push([address, small]);
      const town = [company.addressLine2, company.city, company.pincode].filter(Boolean).join(' ').trim();
      if (town) left.push([town, small]);
    }
    if (company.gstin) left.push([`GST IN : ${company.gstin}`, { size: 10.5, w: 700 }]);
    if (company.msmeUdyamNo) left.push([`MSME UDYAM Reg No: ${company.msmeUdyamNo}`, small]);
    left.push([`State Name : ${company.state || 'Karnataka'}, Code - ${fig.stateCode}`, small]);
    if (opt.head && company.email) left.push([`Email : ${company.email}`, small]);
    const logoH = opt.head && pictures.logo ? 40 : 0;
    const leftH = 16 + logoH + left.reduce((s, [t, st]) => s + p.height(t, mid - 16, st) + 2, 0);

    const b = (t: string): Run => ({ t, w: 700 });
    const s = (t: string): Run => ({ t, w: 600 });
    const orderNo = inv.order?.orderNumber;
    const shipments = (inv.shipments || []).map((x: any) => `${x.courierName} · AWB ${x.trackingNumber}`).join(', ');
    const meta: [Run[], Run[]][] = [
      [[b(`${fig.dc ? 'DC No' : fig.cn ? 'CN No' : fig.proforma ? 'Proforma No' : 'Invoice No'} : ${inv.invoiceNumber || ''}`)], [b(`Dated: ${day(inv.invoiceDate)}`)]],
      [
        [b(fig.cn ? 'Original Invoice No. & Date\n' : 'Reference No. & Date.\n'), s(inv.referenceNo || orderNo || '-')],
        fig.dc ? [b('Dispatched Through:\n'), s(shipments || '-')] : fig.cn ? [b('Reason:\n'), s(inv.notes || 'Sales return / rate difference')] : [b('Mode/ Terms of Payment:\n'), s(fig.terms || 'Advance')],
      ],
      [[b("Buyer's Order No.\n"), s(inv.buyerOrderNo || orderNo || '-')], [b('Order Date: '), s(day(inv.poDate || inv.invoiceDate))]],
    ];
    const cellW = mid / 2 - 12;
    const ms: TextStyle = { size: 10.5 };
    const heights = meta.map(([a, c]) => Math.max(p.height(a, cellW, ms), p.height(c, cellW, ms)) + 13);
    const lut: Run[] | null = fig.sez ? [b(`LUT/Bond No : ${inv.lutBondNo || company.lutBondNo || ''}\n`), s(inv.lutValidity || company.lutValidity || '')] : null;
    const lutH = lut ? p.height(lut, mid - 12, ms) + 13 : 0;
    const need = heights.reduce((a, h) => a + h, 0) + lutH;
    const blockH = Math.max(leftH, need);
    const extra = (blockH - need) / meta.length;

    let ly = y + 8;
    if (logoH) {
      p.image(pictures.logo, 8, ly, 150, 36);
      ly += logoH;
    }
    for (const [t, st] of left) ly += p.text(t, 8, ly, mid - 16, st) + 2;
    let ry = y;
    meta.forEach(([a, c], i) => {
      const h = heights[i] + extra;
      for (const [cell, x] of [[a, mid + 6], [c, mid + mid / 2 + 6]] as [Run[], number][]) p.text(cell, x, ry + (h - p.height(cell, cellW, ms)) / 2, cellW, ms);
      ry += h;
      if (i < meta.length - 1 || lut) p.line(mid, ry, W, ry);
    });
    p.line(mid + mid / 2, y, mid + mid / 2, ry);
    if (lut) {
      p.fill(mid + 0.5, ry + 0.5, mid - 1.5, y + blockH - ry - 1, PALE);
      p.text(lut, mid + 6, ry + 6, mid - 12, ms);
    }
    p.line(mid, y, mid, y + blockH);
    y += blockH;
    p.line(0, y, W, y);

    // ── Addresses
    const place = (t: string) => t || `${inv.customerState || 'Karnataka'}, India`;
    const bill: [string, TextStyle][] = [
      ['Billing Address :', { size: 11, w: 700 }], [inv.customerName || '', { size: 12, w: 700, px: 16 }], [place(inv.billingAddress), small],
      [`GST No: ${inv.customerGstin || inv.company?.gstin || '-'}`, { size: 10.5, w: 700 }], [`Place of Supply: ${inv.placeOfSupply || inv.customerState || company.state || 'Karnataka'}`, { size: 10, w: 500 }],
    ];
    const ship: [string, TextStyle][] = [['Delivery Address :', { size: 11, w: 700 }], [inv.customerName || '', { size: 12, w: 700, px: 16 }], [place(inv.deliveryAddress || inv.billingAddress), small]];
    const sides = [bill, ship].map((rows) => rows.reduce((a, [t, st]) => a + p.height(t, mid - 16, st) + 2, 0));
    const addressH = 16 + Math.max(...sides);
    [bill, ship].forEach((rows, i) => {
      let yy = y + 8;
      for (const [t, st] of rows) yy += p.text(t, i * mid + 8, yy, mid - 16, st) + 2;
    });
    p.line(mid, y, mid, y + addressH);
    y += addressH;
    p.line(0, y, W, y);

    // ── What stands below the items: measured first, so it is kept together at the bottom
    const totals: { text: Run[]; value: string; h: number; size?: number; fill?: string; color?: string; px?: number }[] = [];
    if (!fig.dc) {
      totals.push({ text: [b('Sub Total')], value: money(fig.subtotal), h: 22.75 });
      if (fig.sez) totals.push({ text: [b('IGST Nil (supply under LUT)')], value: '-', h: 22.75, size: 10 });
      else for (const [t, v] of fig.taxRows) totals.push({ text: [b(t)], value: money(v), h: 18.75 });
      if (fig.roundOff) totals.push({ text: [b('Round off')], value: `${fig.roundOff > 0 ? '+' : ''}${fig.roundOff.toFixed(2)}`, h: 18.75 });
      totals.push({ text: [b('Total')], value: money(fig.grand), h: 29, size: 12, fill: GREY });
      if (fig.proforma) {
        totals.push({ text: [b(`Advance ${fig.advancePercent}% with PO`)], value: money(fig.advance), h: 22.75, fill: '#ecfdf5', color: '#064e3b' });
        totals.push({ text: [b(`Balance ${100 - fig.advancePercent}% on Dispatch / Delivery`)], value: money(fig.rest), h: 18.75, size: 10, color: '#334155' });
      }
      if (fig.adjusted > 0) {
        totals.push({ text: [b(`Less: Advance Received${inv.transactionRef ? ` (${inv.transactionRef})` : ''}`)], value: `- ${money(fig.adjusted)}`, h: 22.75, color: '#064e3b' });
        totals.push({ text: [b('Net Balance Payable / Due')], value: money(fig.due), h: 29, size: 12, fill: '#e7faf1' });
      }
      const labelW = at[6] - mid - 24;
      for (const t of totals) t.h = Math.max(t.h, p.height(t.text, labelW, { size: t.size }) + 8);
    }
    const totalsH = fig.dc ? 30 : totals.reduce((a, t) => a + t.h, 0);
    const words: Run[] | null = fig.dc && !fig.total ? null : [b('In Words :- '), s(fig.words)];
    const wordsH = words ? p.height(words, W - 16, ms) + 13 : 0;
    const hsnH = fig.sez ? (fig.hsn.length + 2) * 21.5 : 0;
    const [heading, points] = DECLARATIONS(fig, inv, company);
    const dst: TextStyle = { size: 10 };
    const declH = 16 + 15 + points.reduce((a, t) => a + p.height(t, mid - 28, dst) + 2, 0);
    const bank: Run[][] = fig.dc
      ? []
      : [
          [{ t: "A/C Holder's Name : ", w: 500 }, b(fig.bank.accountHolderName || fig.name)], [{ t: 'Bank Name : ', w: 500 }, b(fig.bank.bankName || '')],
          [{ t: 'A/c No : ', w: 500 }, b(fig.bank.accountNumber || '')], [{ t: 'Branch & IFS Code : ', w: 500 }, b([fig.bank.branch, fig.bank.ifscCode].filter(Boolean).join(' & '))],
        ];
    const bankH = fig.dc ? 84 : 16 + 15 + bank.reduce((a, t) => a + p.height(t, mid - 16, dst) + 2, 0);
    const signH = 82;
    const endH = Math.max(declH, bankH + signH);
    const footH = wordsH + hsnH + endH + 19;

    // ── Items
    const heads = ['Sl No', 'Description of Goods', 'HSN/ SAC', 'Unit', fig.dc ? 'Rate' : 'Unit Rate', 'Qty', fig.dc ? 'Value' : 'Amount'];
    const aligns = ['center', 'left', 'center', 'center', 'right', 'center', 'right'] as const;
    const pads = [2, 12, 8, 4, 8, 4, 12];
    const cell = (t: string, i: number, yy: number, st: TextStyle) => p.text(t, at[i] + pads[i], yy, widths[i] - 2 * pads[i], { align: aligns[i], ...st });
    let tableTop = y;
    const head = () => {
      tableTop = y;
      p.fill(0.5, y + 0.5, W - 1, 30, GREY);
      heads.forEach((t, i) => cell(t, i, y + 8, { w: 700 }));
      y += 30.75;
      p.line(0, y, W, y);
    };
    const close = (to: number) => at.slice(1, 7).forEach((x) => p.line(x, tableTop, x, to));
    const frame = () => p.box(0, 0, W, bottom, 2);
    const turnPage = () => {
      close(bottom);
      frame();
      turn();
      bottom = H;
      y = titleBar(p, 0, label, ` · ${inv.invoiceNumber || ''}`);
      head();
    };
    head();
    fig.lines.forEach((l, i) => {
      const base = (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0);
      const description = String(l.description || '');
      const dw = widths[1] - 24;
      const dt: TextStyle = { w: 500, lh: 1.625 };
      const h = 16 + Math.max(p.height(description, dw, dt), p.height(String(l.hsnCode || '-'), widths[2] - 16, {}));
      if (y + h > bottom && y > tableTop + 40) turnPage();
      cell(String(i + 1), 0, y + 8, { px: 17.9 });
      p.text(description, at[1] + 12, y + 8, dw, dt);
      cell(l.hsnCode && l.hsnCode !== '-' ? String(l.hsnCode) : '-', 2, y + 8, { px: 17.9 });
      cell(l.unit || 'Nos', 3, y + 8, { px: 17.9 });
      cell(fig.dc && !Number(l.unitPrice) ? '-' : money(l.unitPrice), 4, y + 8, { px: 17.9 });
      cell(String(Number(l.quantity) || 0), 5, y + 8, { px: 17.9, w: 600 });
      cell(fig.dc && !base ? '-' : money(base), 6, y + 8, { px: 17.9, w: 600 });
      y += h;
    });
    if (y + totalsH + footH > bottom) turnPage();

    // ── Totals, kept above the foot of the page
    y = bottom - footH - totalsH;
    close(y);
    p.line(0, y, W, y);
    if (fig.dc) {
      p.fill(0.5, y + 0.5, W - 1, 29, PALE);
      p.text('Goods sent under delivery challan (not a sale invoice)', 12, y, mid - 16, { size: 10, w: 600, px: 30 });
      p.text('Total', mid, y, at[5] - mid - 12, { w: 700, px: 30, align: 'right' });
      cell(String(fig.quantity), 5, y, { w: 700, px: 30 });
      cell(fig.total ? money(fig.total) : '-', 6, y, { w: 700, px: 30 });
      [at[2], at[5], at[6]].forEach((x) => p.line(x, y, x, y + 30));
      y += 30;
    } else {
      const top = y;
      totals.forEach((t, i) => {
        if (t.fill) p.fill(mid + 0.5, y + 0.5, W - mid - 1, t.h - 0.5, t.fill);
        if (i) p.line(mid, y, W, y);
        const st: TextStyle = { size: t.size, align: 'right', color: t.color };
        p.text(t.text, mid + 12, y + (t.h - p.height(t.text, at[6] - mid - 24, st)) / 2, at[6] - mid - 24, st);
        p.text(t.value, at[6] + 8, y, widths[6] - 16, { ...st, w: 700, px: t.h });
        y += t.h;
      });
      p.line(mid, top, mid, y);
      p.line(at[6], top, at[6], y);
    }
    p.line(0, y, W, y);

    if (words) {
      p.text(words, 8, y + 6, W - 16, ms);
      y += wordsH;
      p.line(0, y, W, y);
    }
    if (fig.sez) {
      const cols = [0, 0.2, 0.42, 0.56, 0.8, 1].map((x) => x * W);
      const rows: [string[], boolean][] = [
        [['HSN/SAC', 'Taxable Value', 'Rate', 'Integrated Tax Amount', 'Total Tax Amount'], true], ...fig.hsn.map(([h, r]): [string[], boolean] => [[h, money(r.base), `${r.rate}%`, '0.00', '0.00'], false]),
        [['Total', money(fig.subtotal), 'LUT', '0.00', '0.00'], true],
      ];
      const top = y;
      rows.forEach(([cells, strong], n) => {
        if (strong) p.fill(0.5, y + 0.5, W - 1, 21, n ? PALE : GREY);
        cells.forEach((t, i) => p.text(t, cols[i] + 6, y, cols[i + 1] - cols[i] - 12, { size: 10, w: strong ? 700 : 400, px: 21.5, align: i === 0 ? (n === rows.length - 1 ? 'right' : 'center') : i === 2 ? 'center' : 'right' }));
        y += 21.5;
        p.line(0, y, W, y);
      });
      cols.slice(1, 5).forEach((x) => p.line(x, top, x, y));
    }

    // ── Declaration, bank, stamp and signature
    let dy = y + 8 + p.text(heading, 8, y + 8, mid - 16, { size: 10.5, w: 700 }) + 2;
    points.forEach((t, i) => {
      p.text(`${i + 1}.`, 8, dy, 12, dst);
      dy += p.text(t, 20, dy, mid - 28, dst) + 2;
    });
    const x = mid + 8;
    const w = mid - 16;
    if (fig.dc) {
      p.fill(x, y + 8, w, 66, PALE);
      p.text('Consignee Acknowledgment & Stamp', x + 6, y + 14, w - 12, { size: 10.5, w: 700 });
      p.text('Received the above goods in sound condition & correct quantity.', x + 6, y + 29, w - 12, { size: 9.5, w: 500 });
      p.text("Receiver's Sign & Date", x + 6, y + 56, w - 12, { size: 9.5, w: 500 });
      p.text('Official Company Seal', x + 6, y + 56, w - 12, { size: 9.5, w: 700, align: 'right' });
    } else {
      let by = y + 8 + p.text("Company's Bank Details", x, y + 8, w, { size: 10.5, w: 700 }) + 2;
      for (const t of bank) by += p.text(t, x, by, w, dst) + 2;
    }
    const sy = y + endH - signH;
    p.line(mid, sy, W, sy);
    p.text(`FOR ${fig.name}`, x, sy + 7, w, { size: 10.5, w: 700, align: 'right' });
    p.image(pictures.stamp, W - 8 - 64 - 48, sy + 20, 48, 46, 'center', 0.85);
    p.image(pictures.signature, W - 8 - 120, sy + 24, 120, 34, 'right');
    p.text('Authorised Signatory', x, sy + signH - 19, w, { size: 10, w: 700, align: 'right' });
    if (signatory?.printName && signatory?.signatoryName) p.text(signatory.signatoryName, x, sy + signH - 30, w, { size: 9, align: 'right' });
    p.line(mid, y, mid, y + endH);
    y += endH;
    p.line(0, y, W, y);
    p.text(fig.notice, 0, y, W, { size: 9, w: 500, px: 19, align: 'center' });
    frame();
  }

  function drawOrder(p: Pen, inv: any, opt: DrawOptions, fig: Figures, label: string, bottomY: number, turn: () => void) {
    const { company, pictures } = opt;
    const L = 24;
    const R = W - 24;
    const w = R - L;
    let bottom = bottomY;
    let y = L;
    const b = (t: string): Run => ({ t, w: 700 });
    const address = [company.addressLine1 || company.address, company.addressLine2, (company.addressLine1 || company.address || '').toLowerCase().includes((company.city || '').toLowerCase()) ? '' : company.city, company.pincode].filter((v) => v && String(v).trim()).join(', ');
    const c: TextStyle = { size: 10, align: 'center' };
    if (opt.head) {
      if (pictures.logo) {
        p.image(pictures.logo, L, y, w, 40, 'center');
        y += 44;
      }
      y += p.text(fig.name.toUpperCase(), L, y, w, { size: 14, w: 700, px: 20, align: 'center' }) + 4;
      if (address) y += p.text(address, L, y, w, c) + 4;
      const contact = [company.phone ? `Contact No: ${company.phone}` : '', company.email ? `E-mail: ${company.email}` : ''].filter(Boolean).join(', ');
      if (contact) y += p.text(contact, L, y, w, c) + 4;
    }
    if (company.gstin) y += p.text(`GSTIN: ${company.gstin}`, L, y, w, { ...c, w: 700 }) + 4;
    y += 4;
    const frameTop = y;
    const bar = () => {
      p.line(L, y, R, y);
      p.fill(L, y + 0.5, w, 24, PALE);
      p.text('PURCHASE ORDER', L, y, w, { size: 12, w: 700, px: 25, align: 'center' });
      const text = label.toUpperCase();
      const tw = p.wrap(text, 400, { size: 9.5, w: 600 })[0].reduce((s, x) => s + x.width, 0) + 18;
      p.box(R - 12 - tw, y + 4, tw, 17, 1, 4, '#ffffff');
      p.text(text, R - 12 - tw, y + 4, tw, { size: 9.5, w: 600, px: 17, align: 'center' });
      y += 25;
      p.line(L, y, R, y);
    };
    bar();
    const mid2 = (L + R) / 2;
    const to: [string, TextStyle][] = [['TO', { size: 10.5, w: 700 }], [inv.customerName || 'Vendor Name', { size: 12, w: 700, px: 16 }]];
    if (inv.billingAddress) to.push([inv.billingAddress, { size: 10 }]);
    if (inv.customerGstin) to.push([`GSTIN: ${inv.customerGstin}`, { size: 10, w: 700 }]);
    const toH = Math.max(50, 16 + to.reduce((a, [t, st]) => a + p.height(t, w / 2 - 16, st) + 2, 0));
    let ty = y + 8;
    for (const [t, st] of to) ty += p.text(t, L + 8, ty, w / 2 - 16, st) + 2;
    p.text([b('Date :- '), { t: day(inv.invoiceDate) }], mid2 + 8, y + 8, w / 2 - 16, { size: 10.5, align: 'right' });
    p.text(`PO-No :- ${inv.invoiceNumber || ''}`, mid2 + 8, y + 25, w / 2 - 16, { size: 10.5, w: 700, align: 'right' });
    p.line(mid2, y, mid2, y + toH);
    y += toH;
    p.line(L, y, R, y);

    const widths = [48, w - 48 - 80 - 80 - 84 - 110, 80, 80, 84, 110];
    const at = widths.reduce<number[]>((a, x) => [...a, a[a.length - 1] + x], [L]);
    const aligns = ['center', 'left', 'center', 'center', 'right', 'right'] as const;
    const cell = (t: string, i: number, yy: number, st: TextStyle) => p.text(t, at[i] + 6, yy, widths[i] - 12, { size: 10.5, align: aligns[i], ...st });
    let tableTop = y;
    let top = frameTop;
    const head = () => {
      tableTop = y;
      p.fill(L, y + 0.5, w, 21, PALE);
      ['Sl.No', 'Description', 'HSN/SAC', 'QTY', 'Rate', 'Amount (INR)'].forEach((t, i) => cell(t, i, y, { w: 700, px: 22 }));
      y += 22;
      p.line(L, y, R, y);
    };
    const sides = (to2: number) => {
      p.line(L, top, L, to2);
      p.line(R, top, R, to2);
    };
    const close = () => at.slice(1, 6).forEach((x) => p.line(x, tableTop, x, y));
    const turnPage = () => {
      close();
      sides(y);
      p.box(0, 0, W, bottom, 2);
      turn();
      bottom = H;
      y = L;
      top = y;
      bar();
      head();
    };
    head();
    fig.lines.forEach((l, i) => {
      const h = 9 + p.height(String(l.description || ''), widths[1] - 12, { size: 10.5, w: 500 });
      if (y + h > bottom - 24 && y > tableTop + 30) turnPage();
      cell(String(i + 1), 0, y + 4, {});
      cell(String(l.description || ''), 1, y + 4, { w: 500 });
      cell(l.hsnCode && l.hsnCode !== '-' ? String(l.hsnCode) : '-', 2, y + 4, {});
      cell(`${Number(l.quantity) || 0} ${l.unit || 'Nos'}`, 3, y + 4, { w: 600 });
      cell(money(l.unitPrice), 4, y + 4, {});
      cell(money((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0)), 5, y + 4, { w: 600 });
      y += h;
      p.line(L, y, R, y, 0.4);
    });
    close();
    const sums: [string, number, boolean][] = [['Total', fig.subtotal, false], ...fig.taxRows.map(([t, v]): [string, number, boolean] => [t, v, false]), ['Total Amount (INR) Inc GST', fig.total, true]];
    const points: [string, string][] = [
      ['Delivery Address : ', inv.deliveryAddress && inv.deliveryAddress.trim() !== (inv.billingAddress || '').trim() ? inv.deliveryAddress : [fig.name, address].filter(Boolean).join(', ') || '-'],
      ['Delivery schedule : ', inv.deliverySchedule || 'As agreed'], ['Billing Address : ', [fig.name, address].filter(Boolean).join(', ')], ['Payment : ', fig.terms || 'Advance'], ['Our GSTIN : ', company.gstin || '-'],
      ['Place of Supply : ', company.state || 'Karnataka'],
    ];
    const rest = sums.length * 23 + 26 + 40 + points.reduce((a, [t, v]) => a + p.height([b(t), { t: v }], w - 24, { size: 10 }) + 5, 0) + 110;
    if (y + rest > bottom - 24) {
      sides(y);
      p.box(0, 0, W, bottom, 2);
      turn();
      bottom = H;
      y = L;
      top = y;
      bar();
    }
    for (const [t, v, strong] of sums) {
      const h = strong ? 26 : 22;
      p.line(L, y, R, y);
      if (strong) p.fill(L, y + 0.5, w, h - 0.5, GREY);
      p.text(t, L, y, at[5] - L - 12, { size: strong ? 12 : 10.5, w: 700, px: h, align: 'right' });
      cell(money(v), 5, y, { size: strong ? 12 : 10.5, w: 700, px: h });
      p.line(at[5], y, at[5], y + h);
      y += h;
    }
    p.line(L, y, R, y);
    const said: Run[] = [b('In Words :- '), { t: fig.words, w: 600 }];
    const sh = p.height(said, w - 24, { size: 10.5 }) + 12;
    p.text(said, L + 12, y + 6, w - 24, { size: 10.5 });
    y += sh;
    p.line(L, y, R, y);
    sides(y);
    y += 12 + p.text('Terms and Conditions', L + 12, y + 12, w - 24, { size: 10, w: 700 }) + 5;
    points.forEach(([t, v], i) => {
      y += p.text([b(`${i + 1}. ${t}`), { t: v }], L + 12, y, w - 24, { size: 10 }) + 5;
    });
    const sy = bottom - 24 - 72;
    p.text(`For ${fig.name}`, L, sy, w, { size: 10.5, w: 700, align: 'right' });
    p.image(pictures.stamp, R - 64 - 48, sy + 12, 48, 44, 'center', 0.85);
    p.image(pictures.signature, R - 120, sy + 18, 120, 34, 'right');
    p.text('Authorised Signatory', L, sy + 58, w, { size: 10, w: 700, align: 'right' });
    p.box(0, 0, W, bottom, 2);
  }
}
