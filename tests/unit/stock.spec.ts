/**
 * One stock figure: every change goes through StockService, orders take stock once and give it back,
 * projects only hold a part of the total.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { StockService, isGeneralProject, looksLikeService } from '../../apps/api/src/inventory/stock.service';
import { ItemsService } from '../../apps/api/src/inventory/items.service';
import { makeDb } from './helpers/memory-db';

const admin: any = { id: 'u1', tenantId: 't1', role: 'tenant_admin', name: 'Asha' };
const staff: any = { id: 'u2', tenantId: 't1', role: 'employee', name: 'Ravi' };

describe('Stock', () => {
  let db: ReturnType<typeof makeDb>;
  let stock: StockService;
  const tx = () => db.prisma;
  const base = { tenantId: 't1', skuId: 'cam', reason: 'test', user: admin };
  const total = () => db.t('stockItem').reduce((s, r) => s + r.quantityOnHand, 0);
  const reserved = () => db.t('stockItem').reduce((s, r) => s + r.quantityReserved, 0);
  const at = (w: string) => db.t('stockItem').find((r) => r.warehouseId === w)?.quantityOnHand ?? 0;
  const marked = (project: string) => db.t('projectStockPosition').find((p) => p.project === project)?.presentStock;

  beforeEach(() => {
    db = makeDb();
    stock = new StockService();
    const item = { tenantId: 't1', isService: false, costPrice: 100, avgCost: null, unit: 'Nos', deletedAt: null };
    db.t('sku').push({ ...item, id: 'cam', skuCode: 'CAM', name: 'Camera' }, { ...item, id: 'fit', skuCode: 'FIT', name: 'Installation', isService: true });
    db.t('warehouse').push({ id: 'w1', tenantId: 't1', name: 'Main', deletedAt: null }, { id: 'w2', tenantId: 't1', name: 'Site', deletedAt: null });
  });

  it('adds and removes part quantities and keeps the balance on every movement', async () => {
    await stock.move(tx(), { ...base, change: 10 });
    await stock.move(tx(), { ...base, change: -2.5 });
    expect(total()).toBe(7.5);
    expect(db.t('stockMovement').map((m) => [m.change, m.balanceAfter])).toEqual([[10, 10], [-2.5, 7.5]]);
  });

  it('never counts a service as stock', async () => {
    expect(await stock.move(tx(), { ...base, skuId: 'fit', change: 5 })).toEqual([]);
    expect(db.t('stockMovement')).toHaveLength(0);
    expect(looksLikeService('Installation & Commissioning')).toBe(true);
    expect(looksLikeService('4MP dome camera', '8525')).toBe(false);
    expect(looksLikeService('Yearly contract', '998714')).toBe(true);
  });

  it('takes goods from several warehouses when one is not enough', async () => {
    await stock.move(tx(), { ...base, change: 6, warehouseId: 'w1' });
    await stock.move(tx(), { ...base, change: 3, warehouseId: 'w2' });
    const effects = await stock.move(tx(), { ...base, change: -8 });
    expect(effects.map((e) => [e.warehouseId, e.qty])).toEqual([['w1', -6], ['w2', -2]]);
    await stock.undo(tx(), effects, { tenantId: 't1', reason: 'undo' });
    expect([at('w1'), at('w2')]).toEqual([6, 3]);
  });

  it('stops staff at zero, and lets only an administrator go below it', async () => {
    await stock.move(tx(), { ...base, change: 2 });
    await expect(stock.move(tx(), { ...base, user: staff, change: -3 })).rejects.toMatchObject({ response: { code: 'NOT_ENOUGH_STOCK' } });
    await expect(stock.move(tx(), { ...base, change: -3 })).rejects.toMatchObject({ response: { code: 'NOT_ENOUGH_STOCK_CONFIRM' } });
    expect(total()).toBe(2);
    await stock.move(tx(), { ...base, change: -3, allowNegative: true });
    expect(total()).toBe(-1);
  });

  it('refuses to take from one warehouse what only another has', async () => {
    await stock.move(tx(), { ...base, change: 5, warehouseId: 'w2' });
    await expect(stock.move(tx(), { ...base, change: -1, warehouseId: 'w1' })).rejects.toThrow('Not enough stock');
  });

  it('works out the average buying cost, and puts it back when the purchase is undone', async () => {
    await stock.move(tx(), { ...base, change: 10, unitCost: 100 });
    await stock.move(tx(), { ...base, change: 10, unitCost: 200 });
    expect(db.t('sku')[0].avgCost).toBe(150);
    await stock.move(tx(), { ...base, change: -10, unitCost: 200 });
    expect(db.t('sku')[0].avgCost).toBe(100);
  });

  it('a project holds part of the total, never more than there is', async () => {
    await stock.move(tx(), { ...base, change: 10, project: 'Metro' });
    await stock.move(tx(), { ...base, change: 5 });
    expect([total(), marked('Metro')]).toEqual([15, 10]);
    await stock.move(tx(), { ...base, change: -4, project: 'Metro' });
    expect([total(), marked('Metro')]).toEqual([11, 6]);
    await stock.move(tx(), { ...base, change: -8 }); // sold to someone else
    expect([total(), marked('Metro')]).toEqual([3, 3]);
    expect(db.t('stockMovement').at(-1)!.note).toContain('3 from Metro');
    expect(isGeneralProject('General Inventory')).toBe(true);
  });

  describe('orders', () => {
    const order = async (qty = 4) => {
      await stock.move(tx(), { ...base, change: 10 });
      db.t('order').push({ id: 'o1', tenantId: 't1', orderNumber: 'ORD-1', status: 'confirmed', stockApplied: null });
      db.t('orderLine').push({ orderId: 'o1', skuId: 'cam', quantity: qty }, { orderId: 'o1', skuId: 'fit', quantity: 1 });
      await stock.syncOrder(tx(), 'o1', admin);
    };
    const set = (status: string, opts = {}) => {
      db.t('order')[0].status = status;
      return stock.syncOrder(tx(), 'o1', admin, opts);
    };

    it('reserve when confirmed, leave when dispatched, and only once', async () => {
      await order();
      expect([total(), reserved()]).toEqual([10, 4]);
      await set('dispatched');
      expect([total(), reserved()]).toEqual([6, 0]);
      await set('delivered');
      await stock.syncOrder(tx(), 'o1', admin, { state: 'issued' }); // a second shipment
      expect([total(), reserved()]).toEqual([6, 0]);
    });

    it('give back the reservation or the goods when cancelled', async () => {
      await order();
      await set('cancelled');
      expect([total(), reserved()]).toEqual([10, 0]);
      await set('confirmed');
      await set('dispatched');
      await set('cancelled');
      expect([total(), reserved()]).toEqual([10, 0]);
    });

    it('follow a changed quantity, before and after dispatch', async () => {
      await order();
      db.t('orderLine')[0].quantity = 7;
      await stock.syncOrder(tx(), 'o1', admin);
      expect(reserved()).toBe(7);
      await set('dispatched');
      db.t('orderLine')[0].quantity = 5;
      await stock.syncOrder(tx(), 'o1', admin);
      expect([total(), reserved()]).toEqual([5, 0]);
    });

    it('do not touch stock again for orders shipped before this version', async () => {
      await stock.move(tx(), { ...base, change: 10 });
      db.t('order').push({ id: 'o1', tenantId: 't1', status: 'delivered', stockApplied: { state: 'issued', effects: [], legacy: true } });
      db.t('orderLine').push({ orderId: 'o1', skuId: 'cam', quantity: 4 });
      await stock.syncOrder(tx(), 'o1', admin);
      expect(total()).toBe(10);
    });

    it('cannot be dispatched by staff without stock; an administrator can agree to it', async () => {
      await order(12);
      db.t('order')[0].status = 'dispatched';
      await expect(stock.syncOrder(tx(), 'o1', staff, { allowNegative: true })).rejects.toMatchObject({ response: { code: 'NOT_ENOUGH_STOCK' } });
      db.t('stockItem')[0].quantityReserved = 12; // the failed attempt is rolled back by the real transaction
      await stock.syncOrder(tx(), 'o1', admin, { allowNegative: true });
      expect(total()).toBe(-2);
    });
  });

  describe('page actions', () => {
    let items: ItemsService;
    const act = (body: any, user = admin) => items.act({ skuId: 'cam', ...body }, user);
    beforeEach(() => {
      items = new ItemsService(db.prisma, { log: async () => undefined } as any, stock);
      items.get = async () => ({}) as any; // the reply is covered by the browser check
    });

    it('count sets the real quantity and records the difference', async () => {
      await act({ action: 'in', quantity: 8 });
      await act({ action: 'count', quantity: 5 });
      expect(total()).toBe(5);
      expect(db.t('stockMovement').at(-1)).toMatchObject({ type: 'adjustment', change: -3, balanceAfter: 5 });
    });

    it('marks for a project only what is free, without changing the total', async () => {
      await act({ action: 'in', quantity: 8 });
      await act({ action: 'mark', quantity: 6, project: 'Metro' });
      expect([total(), marked('Metro')]).toEqual([8, 6]);
      await expect(act({ action: 'mark', quantity: 3, project: 'Campus' })).rejects.toThrow('Only 2 Nos');
      await act({ action: 'unmark', quantity: 1, project: 'metro' });
      expect([total(), marked('Metro')]).toEqual([8, 5]);
      await act({ action: 'issue', quantity: 5, project: 'Metro' });
      expect([total(), marked('Metro')]).toEqual([3, 0]);
    });

    it('asks for what is missing', async () => {
      await expect(act({ action: 'in', quantity: 0 })).rejects.toThrow('more than zero');
      await expect(act({ action: 'out', quantity: 1 })).rejects.toThrow('reason');
      await expect(act({ action: 'issue', quantity: 1, project: 'General Inventory' })).rejects.toThrow('Choose the project');
      await expect(act({ action: 'in', skuId: 'fit', quantity: 1 })).rejects.toThrow('service');
    });
  });
});
