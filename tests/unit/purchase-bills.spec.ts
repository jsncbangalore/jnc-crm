/**
 * Purchase bills: totals and GST type, one save path for bill + stock + ledger, edit, cancel, duplicates, payment check.
 * Uses an in-memory stand-in for Prisma, so it runs without a database. The real ledger posting code is used.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { calculateBill, isInterState } from '../../apps/api/src/inventory/bill-calculator';
import { BillsService } from '../../apps/api/src/inventory/bills.service';
import { StockService } from '../../apps/api/src/inventory/stock.service';
import { PostingService } from '../../apps/api/src/ledger/posting.service';
import { Row, makeDb } from './helpers/memory-db';

const user: any = { id: 'u1', tenantId: 't1', role: 'tenant_admin', name: 'Asha' };
const cable = (over: Row = {}) => ({ kind: 'goods', skuCode: 'CBL-1', name: 'Cable', quantity: 10, unitPrice: 100, taxRate: 18, ...over });

describe('Bill totals', () => {
  it('keeps 0% GST at 0% and mixes rates per item', () => {
    const c = calculateBill(
      [{ quantity: 2, unitPrice: 50, taxRate: 0 }, { quantity: 1, unitPrice: 200, taxRate: 5, discountPct: 10 }, { quantity: 1, unitPrice: 100, taxRate: 40 }],
      { interState: false },
    );
    expect(c.lines[0].taxAmount).toBe(0);
    expect(c.lines[1]).toMatchObject({ subtotal: 180, taxAmount: 9 });
    expect(c.subtotal).toBe(380);
    expect(c.totalTax).toBe(49);
    expect(c.cgst + c.sgst).toBe(49);
    expect(c.igst).toBe(0);
    expect(c.grandTotal).toBe(429);
  });

  it('splits an odd paisa of tax without losing it', () => {
    const c = calculateBill([{ quantity: 1, unitPrice: 0.5, taxRate: 18 }], { interState: false });
    expect(c.totalTax).toBe(0.09);
    expect(Number((c.cgst + c.sgst).toFixed(2))).toBe(0.09);
  });

  it('uses IGST only when the two states are known and differ', () => {
    expect(isInterState({ gstin: '29ABCDE1234F1Z5' }, { gstin: '27ABCDE1234F1Z5' })).toBe(true);
    expect(isInterState({ state: 'Karnataka' }, { gstin: '29ABCDE1234F1Z5' })).toBe(false);
    expect(isInterState({ state: 'Karnataka' }, { state: 'Tamil Nadu' })).toBe(true);
    expect(isInterState({ state: 'Karnataka' }, {})).toBe(false);
  });
});

describe('Purchase bills', () => {
  let db: ReturnType<typeof makeDb>;
  let bills: BillsService;
  let audit: any[];

  const body = (over: Row = {}): any => ({
    status: 'posted', supplierId: 's1', invoiceNumber: 'INV-1', invoiceDate: '2026-12-01', items: [cable()], ...over,
  });
  const onHand = () => db.t('stockItem').reduce((s, r) => s + r.quantityOnHand, 0);
  const projectStock = () => db.t('projectStockPosition').reduce((s, r) => s + r.presentStock, 0);
  const owed = (partyId = 's1') =>
    db.t('ledgerEntry').filter((e) => e.partyId === partyId).reduce((s, e) => s + Number(e.credit) - Number(e.debit), 0);

  beforeEach(() => {
    db = makeDb();
    audit = [];
    db.t('tenant').push({ id: 't1', gstin: '29ABCDE1234F1Z5', state: 'Karnataka' });
    db.t('warehouse').push({ id: 'w1', tenantId: 't1', name: 'Main', deletedAt: null });
    db.t('supplier').push(
      { id: 's1', tenantId: 't1', name: 'Deccan', gstin: '29AAAAA0000A1Z5', paymentTermsDays: 30, deletedAt: null },
      { id: 's2', tenantId: 't1', name: 'Mumbai Parts', gstin: '27AAAAA0000A1Z5', paymentTermsDays: null, deletedAt: null },
    );
    bills = new BillsService(db.prisma, { log: async (e: any) => audit.push(e) } as any, new PostingService(db.prisma), new StockService());
  });

  it('saves many items as unpaid, adds stock once and posts what is owed', async () => {
    const b = await bills.create(
      body({ items: [cable(), cable({ skuCode: 'SW-2', name: 'Switch', quantity: 5, unitPrice: 20, taxRate: 0 }), { kind: 'service', name: 'Freight', quantity: 1, unitPrice: 50, taxRate: 18 }] }),
      user,
    );
    expect(b.paymentStatus).toBe('unpaid');
    expect(b.grandTotal).toBe(1339); // 1180 + 100 + 59
    expect(b.balance).toBe(1339);
    expect(onHand()).toBe(15);
    expect(projectStock()).toBe(15);
    expect(owed()).toBe(1339);
    expect(new Date(b.dueDate).toISOString().slice(0, 10)).toBe('2026-12-31'); // supplier terms: 30 days
    expect(audit[0].action).toBe('BILL_CREATED');
  });

  it('charges IGST for a supplier in another state', async () => {
    const b = await bills.create(body({ supplierId: 's2' }), user);
    expect(b).toMatchObject({ igst: 180, cgst: 0, sgst: 0 });
  });

  it('refuses the same number from the same supplier in the same year, and allows another supplier', async () => {
    await bills.create(body(), user);
    await expect(bills.create(body({ invoiceNumber: 'inv-1' }), user)).rejects.toMatchObject({ response: { code: 'DUPLICATE_BILL' } });
    expect(onHand()).toBe(10);
    await expect(bills.create(body({ supplierId: 's2' }), user)).resolves.toBeTruthy();
    await expect(bills.create(body({ invoiceDate: '2026-03-31' }), user)).resolves.toBeTruthy();
  });

  it('keeps drafts out of stock and ledger until they are saved', async () => {
    const d = await bills.create({ status: 'draft', items: [cable()] } as any, user);
    expect(d.status).toBe('draft');
    expect(onHand()).toBe(0);
    expect(db.t('ledgerEntry')).toHaveLength(0);
    const b = await bills.update(d.id, body(), user);
    expect(b.status).toBe('posted');
    expect(onHand()).toBe(10);
    expect(owed()).toBe(1180);
  });

  it('asks for supplier, number, date and quantity before saving', async () => {
    await expect(bills.create(body({ supplierId: undefined }), user)).rejects.toThrow('Choose the supplier');
    await expect(bills.create(body({ invoiceNumber: ' ' }), user)).rejects.toThrow('bill number');
    await expect(bills.create(body({ invoiceDate: undefined }), user)).rejects.toThrow('bill date');
    await expect(bills.create(body({ items: [cable({ quantity: 0 })] }), user)).rejects.toThrow('quantity');
    await expect(bills.create(body({ dueDate: '2026-11-01' }), user)).rejects.toThrow('due date');
  });

  it('editing changes stock and ledger by the difference only', async () => {
    const b = await bills.create(body(), user);
    const e = await bills.update(b.id, body({ items: [cable({ quantity: 4 })] }), user);
    expect(e.grandTotal).toBe(472);
    expect(onHand()).toBe(4);
    expect(projectStock()).toBe(4);
    expect(owed()).toBe(472);
    expect(db.t('ledgerEntry')).toHaveLength(1);
  });

  it('moves the debt when the supplier is corrected', async () => {
    const b = await bills.create(body(), user);
    await bills.update(b.id, body({ supplierId: 's2' }), user);
    expect(owed('s1')).toBe(0);
    expect(owed('s2')).toBe(1180);
  });

  it('cancelling takes back stock and ledger and keeps the record', async () => {
    const b = await bills.create(body(), user);
    await bills.cancel(b.id, 'Wrong bill', user);
    expect(onHand()).toBe(0);
    expect(projectStock()).toBe(0);
    expect(owed()).toBe(0);
    expect((await bills.list(user)).total).toBe(0);
    expect((await bills.list(user, { includeCancelled: '1' })).data[0].status).toBe('cancelled');
    await expect(bills.create(body(), user)).resolves.toBeTruthy(); // the number is free again
  });

  it('will not cancel when goods are used, and changes nothing', async () => {
    const b = await bills.create(body(), user);
    db.t('stockItem')[0].quantityOnHand = 3;
    await expect(bills.cancel(b.id, '', user)).rejects.toMatchObject({ response: { code: 'STOCK_ALREADY_USED' } });
    expect(onHand()).toBe(3);
    expect(projectStock()).toBe(10);
    expect(owed()).toBe(1180);
  });

  it('protects bills that have payments', async () => {
    const b = await bills.create(body(), user);
    db.t('paymentAllocation').push({ id: 'a1', purchaseBillId: b.id, amount: 500 });
    await expect(bills.cancel(b.id, '', user)).rejects.toMatchObject({ response: { code: 'BILL_HAS_PAYMENTS' } });
    await expect(bills.update(b.id, body({ supplierId: 's2' }), user)).rejects.toThrow('supplier cannot be changed');
    await expect(bills.update(b.id, body({ items: [cable({ quantity: 1 })] }), user)).rejects.toThrow('already paid');
    const e = await bills.update(b.id, body({ items: [cable({ quantity: 9 })] }), user);
    expect(e).toMatchObject({ paymentStatus: 'partial', balance: 562 });
  });

  it('old bills: asks whether "paid" is true, and never adds their stock again', async () => {
    db.t('purchaseBill').push({
      id: 'old1', tenantId: 't1', supplierId: 's1', vendorName: 'Deccan', invoiceNumber: 'OLD', invoiceDateReal: new Date('2026-06-01'),
      status: 'posted', billType: 'stock', paymentStatus: 'paid', grandTotal: 118, items: [], stockApplied: null, paymentCheckedAt: null, deletedAt: null, createdAt: new Date(),
    });
    expect((await bills.list(user)).data[0].needsPaymentCheck).toBe(true);
    await bills.update('old1', body({ invoiceNumber: 'OLD', invoiceDate: '2026-06-01' }), user);
    expect(onHand()).toBe(0);
    const b = await bills.checkPayment('old1', false, user);
    expect(b).toMatchObject({ paymentStatus: 'unpaid', needsPaymentCheck: false, balance: 1180 });
    expect(owed()).toBe(1180);
    expect((await bills.cancel('old1', '', user)).stockReversed).toBe(false);
  });

  it('refuses to change a bill in a locked accounting period', async () => {
    const b = await bills.create(body(), user);
    db.t('ledgerLock').push({ tenantId: 't1', lockedUntil: new Date('2026-12-05') });
    await expect(bills.update(b.id, body({ items: [cable({ quantity: 1 })] }), user)).rejects.toThrow('locked');
    expect(onHand()).toBe(10);
    await expect(bills.update(b.id, body({ notes: 'Checked' }), user)).resolves.toBeTruthy();
  });

  it('the older "component purchase" call now links a supplier, stays unpaid and keeps 0% GST', async () => {
    const { bill } = await bills.componentPurchase(
      { skuCode: 'X-1', name: 'Relay', quantity: 2, unitPrice: 10, taxRate: 0, project: 'P1', supplierName: 'deccan', invoiceNumber: 'C-1' },
      user,
    );
    expect(bill).toMatchObject({ supplierId: 's1', paymentStatus: 'unpaid', totalTax: 0, grandTotal: 20 });
    expect(owed()).toBe(20);
  });
});
