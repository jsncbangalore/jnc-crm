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
