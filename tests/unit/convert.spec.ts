import { describe, expect, it } from 'vitest';
import { Doc, TARGETS, keepSource, keyOf, leftOf, tooMuch, usedOf } from '../../apps/api/src/invoicing/convert.util';

const panel = { skuId: 'p', description: 'Panel', quantity: 10 };
const cable = { description: 'Cable  work\nfloor 1', quantity: 5 };
const proforma: Doc = { id: 'P', docType: 'proforma_invoice', isVoided: false, lines: [panel, cable] };
const child = (id: string, docType: string, quantity: number, isVoided = false): Doc => ({ id, docType, isVoided, lines: [{ ...panel, quantity, sourceKey: 'sku:p' }] });

describe('converting documents', () => {
  it('finds the same item by stock item or by its first line', () => {
    expect(keyOf(panel)).toBe('sku:p');
    expect(keyOf({ description: 'cable work', quantity: 1 })).toBe(keyOf(cable));
  });
  it('counts what was billed and sent apart, and forgets voided papers', () => {
    const used = usedOf(proforma, [child('I', 'tax_invoice', 4), child('V', 'tax_invoice', 3, true), child('D', 'delivery_challan', 6)]);
    expect(leftOf(proforma.lines, used.billed)).toEqual([6, 5]);
    expect(leftOf(proforma.lines, used.sent)).toEqual([4, 5]);
  });
  it('an invoice made from its challan also bills the proforma', () => {
    const used = usedOf(proforma, [child('D', 'delivery_challan', 6)], [{ ...child('I', 'sez_invoice', 6), parentId: 'D' }]);
    expect(leftOf(proforma.lines, used.billed)).toEqual([4, 5]);
  });
  it('fills two lines of one item from the top', () => expect(leftOf([panel, panel], new Map([['sku:p', 12]]))).toEqual([0, 8]));
  it('names what is too much', () => {
    const used = usedOf(proforma, [child('I', 'tax_invoice', 8)]);
    expect(tooMuch(proforma.lines, used.billed, [{ ...panel, quantity: 2, sourceKey: 'sku:p' }])).toEqual([]);
    expect(tooMuch(proforma.lines, used.billed, [{ ...panel, quantity: 3, sourceKey: 'sku:p' }])).toEqual(['Panel']);
  });
  it('an edit keeps the link, also when one item gets another name', () => {
    const before = [{ ...panel, sourceKey: 'sku:p' }, { ...cable, sourceKey: 'txt:cable work' }];
    expect(keepSource(before, [{ ...panel, quantity: 2 }, { description: 'New name', quantity: 1 }]).map((l) => l.sourceKey)).toEqual(['sku:p', 'txt:cable work']);
    expect(keepSource(before, [panel, cable, { description: 'Extra', quantity: 1 }])[2].sourceKey).toBeNull();
  });
  it('never makes a sale into a proforma, or a purchase into a sale', () => {
    expect(Object.values(TARGETS).flat()).not.toContain('proforma_invoice');
    expect(TARGETS.purchase_order).toBeUndefined();
  });
});
