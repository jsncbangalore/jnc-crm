import { describe, expect, it } from 'vitest';
import { copiesOf, generateInvoicePdfBuffer } from '../../apps/api/src/invoicing/pdf-generator';

const company: any = { companyName: 'Test Company', address: 'Road 1', city: 'Bengaluru', state: 'Karnataka', gstin: '29ABCDE1234F1Z5', bankDetails: { bankName: 'Bank', accountNumber: '50200012345678' } };
const line = (i: number, more = {}) => ({ description: `Item ${i}`, quantity: 1, unitPrice: 100, taxRate: 18, cgstAmount: 9, sgstAmount: 9, unit: 'Nos', hsnCode: null, ...more });
const make = async (docType: string, lines: any[], options: any = {}) => {
  const n = lines.length;
  const pdf = await generateInvoicePdfBuffer({ invoiceNumber: 'T/1', docType, invoiceDate: new Date(), customerName: 'Buyer', customerState: 'Karnataka', lines, subtotal: 100 * n, cgstAmount: 9 * n, sgstAmount: 9 * n, totalAmount: 118 * n }, { companyProfile: company, ...options });
  const text = pdf.toString('latin1');
  return { pages: (text.match(/\/Type \/Page\b/g) || []).length, text };
};

describe('document PDF', () => {
  it('makes every kind of document on one page, in the font of the screen', async () => {
    for (const type of ['tax_invoice', 'sez_invoice', 'proforma_invoice', 'delivery_challan', 'credit_note', 'purchase_order']) {
      const { pages, text } = await make(type, [line(1)]);
      expect(pages, type).toBe(1);
      expect(text).toContain('PlusJakartaSans');
    }
  });
  it('goes on to more pages, for each copy', async () => {
    const many = Array.from({ length: 45 }, (_, i) => line(i));
    const one = (await make('tax_invoice', many)).pages;
    expect(one).toBeGreaterThan(1);
    expect((await make('tax_invoice', many, { copyLabel: 'Original for Recipient|Office Copy' })).pages).toBe(one * 2);
  });
  it('uses the paper that was chosen', async () => {
    expect((await make('tax_invoice', [line(1)], { paperSize: 'A5' })).text).toMatch(/MediaBox \[0 0 419/);
    expect((await make('tax_invoice', [line(1)], { letterhead: false, monochrome: true })).pages).toBe(1);
  });
  it('survives long words, other scripts, no items and a broken picture', async () => {
    expect((await make('tax_invoice', [line(1, { description: 'X'.repeat(900) }), line(2, { description: 'ಕೇಬಲ್ ಕೆಲಸ ₹ केबल' })], { signatorySettings: { stampImage: 'data:image/png;base64,AAAA', signatureImage: '/etc/passwd' } })).pages).toBe(1);
    expect((await make('delivery_challan', [])).pages).toBe(1);
  });
  it('reads the list of copies', () => {
    expect(copiesOf('all_three')).toHaveLength(3);
    expect(copiesOf('A|A|B')).toEqual(['A', 'A', 'B']);
    expect(copiesOf('x|'.repeat(80))).toHaveLength(30);
    expect(copiesOf(undefined)).toEqual(['']);
  });
});
