import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { AuditService } from '../audit/audit.service';
import { isTenantAdminRole } from '../common/roles-permissions';
import { requireTenantId } from '../common/tenant.util';
import { StockService, roundQty } from './stock.service';
import { seesCost } from './items.service';
import { canMake, stockFigures } from './stock-figures.util';
import { MakeProductDto, SavePartsDto } from './dto/item.dto';
import { SavePartsListDto } from './dto/parts-list.dto';
import { addByName, codeMaker, itemFinder, lockNewItems, plainName } from './new-items.util';

const TX = { timeout: 30000, maxWait: 10000 };
const money = (n: number) => Math.round(n * 100) / 100;
const part = { select: { id: true, skuCode: true, name: true, unit: true, isService: true, avgCost: true, costPrice: true, deletedAt: true } } as const;

/** A product is an item with a parts list for one piece. */
@Injectable()
export class ProductsService {
  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
    private stock: StockService,
  ) {}

  async list(user: ScopedUser, id?: string) {
    const tenantId = requireTenantId(user);
    const rows = await this.prisma.sku.findMany({
      where: { tenantId, deletedAt: null, parts: { some: {} }, ...(id ? { id } : {}) },
      include: { parts: { include: { sku: part }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }, photo: true },
      orderBy: { name: 'asc' },
      take: 1000,
    });
    const fig = await stockFigures(this.prisma, tenantId, [...new Set(rows.flatMap((r) => [r.id, ...r.parts.map((p) => p.skuId)]))]);
    const cost = seesCost(user);
    return rows.map((r) => {
      const parts = r.parts.map((p) => ({
        skuId: p.skuId,
        skuCode: p.sku.skuCode,
        name: p.sku.name,
        unit: p.sku.unit || 'Nos',
        isService: p.sku.isService,
        deleted: Boolean(p.sku.deletedAt),
        quantity: p.quantity,
        free: p.sku.isService ? null : fig.free(p.skuId),
        onHand: p.sku.isService ? null : fig.onHand(p.skuId),
        cost: cost ? money((p.sku.avgCost ?? p.sku.costPrice ?? 0) * p.quantity) : null,
      }));
      return {
        id: r.id,
        skuCode: r.skuCode,
        name: r.name,
        category: r.category,
        unit: r.unit || 'Nos',
        photo: r.photo?.data || null,
        unitPrice: r.unitPrice,
        onHand: fig.onHand(r.id),
        parts,
        canMake: canMake(parts, fig.free),
        cost: cost ? money(parts.reduce((s, p) => s + (p.cost || 0), 0)) : null,
      };
    });
  }

  /** The whole list is saved at once. An empty list makes it a normal item again. */
  async saveParts(id: string, dto: SavePartsDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const product = await this.prisma.sku.findFirst({ where: { id, tenantId, deletedAt: null } });
    if (!product) throw new NotFoundException('Item not found.');
    if (product.isService) throw new BadRequestException('A service has no parts list. Choose an item that is goods.');
    const ids = dto.parts.map((p) => p.skuId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('An item is on the list twice. Put the whole quantity on one line.');
    if (ids.includes(id)) throw new BadRequestException('A product cannot be a part of itself.');
    if (ids.length) {
      const found = await this.prisma.sku.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, name: true, _count: { select: { parts: true } } } });
      if (found.length !== ids.length) throw new BadRequestException('An item on the list was not found. Refresh the page.');
      const nested = found.find((f) => f._count.parts > 0);
      if (nested) throw new BadRequestException(`"${nested.name}" is a product with its own parts list, so it cannot be a part. Add its parts instead.`);
      const inside = await this.prisma.skuPart.findFirst({ where: { skuId: id, product: { deletedAt: null } }, include: { product: { select: { name: true } } } });
      if (inside) throw new BadRequestException(`"${product.name}" is a part of "${inside.product.name}", so it cannot have its own parts list.`);
    }
    const now = Date.now();
    await this.prisma.$transaction(async (tx: any) => {
      const before = await tx.skuPart.findMany({ where: { productId: id }, select: { skuId: true, quantity: true } });
      await tx.skuPart.deleteMany({ where: { productId: id } });
      // One millisecond apart keeps the order the person chose
      await tx.skuPart.createMany({ data: dto.parts.map((p, n) => ({ productId: id, skuId: p.skuId, quantity: roundQty(p.quantity), createdAt: new Date(now + n) })) });
      await this.log(tx, user, 'PRODUCT_PARTS_CHANGED', id, { name: product.name, parts: dto.parts }, { parts: before });
    }, TX);
    return (await this.list(user, id))[0] || null;
  }

  /**
   * A list as people have it: names and perhaps quantities, no codes or prices. Items that are not there yet are added.
   * materials: the quantity is what is in stock now. product: the rows become the parts list of one product.
   */
  async saveList(dto: SavePartsListDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const making = dto.kind === 'product';
    if (making && !dto.productId && !dto.productName?.trim()) throw new BadRequestException('Enter the product these parts make.');
    if (making && dto.rows.some((r) => !((r.quantity ?? 0) > 0))) throw new BadRequestException('Each part needs a quantity more than zero.');
    return this.prisma.$transaction(async (tx: any) => {
      await lockNewItems(tx, tenantId);
      const makeCode = await codeMaker(tx, tenantId);
      const find = await itemFinder(tx, tenantId, making ? [...dto.rows, { skuId: dto.productId, name: dto.productName }] : dto.rows);

      const added: string[] = [];
      const made = new Map<string, string>();
      const rows = new Map<string, number | undefined>();
      const addRow = async (r: (typeof dto.rows)[number]) => {
        let id = find(r) || made.get(plainName(r.name || ''));
        if (!id) {
          id = (await addByName(tx, tenantId, makeCode, r.name!.trim(), { category: r.category?.trim(), unit: r.unit?.trim(), goods: true })).id as string;
          made.set(plainName(r.name!), id);
          added.push(id);
        }
        // The same item twice: the quantities are added up
        rows.set(id, r.quantity === undefined ? rows.get(id) : roundQty((rows.get(id) || 0) + r.quantity));
      };

      if (!making) {
        for (const r of dto.rows) await addRow(r);
        const services = new Set((await tx.sku.findMany({ where: { id: { in: [...rows.keys()] }, isService: true }, select: { id: true } })).map((s: any) => s.id));
        const main = await tx.warehouse.findFirst({ where: { tenantId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
        let counted = 0;
        for (const id of [...rows.keys()].sort()) {
          const quantity = rows.get(id);
          if (quantity === undefined || services.has(id)) continue;
          const there = main ? await tx.stockItem.findMany({ where: { skuId: id, warehouseId: main.id }, select: { quantityOnHand: true } }) : [];
          const change = roundQty(quantity - there.reduce((s: number, i: any) => s + i.quantityOnHand, 0));
          if (change) await this.stock.move(tx, { tenantId, skuId: id, warehouseId: main?.id, change, type: 'adjustment', reason: 'Counted, from a list', user });
          counted++;
        }
        await this.log(tx, user, 'MATERIALS_LISTED', [...rows.keys()][0], { items: rows.size, added: added.length, counted });
        return { id: null, name: null, items: rows.size, added: added.length, counted };
      }

      let productId = find({ skuId: dto.productId, name: dto.productName });
      const product = productId
        ? await tx.sku.findFirst({ where: { id: productId, tenantId } })
        : await addByName(tx, tenantId, makeCode, dto.productName!.trim(), { category: 'Products', goods: true });
      productId = product.id as string;
      if (product.isService) throw new BadRequestException(`"${product.name}" is a service, so it cannot be made from parts.`);
      made.set(plainName(product.name), productId);
      for (const r of dto.rows) await addRow(r);
      if (rows.has(productId)) throw new BadRequestException('A product cannot be a part of itself.');
      const nested = await tx.sku.findFirst({ where: { id: { in: [...rows.keys()] }, parts: { some: {} } }, select: { name: true } });
      if (nested) throw new BadRequestException(`"${nested.name}" is a product with its own parts list, so it cannot be a part. Add its parts instead.`);
      const inside = await tx.skuPart.findFirst({ where: { skuId: productId, product: { deletedAt: null } }, include: { product: { select: { name: true } } } });
      if (inside) throw new BadRequestException(`"${product.name}" is a part of "${inside.product.name}", so it cannot have its own parts list.`);
      const before = await tx.skuPart.findMany({ where: { productId }, select: { skuId: true, quantity: true } });
      await tx.skuPart.deleteMany({ where: { productId } });
      const now = Date.now();
      await tx.skuPart.createMany({ data: [...rows].map(([skuId, quantity], n) => ({ productId, skuId, quantity: quantity!, createdAt: new Date(now + n) })) });
      await this.log(tx, user, 'PRODUCT_PARTS_CHANGED', productId, { name: product.name, parts: [...rows].map(([skuId, quantity]) => ({ skuId, quantity })) }, { parts: before });
      return { id: productId, name: product.name, items: rows.size, added: added.length, counted: 0 };
    }, TX);
  }

  /** Make: parts go out of stock and the product comes in. Take apart: the other way round. */
  async make(id: string, dto: MakeProductDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const qty = roundQty(dto.quantity);
    const sign = dto.takeApart ? -1 : 1;
    await this.prisma.$transaction(async (tx: any) => {
      const product = await tx.sku.findFirst({ where: { id, tenantId, deletedAt: null }, include: { parts: { include: { sku: part } } } });
      if (!product?.parts.length) throw new NotFoundException('This product has no parts list.');
      if (product.isService) throw new BadRequestException('This item was changed to a service, so it cannot be made for stock.');
      const gone = product.parts.find((p: any) => p.sku.deletedAt);
      if (gone) throw new BadRequestException(`"${gone.sku.name}" was deleted from the inventory. Change the parts list first.`);
      const base = {
        tenantId,
        warehouseId: dto.warehouseId || null,
        note: [`${qty} x ${product.name}`, dto.note?.trim()].filter(Boolean).join('. '),
        referenceType: 'assembly',
        referenceId: id,
        user,
        allowNegative: Boolean(dto.allowNegativeStock) && isTenantAdminRole(user.role),
      };
      // The same order every time, so two people making things at once cannot block each other
      const parts = product.parts.filter((p: any) => !p.sku.isService).sort((a: any, b: any) => (a.skuId < b.skuId ? -1 : 1));
      const movePart = async () => {
        for (const p of parts) {
          await this.stock.move(tx, { ...base, skuId: p.skuId, change: -sign * roundQty(p.quantity * qty), reason: sign > 0 ? 'Used to make a product' : 'Product taken apart' });
        }
      };
      const moveProduct = () =>
        this.stock.move(tx, {
          ...base,
          skuId: id,
          change: sign * qty,
          reason: sign > 0 ? 'Product made' : 'Product taken apart',
          // What one piece cost us: its parts and its services
          unitCost: sign > 0 ? money(product.parts.reduce((s: number, p: any) => s + (p.sku.avgCost ?? p.sku.costPrice ?? 0) * p.quantity, 0)) : undefined,
        });
      if (sign > 0) {
        await movePart();
        await moveProduct();
      } else {
        await moveProduct();
        await movePart();
      }
      await this.log(tx, user, sign > 0 ? 'PRODUCT_MADE' : 'PRODUCT_TAKEN_APART', id, { name: product.name, quantity: qty });
    }, TX);
    return (await this.list(user, id))[0];
  }

  private log(tx: any, user: ScopedUser, action: string, entityId: string, afterState: any, beforeState?: any) {
    return this.auditService.log(
      { tenantId: requireTenantId(user), actorId: user.id, actorName: (user as any).name || user.employeeCode, action, entityName: 'Sku', entityId, beforeState, afterState } as any,
      tx,
    );
  }
}
