import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { AuditService } from '../audit/audit.service';
import { PostingService } from '../ledger/posting.service';
import { getIndianFinancialYear } from '../ledger/ledger.service';
import { requireTenantId } from '../common/tenant.util';
import { sanitizeHtml, stripAllHtml } from '../common/html-sanitize.util';
import { cleanSku, validateSku } from '../common/shared-validation';
import { validateUploadedFile } from '../common/file-validator';
import { calculateBill, isInterState, round2 } from './bill-calculator';
import { SaveBillDto, SaveBillLineDto } from './dto/bill.dto';
import { StockService, markFields, roundQty } from './stock.service';
import { projectNameFor } from '../projects/project-link.util';

/** What one bill line added to stock, kept on the bill so the same amount can be taken back. */
type StockEffect =
  | { kind: 'warehouse'; skuId: string; warehouseId: string; qty: number; name: string; cost?: number }
  | { kind: 'position'; positionId: string; qty: number; name: string };

/** Only for the older purchase endpoints, which may know the supplier by name alone. */
type SaveOptions = { supplierName?: string; supplierGstin?: string };

const DOC_PREFIX = '/api/v1/inventory/purchase-documents/';
const TX = { timeout: 30000, maxWait: 10000 };
const DAY = 86400000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const paidOn = (bill: any) => round2((bill.allocations || []).reduce((s: number, a: any) => s + Number(a.amount), 0));

/**
 * The one way a purchase bill is saved, changed or cancelled.
 * Bill, stock and supplier ledger change together in one transaction, or not at all.
 */
@Injectable()
export class BillsService {
  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
    private postingService: PostingService,
    private stock: StockService,
  ) {}

  // ─── Read ────────────────────────────────────────────────────────────────

  async list(user: ScopedUser, query: any = {}) {
    const tenantId = requireTenantId(user);
    const withCancelled = query.includeCancelled === '1' || query.includeCancelled === 'true';
    const where: any = {
      tenantId,
      // Cancelled bills carry deletedAt so payment and ledger screens ignore them; this page can still show them
      ...(withCancelled ? { OR: [{ deletedAt: null }, { status: 'cancelled' }] } : { deletedAt: null }),
    };
    if (query.search) {
      const contains = { contains: String(query.search).trim(), mode: 'insensitive' };
      where.AND = [{ OR: ['invoiceNumber', 'vendorName', 'vendorGstin', 'project'].map((f) => ({ [f]: contains })) }];
    }
    const rows = await this.prisma.purchaseBill.findMany({
      where,
      include: { allocations: { select: { amount: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return { data: rows.map((b) => this.present(b)), total: rows.length };
  }

  async get(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const bill = await this.prisma.purchaseBill.findFirst({
      where: { id, tenantId, OR: [{ deletedAt: null }, { status: 'cancelled' }] },
      include: {
        allocations: {
          include: { supplierPayment: { select: { paymentNumber: true, paymentDate: true, paymentMethod: true } } },
          orderBy: { createdAt: 'asc' },
        },
        createdBy: { select: { name: true } },
      },
    });
    if (!bill) throw new NotFoundException('Bill not found.');
    const history = await this.prisma.auditLog.findMany({
      where: { tenantId, entityName: 'PurchaseBill', entityId: id },
      orderBy: { timestamp: 'desc' },
      take: 50,
      include: { actor: { select: { name: true } } },
    });
    const { createdBy, ...rest } = bill;
    return {
      ...this.present(rest),
      createdByName: createdBy?.name || null,
      payments: bill.allocations.map((a) => ({
        id: a.id,
        amount: Number(a.amount),
        number: a.supplierPayment?.paymentNumber || null,
        date: a.supplierPayment?.paymentDate || a.createdAt,
        method: a.supplierPayment?.paymentMethod || null,
      })),
      history: history.map((h) => ({
        id: h.id,
        action: h.action,
        by: h.actor?.name || h.actorName || null,
        at: h.timestamp,
        before: h.beforeState,
        after: h.afterState,
      })),
    };
  }

  /** Everything the bill form needs in one call, so people with only the Bills page can use it. */
  async formData(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const live = { tenantId, deletedAt: null };
    const [tenant, suppliers, skus, warehouses, projects] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { gstin: true, state: true } }),
      this.prisma.supplier.findMany({
        where: { ...live, isActive: true },
        select: { id: true, name: true, gstin: true, state: true, paymentTermsDays: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.sku.findMany({
        where: live,
        select: { id: true, skuCode: true, name: true, hsnCode: true, unit: true, packageType: true, costPrice: true, taxRate: true },
        orderBy: { name: 'asc' },
        take: 5000,
      }),
      this.prisma.warehouse.findMany({ where: live, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.project.findMany({ where: { tenantId, archivedAt: null }, select: { name: true }, orderBy: { name: 'asc' } }),
    ]);
    return {
      company: { gstin: tenant?.gstin || null, state: tenant?.state || null },
      suppliers,
      skus,
      warehouses,
      projects: ['General Inventory', ...projects.map((p) => p.name)],
    };
  }

  private present(b: any) {
    const paid = paidOn(b);
    const markedPaid = b.paymentStatus === 'paid';
    const { allocations, rawText, stockApplied, ...rest } = b;
    const posted = (b.status || 'posted') === 'posted';
    return {
      ...rest,
      paidAmount: markedPaid ? Number(b.grandTotal) : paid,
      balance: !posted || markedPaid ? 0 : Math.max(0, round2(Number(b.grandTotal) - paid)),
      // Saved as "paid" by the old form, with no payment behind it: a person has to say whether it really was
      needsPaymentCheck: posted && markedPaid && paid === 0 && Number(b.grandTotal) > 0 && !b.paymentCheckedAt,
      stockTracked: stockApplied != null,
    };
  }

  // ─── Create / edit ───────────────────────────────────────────────────────

  async create(dto: SaveBillDto, user: ScopedUser, opts: SaveOptions = {}) {
    const tenantId = requireTenantId(user);
    return this.prisma.$transaction(async (tx: any) => {
      const p = await this.prepare(tx, tenantId, dto, opts, user);
      let bill = await tx.purchaseBill.create({
        data: { ...p.data, tenantId, paymentStatus: 'unpaid', createdById: user?.id || null },
      });
      if (p.data.status === 'posted') {
        const applied = await this.applyStock(tx, tenantId, bill, p.lines, p.warehouseId, user);
        bill = await tx.purchaseBill.update({
          where: { id: bill.id },
          data: { items: applied.items, stockApplied: applied.effects },
        });
        await this.postingService.postPurchaseBill(bill, user, tx);
      }
      await this.audit(tx, user, tenantId, p.data.status === 'draft' ? 'BILL_DRAFT_SAVED' : 'BILL_CREATED', bill.id, null, bill);
      return this.present(bill);
    }, TX);
  }

  async update(id: string, dto: SaveBillDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    return this.prisma.$transaction(async (tx: any) => {
      const old = await tx.purchaseBill.findFirst({ where: { id, tenantId, deletedAt: null }, include: { allocations: true } });
      if (!old) throw new NotFoundException('Bill not found.');
      if (old.billType === 'freight') {
        throw new BadRequestException('A courier bill is tied to its shipments. Cancel it and enter it again to change it.');
      }
      if (old.status === 'posted' && dto.status === 'draft') throw new BadRequestException('A saved bill cannot go back to draft.');

      const p = await this.prepare(tx, tenantId, { ...dto, status: dto.status || old.status }, {}, user, old);
      const paid = paidOn(old);
      if (paid > 0 && p.data.supplierId !== old.supplierId) {
        throw new BadRequestException('Payments are recorded on this bill, so the supplier cannot be changed.');
      }
      if (paid > 0 && p.data.grandTotal < paid - 0.01) {
        throw new BadRequestException(`₹${paid.toFixed(2)} is already paid on this bill, so the total cannot be less than that.`);
      }

      const data: any = { ...p.data };
      const posting = data.status === 'posted';
      // Posted before stock was tracked per bill: adding stock now could count the goods twice
      const untracked = old.status === 'posted' && old.stockApplied == null;
      if (posting && !untracked) {
        const before = (old.stockApplied as StockEffect[]) || [];
        await this.changeStock(tx, tenantId, before, -1, old, user, `Bill ${old.invoiceNumber} edited: old quantity taken back`);
        const applied = await this.applyStock(tx, tenantId, { ...old, ...data }, p.lines, p.warehouseId, user);
        await this.assertStockNotNegative(tx, tenantId, [...before, ...applied.effects], 'change');
        data.items = applied.items;
        data.stockApplied = applied.effects;
      }
      // "Paid" with no payment behind it came from the old form: leave it for the payment check
      const handPaid = old.paymentStatus === 'paid' && paid === 0;
      if (!handPaid) data.paymentStatus = paid <= 0 ? 'unpaid' : paid >= data.grandTotal - 0.01 ? 'paid' : 'partial';

      const { allocations, ...before } = old;
      const bill = await tx.purchaseBill.update({ where: { id }, data });
      if (posting) await this.postingService.repostPurchaseBill(bill, user, tx, { createIfMissing: !handPaid });
      await this.audit(tx, user, tenantId, old.status === 'draft' && posting ? 'BILL_CREATED' : 'BILL_EDITED', id, before, bill);
      return this.present({ ...bill, allocations });
    }, TX);
  }

  /** Checks the input and works out every stored figure. Totals are always calculated here, never taken from the caller. */
  private async prepare(tx: any, tenantId: string, dto: SaveBillDto, opts: SaveOptions, user: ScopedUser, old?: any) {
    const draft = dto.status === 'draft';
    const invoiceNumber = stripAllHtml(dto.invoiceNumber || '').trim();

    let supplier: any = null;
    if (dto.supplierId) {
      supplier = await tx.supplier.findFirst({ where: { id: dto.supplierId, tenantId, deletedAt: null } });
      if (!supplier) throw new BadRequestException('The supplier was not found. Choose another one.');
    } else if (opts.supplierName?.trim()) {
      const name = stripAllHtml(opts.supplierName).trim();
      supplier = await tx.supplier.findFirst({ where: { tenantId, deletedAt: null, name: { equals: name, mode: 'insensitive' } } });
      supplier ||= await tx.supplier.create({
        data: { tenantId, name, gstin: opts.supplierGstin || null, createdById: user?.id || null },
      });
    }

    const lines = (dto.items || [])
      .map((l) => ({
        ...l,
        name: stripAllHtml(l.name || '').trim(),
        project: stripAllHtml(l.project || '').trim() || 'General Inventory',
      }))
      .filter((l) => l.name || Number(l.unitPrice) > 0);

    for (const l of lines) l.project = await projectNameFor(tx, tenantId, l.project, user?.id);

    if (!draft) {
      if (!supplier) throw new BadRequestException('Choose the supplier.');
      if (!invoiceNumber) throw new BadRequestException("Enter the bill number printed on the supplier's bill.");
      if (!dto.invoiceDate) throw new BadRequestException('Enter the bill date.');
      if (!lines.length) throw new BadRequestException('Add at least one item.');
      lines.forEach((l, i) => {
        if (!l.name) throw new BadRequestException(`Item ${i + 1}: enter the name.`);
        if (!(Number(l.quantity) > 0)) throw new BadRequestException(`Item ${i + 1} (${l.name}): enter a quantity more than 0.`);
      });
    }

    const date = dto.invoiceDate ? new Date(dto.invoiceDate) : null;
    if (date && date.getTime() > Date.now() + DAY) throw new BadRequestException('The bill date is in the future.');
    let due = dto.dueDate ? new Date(dto.dueDate) : null;
    if (!due && date && supplier?.paymentTermsDays != null) due = new Date(date.getTime() + supplier.paymentTermsDays * DAY);
    if (due && date && isoDay(due) < isoDay(date)) throw new BadRequestException('The due date is before the bill date.');

    if (supplier && invoiceNumber && date) await this.assertNotDuplicate(tx, tenantId, supplier, invoiceNumber, date, old?.id);

    let warehouseId: string | null = null;
    if (!draft && lines.some((l) => l.kind === 'goods')) {
      const where = { tenantId, deletedAt: null };
      const warehouse = dto.warehouseId
        ? await tx.warehouse.findFirst({ where: { ...where, id: dto.warehouseId } })
        : await this.stock.mainWarehouse(tx, tenantId);
      if (!warehouse) throw new BadRequestException('The warehouse was not found.');
      warehouseId = warehouse.id;
    }

    const company = await tx.tenant.findUnique({ where: { id: tenantId }, select: { gstin: true, state: true } });
    const interState = dto.taxType ? dto.taxType === 'igst' : isInterState(company, supplier);
    const c = calculateBill(lines, { interState, otherCharges: dto.otherCharges, roundOff: dto.roundOff });
    if (!draft && !(c.grandTotal > 0)) throw new BadRequestException('The bill total must be more than zero.');

    const outLines = lines.map((l, i) => ({
      kind: l.kind,
      skuId: l.skuId || null,
      skuCode: l.skuCode || null,
      name: l.name,
      hsnCode: (l.hsnCode || '').trim() || null,
      unit: (l.unit || '').trim() || 'Nos',
      project: l.project,
      positionId: l.positionId || null,
      warehouseId: l.kind === 'goods' ? warehouseId || dto.warehouseId || null : null,
      ...c.lines[i],
    }));
    const projects = Array.from(new Set(outLines.filter((l) => l.kind === 'goods').map((l) => l.project)));
    const serviceOnly = outLines.length > 0 && outLines.every((l) => l.kind === 'service');

    return {
      lines: outLines,
      warehouseId,
      data: {
        status: draft ? 'draft' : 'posted',
        billType: serviceOnly ? 'expense' : 'stock',
        invoiceNumber,
        invoiceDate: date ? isoDay(date) : null,
        invoiceDateReal: date,
        dueDate: due,
        supplierId: supplier?.id || null,
        vendorName: supplier?.name || 'No supplier yet',
        vendorGstin: supplier?.gstin || opts.supplierGstin || null,
        vendorAddress: supplier?.address || null,
        project: projects.length > 1 ? 'Several projects' : projects[0] || 'General Inventory',
        items: outLines as any,
        subtotal: c.subtotal,
        taxRate: c.taxRate,
        cgst: c.cgst,
        sgst: c.sgst,
        igst: c.igst,
        totalTax: c.totalTax,
        otherCharges: c.otherCharges,
        roundOff: c.roundOff,
        grandTotal: c.grandTotal,
        documentUrl: this.checkedDocumentUrl(dto.documentUrl, tenantId, old?.documentUrl),
        notes: sanitizeHtml(dto.notes || '') || null,
      },
    };
  }

  private checkedDocumentUrl(url: string | undefined, tenantId: string, existing?: string | null) {
    if (!url) return null;
    if (url === existing || url.startsWith(`${DOC_PREFIX}${tenantId}/`)) return url;
    throw new BadRequestException('The attached scan is not valid. Attach it again.');
  }

  /** A supplier uses a bill number once per financial year. */
  private async assertNotDuplicate(tx: any, tenantId: string, supplier: any, invoiceNumber: string, date: Date, exceptId?: string) {
    const same = await tx.purchaseBill.findMany({
      where: {
        tenantId,
        supplierId: supplier.id,
        deletedAt: null,
        invoiceNumber: { equals: invoiceNumber, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    const fy = getIndianFinancialYear(date);
    const dup = same.find((b: any) => getIndianFinancialYear(new Date(b.invoiceDateReal || b.createdAt)) === fy);
    if (dup) {
      throw new ConflictException({
        statusCode: 409,
        code: 'DUPLICATE_BILL',
        message: `Bill ${dup.invoiceNumber} from ${supplier.name} is already entered for this financial year (₹${Number(dup.grandTotal).toFixed(2)}).`,
        existingBillId: dup.id,
      });
    }
  }

  // ─── Stock ───────────────────────────────────────────────────────────────

  private async resolveSku(tx: any, tenantId: string, line: any) {
    if (line.skuId) {
      const byId = await tx.sku.findFirst({ where: { id: line.skuId, tenantId } });
      if (byId) return byId;
    }
    const typed = cleanSku(line.skuCode || '');
    if (!typed) {
      const byName = await tx.sku.findFirst({
        where: { tenantId, deletedAt: null, name: { equals: line.name, mode: 'insensitive' } },
      });
      if (byName) return byName;
    }
    let code = typed || line.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 24).replace(/^-+|-+$/g, '');
    if (code.length < 2) code = `ITEM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const check = validateSku(code, true);
    if (!check.valid) throw new BadRequestException(`${line.name}: ${check.error || 'the item code is not valid.'}`);

    const existing = await tx.sku.findFirst({ where: { tenantId, skuCode: check.value } });
    if (existing && typed) {
      return existing.deletedAt ? tx.sku.update({ where: { id: existing.id }, data: { deletedAt: null } }) : existing;
    }
    // A made-up code that clashes with a different item gets a suffix instead of borrowing that item
    const skuCode = existing ? `${check.value}-${crypto.randomBytes(2).toString('hex').toUpperCase()}` : check.value;
    return tx.sku.create({
      data: {
        tenantId,
        skuCode,
        name: line.name,
        category: 'General',
        hsnCode: line.hsnCode || null,
        unit: line.unit,
        packageType: line.unit,
        unitPrice: line.unitPrice,
        costPrice: line.unitPrice,
        taxRate: line.taxRate,
        reorderPoint: Math.max(5, Math.floor(line.quantity * 0.2)),
        reorderQty: Math.max(1, Math.round(line.quantity)),
      },
    });
  }

  private async applyStock(tx: any, tenantId: string, bill: any, lines: any[], warehouseId: string | null, user: ScopedUser) {
    const effects: StockEffect[] = [];
    const items: any[] = [];
    const source = `Bill ${bill.invoiceNumber} from ${bill.vendorName}`;
    for (const line of lines) {
      if (line.kind !== 'goods') {
        items.push(line);
        continue;
      }
      const sku = await this.resolveSku(tx, tenantId, line);
      const live = { tenantId, deletedAt: null, project: line.project };
      let position = line.positionId ? await tx.projectStockPosition.findFirst({ where: { ...live, id: line.positionId } }) : null;
      // On an edit the line may now be a different item than the stock row it pointed to
      if (position && line.skuId && position.skuId !== sku.id && position.itemCode !== sku.skuCode) position = null;
      position ||= await tx.projectStockPosition.findFirst({ where: { ...live, skuId: sku.id } });
      position ||= await tx.projectStockPosition.findFirst({ where: { ...live, itemCode: sku.skuCode } });
      position ||= await tx.projectStockPosition.create({
        data: {
          tenantId,
          skuId: sku.id,
          project: line.project,
          reference: `BILL-${bill.invoiceNumber}`.slice(0, 60),
          itemCode: sku.skuCode,
          partValue: sku.name,
          package: line.unit,
          unit: line.unit,
          quantity: line.quantity,
          batchQty: line.quantity,
          plannedRequirement: line.quantity,
          openingStock: 0,
          inflow: 0,
          outflow: 0,
          presentStock: 0,
          notes: source,
        },
      });

      const added: StockEffect[] = [{ kind: 'position', positionId: position.id, qty: line.quantity, name: sku.name }];
      // Buying cost per unit without GST, after discount
      const cost = round2(line.subtotal / line.quantity);
      if (warehouseId) added.push({ kind: 'warehouse', skuId: sku.id, warehouseId, qty: line.quantity, name: sku.name, cost });
      await this.changeStock(tx, tenantId, added, 1, bill, user, source);
      effects.push(...added);
      items.push({ ...line, skuId: sku.id, skuCode: sku.skuCode, positionId: position.id });
    }
    return { effects, items };
  }

  private async changeStock(tx: any, tenantId: string, effects: StockEffect[], sign: 1 | -1, bill: any, user: ScopedUser, reason: string) {
    for (const e of effects) {
      const qty = sign * e.qty;
      if (e.kind === 'position') {
        const p = await tx.projectStockPosition.findFirst({ where: { id: e.positionId, tenantId } });
        if (!p) continue;
        // Stock marked for the project may already be used: the mark never goes below zero
        const present = roundQty(p.presentStock + qty);
        await tx.projectStockPosition.update({
          where: { id: p.id },
          data: {
            inflow: roundQty(p.inflow + qty),
            ...(present < 0 ? { outflow: roundQty(p.outflow + present) } : {}),
            ...markFields(p.plannedRequirement, Math.max(0, present)),
          },
        });
        continue;
      }
      await this.stock.move(tx, {
        tenantId,
        skuId: e.skuId,
        warehouseId: e.warehouseId,
        change: qty,
        reason,
        referenceType: sign > 0 ? 'purchase' : 'purchase_reversal',
        referenceId: bill.invoiceNumber,
        supplierId: bill.supplierId,
        documentUrl: bill.documentUrl,
        unitCost: e.cost,
        user,
        allowNegative: true, // checked once the whole bill is applied
        keepMarks: true,
      });
    }
  }

  /** Goods already sold or used cannot be taken back. */
  private async assertStockNotNegative(tx: any, tenantId: string, effects: StockEffect[], verb: 'change' | 'cancel') {
    for (const e of effects) {
      if (e.kind !== 'warehouse') continue;
      const rows: any[] = await tx.stockItem.findMany({ where: { skuId: e.skuId, warehouseId: e.warehouseId } });
      const left = roundQty(rows.reduce((s, r) => s + r.quantityOnHand, 0));
      await this.stock.trimMarks(tx, tenantId, e.skuId, await this.stock.total(tx, e.skuId));
      if (left < 0) {
        throw new ConflictException({
          statusCode: 409,
          code: 'STOCK_ALREADY_USED',
          message: `Some of "${e.name}" from this bill is already used (short by ${Math.abs(left)}). Correct the stock first, then ${verb} the bill.`,
        });
      }
    }
  }

  // ─── Cancel / payment check ──────────────────────────────────────────────

  async cancel(id: string, reason: string | undefined, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    return this.prisma.$transaction(async (tx: any) => {
      const bill = await tx.purchaseBill.findFirst({ where: { id, tenantId, deletedAt: null }, include: { allocations: true } });
      if (!bill) throw new NotFoundException('Bill not found.');
      const { allocations, ...before } = bill;

      if (bill.status === 'draft') {
        await tx.purchaseBill.update({ where: { id }, data: { deletedAt: new Date() } });
        await this.audit(tx, user, tenantId, 'BILL_DRAFT_DELETED', id, before, null);
        return { success: true, stockReversed: true, message: 'Draft deleted.' };
      }
      if (allocations.length) {
        throw new ConflictException({
          statusCode: 409,
          code: 'BILL_HAS_PAYMENTS',
          message: `₹${paidOn(bill).toFixed(2)} of payments are recorded on this bill, so it cannot be cancelled.`,
        });
      }

      const effects = bill.stockApplied as StockEffect[] | null;
      if (effects?.length) {
        await this.changeStock(tx, tenantId, effects, -1, bill, user, `Bill ${bill.invoiceNumber} cancelled`);
        await this.assertStockNotNegative(tx, tenantId, effects, 'cancel');
      }
      // A cancelled courier bill frees its shipments' charges so they can be billed again
      await tx.shipment.updateMany({ where: { tenantId, courierBillId: id }, data: { courierBillId: null } });

      const why = stripAllHtml(reason || '').trim() || 'Bill cancelled';
      const now = new Date();
      const after = await tx.purchaseBill.update({
        where: { id },
        data: { status: 'cancelled', cancelledAt: now, cancelReason: why, deletedAt: now },
      });
      await this.postingService.postPurchaseBillVoid(bill, why, user, tx);
      await this.audit(tx, user, tenantId, 'BILL_CANCELLED', id, before, after);

      const stockUntouched = effects == null && bill.billType === 'stock';
      return {
        success: true,
        stockReversed: !stockUntouched,
        message: stockUntouched
          ? `Bill ${bill.invoiceNumber} cancelled. It is an older bill, so its stock was not changed: correct the stock in Inventory if needed.`
          : `Bill ${bill.invoiceNumber} cancelled.`,
      };
    }, TX);
  }

  async checkPayment(id: string, paid: boolean, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    return this.prisma.$transaction(async (tx: any) => {
      const bill = await tx.purchaseBill.findFirst({ where: { id, tenantId, deletedAt: null }, include: { allocations: true } });
      if (!bill) throw new NotFoundException('Bill not found.');
      if (!this.present(bill).needsPaymentCheck) throw new BadRequestException('This bill does not need a payment check.');
      if (!paid && !bill.supplierId) {
        throw new BadRequestException('Edit this bill and choose its supplier first, so it can be paid later.');
      }
      const updated = await tx.purchaseBill.update({
        where: { id },
        data: { paymentCheckedAt: new Date(), ...(paid ? {} : { paymentStatus: 'unpaid' }) },
      });
      if (!paid) await this.postingService.postPurchaseBill(updated, user, tx);
      await this.audit(tx, user, tenantId, paid ? 'BILL_CONFIRMED_PAID' : 'BILL_MARKED_UNPAID', id, null, null);
      return this.present({ ...updated, allocations: bill.allocations });
    }, TX);
  }

  // ─── Scans ───────────────────────────────────────────────────────────────

  async saveDocument(file: { buffer: Buffer; originalname: string; mimetype: string; size: number }, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    validateUploadedFile(file as any, 'purchase_document', 10 * 1024 * 1024);
    const ext = path.extname(file.originalname).toLowerCase();
    const filename = `${crypto.randomUUID()}${ext}`;
    await this.prisma.purchaseDocument.create({
      data: {
        tenantId,
        filename,
        originalName: file.originalname.slice(0, 200),
        mimeType: ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg',
        byteSize: file.buffer.length,
        data: file.buffer,
        createdById: user?.id || null,
      },
    });
    return { success: true, url: `${DOC_PREFIX}${tenantId}/${filename}`, filename, tenantId, originalName: file.originalname };
  }

  async findDocument(tenantId: string, filename: string) {
    return this.prisma.purchaseDocument.findUnique({ where: { tenantId_filename: { tenantId, filename } } });
  }

  private async saveDataUrl(dataUrl: string | undefined, user: ScopedUser): Promise<string | undefined> {
    const m = /^data:(application\/pdf|image\/png|image\/jpeg);base64,/.exec(dataUrl || '');
    if (!m || !dataUrl) return undefined;
    const buffer = Buffer.from(dataUrl.slice(m[0].length), 'base64');
    const ext = m[1] === 'application/pdf' ? '.pdf' : m[1] === 'image/png' ? '.png' : '.jpg';
    return (await this.saveDocument({ buffer, originalname: `bill${ext}`, mimetype: m[1], size: buffer.length }, user)).url;
  }

  // ─── Older purchase endpoints, kept so open browser tabs keep working ────

  private numberOrNew(n?: string) {
    return n?.trim() || `PB-${Date.now().toString().slice(-8)}`;
  }

  async componentPurchase(dto: any, user: ScopedUser) {
    const line: SaveBillLineDto = {
      kind: 'goods',
      skuCode: dto.skuCode,
      name: dto.name,
      quantity: Number(dto.quantity),
      unit: dto.unit,
      unitPrice: Number(dto.unitPrice) || 0,
      taxRate: dto.taxRate ?? 18,
      project: dto.project,
    };
    const bill = await this.create(
      {
        status: 'posted',
        invoiceNumber: this.numberOrNew(dto.invoiceNumber),
        invoiceDate: isoDay(new Date()),
        notes: dto.notes,
        documentUrl: await this.saveDataUrl(dto.documentDataUrl, user),
        items: [line],
      },
      user,
      { supplierName: dto.supplierName || 'Direct purchase' },
    );
    return { success: true, bill };
  }

  async supplierPurchase(supplierId: string, dto: any, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const lines = dto.items || [];
    const skus = await this.prisma.sku.findMany({ where: { tenantId, id: { in: lines.map((i: any) => i.skuId) } } });
    const items: SaveBillLineDto[] = lines.map((i: any) => {
      const sku = skus.find((s) => s.id === i.skuId);
      if (!sku) throw new BadRequestException('One of the items was not found. Refresh and try again.');
      return {
        kind: 'goods',
        skuId: sku.id,
        name: sku.name,
        hsnCode: sku.hsnCode || undefined,
        unit: sku.unit || 'Nos',
        quantity: Number(i.quantity),
        unitPrice: Number(i.unitRate) || 0,
        taxRate: Number(dto.taxRate ?? 18),
      };
    });
    const bill = await this.create(
      {
        status: 'posted',
        supplierId,
        invoiceNumber: this.numberOrNew(dto.invoiceNumber),
        invoiceDate: dto.invoiceDate || isoDay(new Date()),
        taxType: dto.taxType,
        documentUrl: dto.documentUrl,
        notes: dto.notes,
        items,
      },
      user,
    );
    return {
      success: true,
      supplierId,
      purchaseBillId: bill.id,
      invoiceNumber: bill.invoiceNumber,
      subtotal: bill.subtotal,
      gstAmount: bill.totalTax,
      grandTotal: bill.grandTotal,
      documentUrl: bill.documentUrl,
      movementsCreated: items.length,
    };
  }

  async projectPurchase(positionId: string, dto: any, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const position = await this.prisma.projectStockPosition.findFirst({ where: { id: positionId, tenantId, deletedAt: null } });
    if (!position) throw new NotFoundException('Project stock position not found');
    const bill = await this.create(
      {
        status: 'posted',
        invoiceNumber: this.numberOrNew(dto.invoiceNumber),
        invoiceDate: dto.invoiceDate || isoDay(new Date()),
        notes: dto.notes,
        documentUrl: await this.saveDataUrl(dto.documentDataUrl, user),
        items: [
          {
            kind: 'goods',
            skuCode: position.itemCode,
            name: position.partValue || position.itemCode,
            unit: position.unit,
            quantity: Number(dto.quantityPurchased),
            unitPrice: Number(dto.unitRate) || 0,
            taxRate: dto.taxRate ?? 18,
            project: position.project,
            positionId: position.id,
          },
        ],
      },
      user,
      { supplierName: dto.supplierName || 'Direct purchase', supplierGstin: dto.supplierGstin },
    );
    return { success: true, bill, position: await this.prisma.projectStockPosition.findUnique({ where: { id: position.id } }) };
  }

  private audit(tx: any, user: ScopedUser, tenantId: string, action: string, entityId: string, before: any, after: any) {
    const brief = (b: any) =>
      b
        ? {
            number: b.invoiceNumber,
            date: b.invoiceDate,
            dueDate: b.dueDate ? isoDay(new Date(b.dueDate)) : null,
            supplier: b.vendorName,
            items: (Array.isArray(b.items) ? b.items : [])
              .map((i: any) => `${i.name || i.skuCode || 'Item'} x ${i.quantity} @ ${i.unitPrice ?? i.unitRate ?? 0}`)
              .join('; ')
              .slice(0, 1500),
            gst: b.totalTax,
            total: b.grandTotal,
            notes: b.notes,
          }
        : undefined;
    return this.auditService.log(
      {
        tenantId,
        actorId: user?.id,
        actorName: (user as any)?.name,
        action,
        entityName: 'PurchaseBill',
        entityId,
        beforeState: brief(before),
        afterState: brief(after),
      } as any,
      tx,
    );
  }
}
