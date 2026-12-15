import { describe, expect, it } from 'vitest';
import { couriersFrom, customersFrom, itemsFrom, textsFrom } from '../../apps/api/src/remember/remember.util';

const day = (n: number) => new Date(2026, 0, n);

describe('what was typed before', () => {
  it('takes the newest details and fills gaps from older papers', () => {
    const [c] = customersFrom([{ at: day(1), name: 'Ravi', phone: '9822011223', gstin: 'G1', paymentTerms: 'NET 30' }, { at: day(2), name: ' ravi ', phone: '+919822011223', gstin: 'G2' }], []);
    expect(c).toMatchObject({ id: null, name: 'ravi', phone: '+919822011223', gstin: 'G2', paymentTerms: 'NET 30' });
  });
  it('never mixes two people with one name', () => {
    const got = customersFrom([{ at: day(1), name: 'Ravi', phone: '9822011223', gstin: 'G1' }, { at: day(2), name: 'Ravi', phone: '9822099999' }], []);
    expect(got).toHaveLength(2);
    expect(got[0].gstin).toBeUndefined();
  });
  it('joins a paper without a link to the one customer with that name, and leaves archived customers out', () => {
    const companies = [{ id: 'a', name: 'Acme Ltd', deleted: false }, { id: 'b', name: 'Old Co', deleted: true }];
    expect(customersFrom([{ at: day(1), name: 'ACME  ltd' }, { at: day(2), customerId: 'a', name: 'Acme' }, { at: day(3), name: 'Old Co' }], companies)).toEqual([{ id: 'a', name: 'Acme Ltd' }]);
  });
  it('does not guess between two customers with one name', () => {
    const twins = [{ id: 'a', name: 'Acme', deleted: false }, { id: 'b', name: 'acme', deleted: false }];
    expect(customersFrom([{ at: day(1), name: 'Acme' }], twins)[0].id).toBeNull();
  });
  it('forgets filler addresses and empty phone numbers', () => {
    const [c] = customersFrom([{ at: day(1), name: 'A', state: 'Kerala', billingAddress: 'Kerala, India', phone: '0000000000' }], []);
    expect(c.billingAddress).toBeUndefined();
    expect(c.phone).toBeUndefined();
  });
  it('keeps own items once, with the newest price, without inventory items', () => {
    const got = itemsFrom([{ description: 'Cable work\n2 floors', unitPrice: 2000, unit: 'Roll', hsnCode: null }, { description: 'cable  WORK', unitPrice: 1500 }, { description: 'Panel', unitPrice: 1 }], new Set(['panel']));
    expect(got).toEqual([{ name: 'Cable work', description: 'Cable work\n2 floors', hsnCode: '', unit: 'Roll', unitPrice: 2000, taxRate: 18 }]);
  });
  it('turns a tracking link into a pattern', () => {
    expect(couriersFrom([{ courierName: 'DTDC', trackingNumber: 'A1234567', trackingUrl: null }, { courierName: 'dtdc ', trackingNumber: 'B7654321', trackingUrl: 'https://t.in/?n=B7654321' }])).toEqual([{ name: 'DTDC', link: 'https://t.in/?n={awb}' }]);
  });
  it('keeps each text once', () => expect(textsFrom(['a', ' A ', '', null, 'b'])).toEqual(['a', 'b']));
});
