/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Injectable, BadRequestException, NotFoundException, ForbiddenException, UnauthorizedException, HttpException, HttpStatus, Logger } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { BackupService } from '../backup/backup.service';
import { ScopedUser } from '../auth/scoping.service';
import { ScopingService } from '../auth/scoping.service';
import { AuditService } from '../audit/audit.service';
import { requireTenantId } from '../common/tenant.util';
import { parsePagination } from '../common/pagination.util';
import { StockService, isGeneralProject, looksLikeService, markFields, roundQty } from './stock.service';
import { nextCategoryCode } from './new-items.util';
import { listsUsing } from './items.service';
import * as Papa from 'papaparse';
import * as path from 'path';
import * as fs from 'fs';

const STOCK_TX = { timeout: 60000, maxWait: 10000 };

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);
  private lastClearAllTimestampPerTenant: Map<string, number> = new Map();

  constructor(
    private prisma: PrismaService,
    private scopingService: ScopingService,
    private auditService: AuditService,
    private backupService: BackupService,
    private stock: StockService,
  ) {}

  async getStockLevels(user: ScopedUser, query: {
    warehouseId?: string;
    search?: string;
    lowStock?: boolean;
    page?: number;
    limit?: number;
  }) {
    this.scopingService.getInventoryScope(user);
    const tenantId = requireTenantId(user);
    const { page, limit, skip, take } = parsePagination(query, 50, 100);
    const canSeeCostPrice = ['platform_super_admin', 'platform_admin', 'administrator', 'tenant_admin', 'admin', 'store_inventory_manager', 'accountant', 'finance_specialist'].includes(user.role);

    // Build SKU filter scoped by tenant (never return soft-deleted SKUs)
    const skuWhere: any = { deletedAt: null, tenantId };
    if (query.search) {
      skuWhere.AND = [
        {
          OR: [
            { skuCode: { contains: query.search } },
            { name: { contains: query.search } },
            { category: { contains: query.search } },
          ],
        },
      ];
    }

    const skus = await this.prisma.sku.findMany({
      where: skuWhere,
      skip,
      take: limit,
      include: {
        preferredSupplier: {
          select: { id: true, name: true, phone: true, leadTimeDays: true },
        },
        stockItems: {
          where: query.warehouseId ? { warehouseId: query.warehouseId } : undefined,
          include: {
            warehouse: { select: { id: true, name: true, code: true } },
            bin: true,
          },
        },
      },
      orderBy: { skuCode: 'asc' },
    });

    // Calculate totals and reorder status per SKU
    const result = skus.map((sku) => {
      const totalOnHand = (sku.stockItems || []).reduce((s, si) => s + si.quantityOnHand, 0);
      const totalReserved = (sku.stockItems || []).reduce((s, si) => s + si.quantityReserved, 0);
      const totalAvailable = totalOnHand - totalReserved;
      const isLowStock = totalOnHand <= sku.reorderPoint;
      const stockPercent = sku.reorderPoint > 0
        ? Math.min(100, Math.round((totalOnHand / (sku.reorderPoint * 2)) * 100))
        : 100;

      const item: any = {
        ...sku,
        totalOnHand,
        totalReserved,
        totalAvailable,
        isLowStock,
        stockPercent,
      };

      // Strip costPrice server-side for sub_admin and employee roles
      if (!canSeeCostPrice) {
        delete item.costPrice;
      }

      return item;
    });

    if (query.lowStock) {
      return result.filter((s) => s.isLowStock);
    }

    return result;
  }

  /** Plain stock in / out from the quick-add form and older callers. */
  async recordMovement(data: {
    skuId: string;
    type: string;
    quantity: number;
    warehouseId?: string;
    reason?: string;
    reference?: string;
    batchNumber?: string;
  }, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const type = String(data.type || '').trim().toLowerCase();
    const sign = ['in', 'inward', 'return', 'adjustment'].includes(type) ? 1 : ['out', 'outward'].includes(type) ? -1 : 0;
    if (!sign) throw new BadRequestException('Choose whether the stock goes in or out.');
    const effects = await this.prisma.$transaction(
      (tx) =>
        this.stock.move(tx, {
          tenantId,
          skuId: data.skuId,
          warehouseId: data.warehouseId,
          change: sign * Number(data.quantity),
          type: type === 'adjustment' ? 'adjustment' : undefined,
          reason: data.reason || (sign > 0 ? 'Stock added' : 'Stock taken out'),
          note: data.reference,
          batchNo: data.batchNumber,
          user,
        }),
      STOCK_TX,
    );
    return { success: true, effects };
  }

  async getReorderAlerts(user?: ScopedUser) {
    const tenantId = requireTenantId(user);
    const skus = await this.prisma.sku.findMany({
      where: { deletedAt: null, tenantId },
      include: {
        preferredSupplier: true,
        stockItems: true,
      },
    });

    const alerts = skus
      .filter((sku) => !sku.isService)
      .map((sku) => {
        const totalOnHand = (sku.stockItems || []).reduce((s, si) => s + si.quantityOnHand, 0);
        return { sku, totalOnHand, isLowStock: totalOnHand <= sku.reorderPoint };
      })
      .filter((s) => s.isLowStock);

    return alerts;
  }

  async getWarehouses(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const where: any = { deletedAt: null, tenantId };
    const scope: any = this.scopingService.getInventoryScope(user);
    if (scope.warehouseId) {
      where.id = scope.warehouseId;
    }
    return this.prisma.warehouse.findMany({
      where,
      include: {
        bins: true,
        _count: {
          select: { stockItems: true },
        },
      },
    });
  }

  async createWarehouse(data: { name: string; code: string; address?: string; city?: string }, user?: ScopedUser) {
    const tenantId = requireTenantId(user);
    return this.prisma.warehouse.create({
      data: {
        ...data,
        tenantId,
      },
    });
  }

  async getSkus(user: ScopedUser, search?: string) {
    const tenantId = requireTenantId(user);
    const canSeeCostPrice = ['platform_super_admin', 'platform_admin', 'administrator', 'tenant_admin', 'admin', 'store_inventory_manager', 'accountant', 'finance_specialist'].includes(user.role);
    const skus = await this.prisma.sku.findMany({
      where: {
        deletedAt: null,
        tenantId,
        ...(search ? {
          OR: [
            { skuCode: { contains: search, mode: 'insensitive' } },
            { name: { contains: search, mode: 'insensitive' } },
            { category: { contains: search, mode: 'insensitive' } },
          ],
        } : {}),
      },
      include: {
        preferredSupplier: { select: { id: true, name: true } },
      },
      orderBy: { skuCode: 'asc' },
    });

    if (!canSeeCostPrice) {
      return skus.map(({ costPrice, ...rest }) => rest);
    }

    return skus;
  }

  async getSkuById(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const canSeeCostPrice = ['platform_super_admin', 'platform_admin', 'administrator', 'tenant_admin', 'admin', 'store_inventory_manager', 'accountant', 'finance_specialist'].includes(user.role);
    const sku = await this.prisma.sku.findFirst({
      where: { id, tenantId },
      include: {
        preferredSupplier: true,
        stockItems: {
          include: { warehouse: true, bin: true },
        },
        stockMovements: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            performedBy: { select: { id: true, name: true, employeeCode: true } },
            sourceWarehouse: true,
            destWarehouse: true,
          },
        },
        orderLines: {
          where: { order: { tenantId } },
          orderBy: { order: { confirmedAt: 'desc' } },
          take: 50,
          include: {
            order: {
              select: {
                id: true,
                orderNumber: true,
                customerName: true,
                customerPhone: true,
                status: true,
                paymentStatus: true,
                confirmedAt: true,
              },
            },
          },
        },
      },
    });

    if (!sku) {
      throw new NotFoundException('SKU not found');
    }

    const totalOnHand = (sku.stockItems || []).reduce((sum, s) => sum + s.quantityOnHand, 0);
    const totalReserved = (sku.stockItems || []).reduce((sum, s) => sum + s.quantityReserved, 0);
    const totalAvailable = Math.max(0, totalOnHand - totalReserved);

    // Calculate usage stats
    const totalUsedInOrders = (sku.orderLines || []).reduce((sum, ol) => sum + ol.quantity, 0);
    const totalInwardMovements = (sku.stockMovements || [])
      .filter((m) => m.type === 'inward')
      .reduce((sum, m) => sum + m.quantity, 0);
    const totalOutwardMovements = sku.stockMovements
      .filter((m) => m.type === 'outward')
      .reduce((sum, m) => sum + m.quantity, 0);

    const activeOrders = sku.orderLines.filter(
      (ol) => ol.order?.status === 'confirmed' || ol.order?.status === 'processing',
    );

    const data: any = {
      ...sku,
      totalOnHand,
      totalReserved,
      totalAvailable,
      usageStats: {
        totalUsedInOrders,
        totalInwardMovements,
        totalOutwardMovements,
        activeOrdersCount: activeOrders.length,
        activeReservedUnits: activeOrders.reduce((sum, ol) => sum + ol.quantity, 0),
      },
    };

    if (!canSeeCostPrice) {
      delete data.costPrice;
    }

    return data;
  }

  async createSku(
    data: {
      skuCode?: string;
      name: string;
      category?: string;
      hsnCode?: string;
      packageType?: string;
      unitPrice?: number;
      costPrice?: number;
      reorderPoint?: number;
      reorderQty?: number;
      preferredSupplierId?: string;
      initialStock?: number;
      warehouseId?: string;
      binCode?: string;
    },
    user: ScopedUser,
  ) {
    const tenantId = requireTenantId(user);
    // no code typed: the next code of the category's series (CAP-0007), ITM-0001 for other items
    const skuCode = data.skuCode?.trim() || (await nextCategoryCode(this.prisma, tenantId, data.category));
    const taken = await this.prisma.sku.findFirst({ where: { tenantId, skuCode: { equals: skuCode, mode: 'insensitive' } } });
    if (taken) {
      throw new BadRequestException(
        taken.deletedAt ? `Code ${skuCode} belongs to a deleted item. Use another code.` : `Code ${skuCode} is already used for ${taken.name}.`,
      );
    }
    const sku = await this.prisma.sku.create({
      data: {
        tenantId,
        skuCode,
        name: data.name?.trim() || 'New SKU',
        category: data.category || 'General',
        hsnCode: data.hsnCode?.trim() || undefined,
        packageType: data.packageType || 'Unit',
        unitPrice: Number(data.unitPrice) || 0,
        costPrice: Number(data.costPrice) || 0,
        taxRate: Number((data as any).taxRate ?? 18),
        datasheetUrl: (data as any).datasheetUrl || undefined,
        isService: (data as any).isService ?? looksLikeService(data.name || '', data.hsnCode),
        unit: (data as any).unit?.trim() || undefined,
        description: (data as any).description || undefined,
        location: (data as any).location?.trim() || undefined,
        reorderPoint: Math.round(Number(data.reorderPoint ?? (data as any).reorderLevel ?? 10)) || 0,
        reorderQty: Math.round(Number(data.reorderQty ?? 50)) || 0,
        preferredSupplierId: data.preferredSupplierId || undefined,
      },
    });

    const initialQty = Number(data.initialStock) || 0;
    if (initialQty > 0) {
      await this.prisma.$transaction(
        (tx) =>
          this.stock.move(tx, {
            tenantId,
            skuId: sku.id,
            warehouseId: data.warehouseId,
            change: initialQty,
            reason: 'Opening stock',
            unitCost: Number(data.costPrice) || undefined,
            user,
          }),
        STOCK_TX,
      );
    }

    return sku;
  }

  async updateSku(id: string, data: any, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const { quantityOnHand, reasonCode, supplierId: inputSupplierId, supplierName, ...skuData } = data;

    // Verify ownership
    const existingSku = await this.prisma.sku.findFirst({ where: { id, tenantId } });
    if (!existingSku) {
      throw new NotFoundException('SKU not found');
    }

    // Filter and sanitize fields strictly matching Prisma Sku model
    const skuUpdatePayload: any = {};
    if (skuData.name !== undefined) skuUpdatePayload.name = String(skuData.name).trim();
    if (skuData.skuCode !== undefined || skuData.code !== undefined) {
      skuUpdatePayload.skuCode = String(skuData.skuCode || skuData.code).trim();
    }
    if (skuData.category !== undefined) skuUpdatePayload.category = String(skuData.category).trim();
    if (skuData.hsnCode !== undefined) skuUpdatePayload.hsnCode = skuData.hsnCode ? String(skuData.hsnCode).trim() : null;
    if (skuData.packageType !== undefined) skuUpdatePayload.packageType = String(skuData.packageType).trim();
    if (skuData.unit !== undefined) skuUpdatePayload.unit = String(skuData.unit).trim();
    if (skuData.description !== undefined) skuUpdatePayload.description = String(skuData.description).trim() || null;
    if (skuData.location !== undefined) skuUpdatePayload.location = String(skuData.location).trim() || null;
    if (skuData.isService !== undefined) skuUpdatePayload.isService = Boolean(skuData.isService);
    if (skuData.unitPrice !== undefined || skuData.price !== undefined) {
      skuUpdatePayload.unitPrice = Number(skuData.unitPrice ?? skuData.price);
    }
    if (skuData.costPrice !== undefined) {
      skuUpdatePayload.costPrice = Number(skuData.costPrice);
    }
    if (skuData.taxRate !== undefined) {
      skuUpdatePayload.taxRate = Number(skuData.taxRate);
    }
    if (skuData.reorderPoint !== undefined || skuData.reorderLevel !== undefined) {
      skuUpdatePayload.reorderPoint = Math.max(0, Math.round(Number(skuData.reorderPoint ?? skuData.reorderLevel) || 0));
    }
    if (skuData.reorderQty !== undefined) {
      skuUpdatePayload.reorderQty = Math.max(0, Math.round(Number(skuData.reorderQty) || 0));
    }
    if (skuData.datasheetUrl !== undefined) {
      skuUpdatePayload.datasheetUrl = skuData.datasheetUrl || null;
    }
    if (skuData.preferredSupplierId !== undefined) {
      skuUpdatePayload.preferredSupplierId = skuData.preferredSupplierId;
    }

    // The form sends the supplier by id or by name
    if (inputSupplierId || supplierName) {
      let sup = await this.prisma.supplier.findFirst({
        where: { tenantId, ...(inputSupplierId ? { id: inputSupplierId } : { name: { equals: supplierName.trim(), mode: 'insensitive' as const } }) },
      });
      if (!sup && !inputSupplierId && supplierName.trim() && !/^(direct|authorized)/i.test(supplierName.trim())) {
        sup = await this.prisma.supplier.create({ data: { tenantId, name: supplierName.trim(), leadTimeDays: 7, isActive: true } });
      }
      if (sup) skuUpdatePayload.preferredSupplierId = sup.id;
    } else if (inputSupplierId === '') {
      skuUpdatePayload.preferredSupplierId = null;
    }
    if (skuUpdatePayload.isService && !existingSku.isService && Math.abs(await this.stock.total(this.prisma, id)) > 0.0001) {
      throw new BadRequestException('This item still has stock. Set its stock to 0 first, then mark it as a service.');
    }

    if (Object.keys(skuUpdatePayload).length > 0) {
      await this.prisma.sku.updateMany({
        where: { id, tenantId },
        data: skuUpdatePayload,
      });
    }
    const updated = await this.prisma.sku.findFirst({ where: { id, tenantId } });

    // A new total typed in an edit form: move stock by the difference
    if (quantityOnHand !== undefined) {
      await this.prisma.$transaction(async (tx) => {
        const delta = Number(quantityOnHand) - (await this.stock.total(tx, id));
        await this.stock.move(tx, {
          tenantId,
          skuId: id,
          change: delta,
          type: 'adjustment',
          reason: reasonCode || 'Stock corrected',
          supplierId: delta > 0 ? updated?.preferredSupplierId : null,
          user,
        });
      }, STOCK_TX);
    }

    return updated;
  }

  /**
   * Bulk soft-delete SKUs
   */
  async bulkDeleteSkus(ids: string[], user?: ScopedUser, meta?: { confirmation?: string; company?: string }) {
    const tenantId = requireTenantId(user);
    // Items reserved for an open order stay
    const reserved = await this.prisma.stockItem.findMany({
      where: { skuId: { in: ids }, quantityReserved: { gt: 0 }, sku: { tenantId } },
      select: { skuId: true },
    });
    // So do parts of a product or an open project
    const needed = await listsUsing(this.prisma, ids);
    const keep = new Set([...reserved, ...needed].map((r) => r.skuId));
    const gone = ids.filter((id) => !keep.has(id));
    const now = new Date();
    const [result] = await this.prisma.$transaction([
      this.prisma.sku.updateMany({ where: { id: { in: gone }, tenantId }, data: { deletedAt: now } }),
      this.prisma.projectStockPosition.updateMany({ where: { skuId: { in: gone }, tenantId, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.buyListItem.deleteMany({ where: { skuId: { in: gone }, tenantId } }),
    ]);

    if (user?.id) {
      await this.auditService.log({
        tenantId,
        actorId: user.id,
        actorName: (user as any)?.employeeCode || (user as any)?.name || 'Admin',
        action: 'BULK_DELETE_SKUS',
        entityName: 'Sku',
        entityId: tenantId,
        afterState: {
          deletedCount: result.count,
          count: ids.length,
          confirmation: meta?.confirmation,
          company: meta?.company,
        },
      }).catch(() => {});
    }

    return { deletedCount: result.count, keptReserved: keep.size };
  }

  /**
   * Bulk import / load inventory from spreadsheet rows (CSV or Excel)
   */
  /**
   * Bulk import / load inventory from spreadsheet rows (CSV or Excel)
   */
  async importSpreadsheet(records: any[], user: ScopedUser, defaultWarehouseCode = 'MAIN-01') {
    const tenantId = requireTenantId(user);
    const results = {
      totalRows: records.length,
      importedCount: 0,
      updatedCount: 0,
      errors: [] as string[],
      skusCreated: [] as string[],
    };

    // Find or create default warehouse for this tenant
    let defaultWarehouse = await this.prisma.warehouse.findFirst({
      where: { code: defaultWarehouseCode, tenantId },
    });
    if (!defaultWarehouse) {
      defaultWarehouse = await this.prisma.warehouse.findFirst({ where: { tenantId } }) || await this.prisma.warehouse.create({
        data: {
          tenantId,
          code: defaultWarehouseCode,
          name: 'Main Warehouse',
          city: 'Headquarters',
        },
      });
    }

    // 1. Handle single-key banner rows (caused by top title lines like "INVENTORY MANAGEMENT — ...")
    const hasParsedExtra = records.some((r) => r && r.__parsed_extra && Array.isArray(r.__parsed_extra));
    if (hasParsedExtra) {
      const reconstructed: any[] = [];
      const rawRows: any[][] = records.map((r) => {
        const firstVal = Object.values(r).find((v) => !Array.isArray(v));
        const extra = Array.isArray(r.__parsed_extra) ? r.__parsed_extra : [];
        return [firstVal, ...extra];
      });

      let headerIdx = -1;
      const keywords = ['sku', 'item', 'code', 'part', 'component', 'description', 'specs', 'project', 'unit', 'price', 'rate', 'quantity', 'qty', 'stock', 'reference'];
      for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
        const rowStr = rawRows[i].map((c) => String(c || '').toLowerCase().trim()).join(' ');
        let matches = 0;
        for (const kw of keywords) {
          if (rowStr.includes(kw)) matches++;
        }
        if (matches >= 2) {
          headerIdx = i;
          break;
        }
      }

      if (headerIdx !== -1) {
        const headers = rawRows[headerIdx].map((h) => String(h || '').trim());
        for (let r = headerIdx + 1; r < rawRows.length; r++) {
          const row = rawRows[r];
          if (!Array.isArray(row) || row.every((c) => !c)) continue;
          const obj: any = {};
          for (let c = 0; c < headers.length; c++) {
            if (headers[c]) obj[headers[c]] = row[c];
          }
          reconstructed.push(obj);
        }
        records = reconstructed;
      }
    }

    // 2. Normalize keys to remove BOM (\uFEFF), dashes, and trim whitespace
    records = records.map((row) => {
      const normalizedRow: any = {};
      for (const key in row) {
        if (Object.prototype.hasOwnProperty.call(row, key)) {
          const cleanKey = key
            .replace(/^\uFEFF/, '')
            .trim()
            .toLowerCase()
            .replace(/[\s_\-\/—–]+/g, '');
          normalizedRow[cleanKey] = row[key];
        }
      }
      return normalizedRow;
    });

    results.totalRows = records.length;

    for (let i = 0; i < records.length; i++) {
      const row = records[i];
      try {
        let skuCode = (
          row.skucode ||
          row.sku ||
          row.itemcode ||
          row.componentitemcodesku ||
          row.partnumber ||
          row['SKU Code'] ||
          row['skuCode'] ||
          ''
        )
          .toString()
          .trim();

        let name = (
          row.name ||
          row.productname ||
          row.description ||
          row.itemname ||
          row.partvalue ||
          row.equipmentname ||
          row.specs ||
          row.partspecs ||
          row.partname ||
          ''
        )
          .toString()
          .trim();

        // Fallback: If not detected by name, check positional values
        if (!skuCode || !name) {
          const vals = Object.values(row)
            .map((v) => String(v || '').trim())
            .filter(Boolean);
          if (vals.length >= 4) {
            const possibleSku = vals.find((v) => /^[A-Z0-9]{2,10}-[A-Z0-9\-]{2,20}$/i.test(v));
            if (possibleSku) {
              skuCode = skuCode || possibleSku;
              name = name || vals.find((v) => v !== possibleSku && v.length > 3) || skuCode;
            }
          }
        }

        if (!skuCode || !name) {
          results.errors.push(
            `Row ${i + 1}: SKU Code and Name are required. (Keys: ${Object.keys(row).join(', ')})`
          );
          continue;
        }

        // Only what the sheet says: an empty cell never overwrites the item or makes up a price
        const num = (...cells: any[]) => {
          const cell = cells.find((c) => c !== undefined && c !== null && String(c).trim() !== '');
          const n = cell === undefined ? NaN : parseFloat(String(cell).replace(/[₹,\s]/g, ''));
          return Number.isFinite(n) && n >= 0 ? n : undefined;
        };
        const text = (...cells: any[]) => cells.map((c) => String(c ?? '').trim()).find(Boolean);
        const details = {
          category: text(row.category, row.type),
          hsnCode: text(row.hsncode, row.hsn, row.hsnsac),
          unit: text(row.unit, row.uom),
          packageType: text(row.packagetype, row.package),
          unitPrice: num(row.sellingprice, row.unitprice, row.price),
          costPrice: num(row.buyingprice, row.costprice, row.cost),
          taxRate: num(row.gstrate, row.taxrate, row.gst, row['gst%']),
          reorderPoint: num(row.lowlevel, row.reorderpoint, row.minstock),
          reorderQty: num(row.buyquantity, row.reorderqty, row.reorderquantity),
        };
        if (details.reorderPoint !== undefined) details.reorderPoint = Math.round(details.reorderPoint);
        if (details.reorderQty !== undefined) details.reorderQty = Math.round(details.reorderQty);
        const quantityOnHand = num(row.quantity, row.quantityonhand, row.qty, row.stock, row.onhand, row.instock);
        const supplierName = (row.suppliername || row.supplier || '').toString().trim();
        const binCode = (row.bincode || row.bin || row.location || '').toString().trim();
        const batchNo = text(row.batchno, row.batch, row.lot);

        // 1. Resolve Supplier if provided
        let preferredSupplierId: string | null = null;
        if (supplierName) {
          let sup = await this.prisma.supplier.findFirst({
            where: { name: { equals: supplierName }, tenantId },
          });
          if (!sup) {
            sup = await this.prisma.supplier.create({
              data: {
                tenantId,
                name: supplierName,
                leadTimeDays: 7,
                isActive: true,
              },
            });
          }
          preferredSupplierId = sup.id;
        }

        // 2. Resolve Bin if provided
        let binId: string | null = null;
        if (binCode) {
          let bin = await this.prisma.locationBin.findFirst({
            where: { warehouseId: defaultWarehouse.id, binCode },
          });
          if (!bin) {
            bin = await this.prisma.locationBin.create({
              data: {
                warehouseId: defaultWarehouse.id,
                binCode,
                zone: binCode.split('-')[0] || 'A',
                rack: binCode.split('-')[1] || '01',
                shelf: binCode.split('-')[2] || '01',
              },
            });
          }
          binId = bin.id;
        }

        // 3. Upsert SKU (restore if soft-deleted)
        const existingSku = await this.prisma.sku.findFirst({
          where: { skuCode: { equals: skuCode, mode: 'insensitive' }, tenantId },
        });

        let skuId: string;
        if (existingSku) {
          await this.prisma.sku.updateMany({
            where: { id: existingSku.id, tenantId },
            data: {
              name,
              ...details, // undefined leaves the field as it is
              preferredSupplierId: preferredSupplierId || undefined,
              deletedAt: null, // restore if previously deleted
            },
          });
          skuId = existingSku.id;
          results.updatedCount++;
        } else {
          const newSku = await this.prisma.sku.create({
            data: {
              tenantId,
              skuCode,
              name,
              ...details,
              category: details.category || 'General',
              unitPrice: details.unitPrice ?? 0,
              costPrice: details.costPrice ?? 0,
              reorderPoint: details.reorderPoint ?? 0,
              isService: looksLikeService(name, details.hsnCode),
              preferredSupplierId,
            },
          });
          skuId = newSku.id;
          results.importedCount++;
          results.skusCreated.push(skuCode);
        }

        // 4. The sheet gives the quantity in this warehouse: move stock by the difference only
        if (quantityOnHand !== undefined) {
          await this.prisma.$transaction(async (tx) => {
            const rows = await tx.stockItem.findMany({ where: { skuId, warehouseId: defaultWarehouse.id } });
            const current = rows.reduce((s, r) => s + r.quantityOnHand, 0);
            await this.stock.move(tx, {
              tenantId,
              skuId,
              warehouseId: defaultWarehouse.id,
              change: quantityOnHand - current,
              type: 'adjustment',
              reason: 'Excel import',
              supplierId: preferredSupplierId,
              batchNo,
              user,
            });
            if (binId || batchNo) {
              const row = await tx.stockItem.findFirst({ where: { skuId, warehouseId: defaultWarehouse.id }, orderBy: { createdAt: 'asc' } });
              if (row) await tx.stockItem.update({ where: { id: row.id }, data: { binId: binId || row.binId, batchNo: batchNo || row.batchNo } });
            }
          }, STOCK_TX);
        }
      } catch (err: any) {
        results.errors.push(`Row ${i + 1}: ${err.message}`);
      }
    }

    return results;
  }

  /**
   * ─── Stock Transfers ──────────────────────────────────────────────────────────
   */

  /**
   * Initiate a warehouse-to-warehouse stock transfer:
   * 1. Deducts quantity from Source StockItem.quantityOnHand immediately.
   * 2. Creates StockMovement at source (type='transfer_out').
   * 3. Creates StockTransfer record with status='in_transit'.
   */
  async initiateTransfer(
    data: {
      skuId: string;
      sourceWarehouseId: string;
      destinationWarehouseId: string;
      quantity: number;
      notes?: string;
    },
    user: ScopedUser,
  ) {
    const tenantId = requireTenantId(user);

    const quantity = Number(data.quantity);
    if (!quantity || quantity <= 0) {
      throw new BadRequestException('Transfer quantity must be greater than 0.');
    }

    if (data.sourceWarehouseId === data.destinationWarehouseId) {
      throw new BadRequestException('Source and Destination warehouses must be different.');
    }

    // Role-scoping for sub_admin: must be scoped to the source warehouse
    if (user.role === 'sub_admin' && user.warehouseId && user.warehouseId !== data.sourceWarehouseId) {
      throw new ForbiddenException('Sub-Admins are only permitted to transfer stock out of their assigned warehouse.');
    }

    const sku = await this.prisma.sku.findFirst({ where: { id: data.skuId, tenantId } });
    if (!sku || sku.deletedAt) {
      throw new NotFoundException('SKU not found or has been deleted.');
    }

    const sourceWh = await this.prisma.warehouse.findFirst({ where: { id: data.sourceWarehouseId, tenantId } });
    const destWh = await this.prisma.warehouse.findFirst({ where: { id: data.destinationWarehouseId, tenantId } });
    if (!sourceWh || !destWh) {
      throw new NotFoundException('One or both specified warehouses do not exist.');
    }

    // Check source warehouse available stock
    const sourceItem = await this.prisma.stockItem.findFirst({
      where: { skuId: data.skuId, warehouseId: data.sourceWarehouseId },
    });

    const availableOnHand = sourceItem ? sourceItem.quantityOnHand - sourceItem.quantityReserved : 0;
    if (availableOnHand < quantity) {
      throw new BadRequestException(
        `Insufficient available stock at ${sourceWh.name} for SKU ${sku.skuCode}: available ${availableOnHand}, requested ${quantity}.`,
      );
    }

    // Sequential Transfer Number
    const totalTransfers = await this.prisma.stockTransfer.count({ where: { tenantId } });
    const transferNumber = `TRF-${String(totalTransfers + 1).padStart(5, '0')}`;

    const transfer = await this.prisma.$transaction(async (tx) => {
    // 1. Create Transfer record in_transit
    const created = await tx.stockTransfer.create({
      data: {
        tenantId,
        transferNumber,
        skuId: data.skuId,
        sourceWarehouseId: data.sourceWarehouseId,
        destinationWarehouseId: data.destinationWarehouseId,
        quantity,
        status: 'in_transit',
        notes: data.notes?.trim() || null,
        initiatedById: user.id,
        initiatedAt: new Date(),
      },
      include: {
        sku: true,
        sourceWarehouse: true,
        destinationWarehouse: true,
        initiatedBy: { select: { id: true, name: true, employeeCode: true } },
      },
    });

    // 2. Deduct immediately from the source
    await this.stock.move(tx, {
      tenantId,
      skuId: data.skuId,
      warehouseId: data.sourceWarehouseId,
      otherWarehouseId: data.destinationWarehouseId,
      change: -quantity,
      type: 'transfer_out',
      reason: `Sent to ${destWh.name}`,
      note: transferNumber,
      referenceType: 'transfer',
      referenceId: created.id,
      user,
      keepMarks: true,
    });
    return created;
    }, STOCK_TX);

    // 4. Audit Log
    await this.auditService.log({
      actorId: user.id,
      actorName: user.employeeCode,
      action: 'CREATE',
      entityName: 'StockTransfer',
      entityId: transfer.id,
      afterState: { transferNumber, status: 'in_transit', quantity, skuCode: sku.skuCode },
    });

    return transfer;
  }

  /**
   * Retrieve stock transfers with RBAC filtering
   */
  async getTransfers(
    user: ScopedUser,
    query?: { page?: number; limit?: number; status?: string; warehouseId?: string; search?: string },
  ) {
    const tenantId = requireTenantId(user);
    const { page, limit, skip, take } = parsePagination(query, 25, 100);

    const where: any = { tenantId };

    // Scoping for sub_admin
    if (user.role === 'sub_admin' && user.warehouseId) {
      where.OR = [
        { sourceWarehouseId: user.warehouseId },
        { destinationWarehouseId: user.warehouseId },
      ];
    } else if (query?.warehouseId) {
      where.OR = [
        { sourceWarehouseId: query.warehouseId },
        { destinationWarehouseId: query.warehouseId },
      ];
    }

    if (query?.status) {
      where.status = query.status;
    }

    if (query?.search) {
      where.OR = [
        { transferNumber: { contains: query.search } },
        { sku: { skuCode: { contains: query.search } } },
        { sku: { name: { contains: query.search } } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.stockTransfer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          sku: true,
          sourceWarehouse: true,
          destinationWarehouse: true,
          initiatedBy: { select: { id: true, name: true, employeeCode: true } },
          receivedBy: { select: { id: true, name: true, employeeCode: true } },
        },
      }),
      this.prisma.stockTransfer.count({ where }),
    ]);

    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  /**
   * Receive a stock transfer at destination warehouse:
   * 1. Credits destination StockItem.quantityOnHand.
   * 2. Creates StockMovement at destination (type='transfer_in').
   * 3. Sets Transfer status='completed' with receivedAt and receivedById.
   */
  async receiveTransfer(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);

    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: { sku: true, sourceWarehouse: true, destinationWarehouse: true },
    });

    if (!transfer) {
      throw new NotFoundException(`Stock transfer with ID ${id} not found.`);
    }

    if (transfer.status !== 'in_transit') {
      throw new BadRequestException(
        `Cannot receive transfer ${transfer.transferNumber}: Status is already "${transfer.status}".`,
      );
    }

    // Role-scoping for sub_admin: must be scoped to the destination warehouse
    if (user.role === 'sub_admin' && user.warehouseId && user.warehouseId !== transfer.destinationWarehouseId) {
      throw new ForbiddenException('Sub-Admins can only receive transfers designated for their assigned warehouse.');
    }

    await this.prisma.$transaction(async (tx) => {
      // Only one of two people pressing "Receive" together may win
      const won = await tx.stockTransfer.updateMany({
        where: { id, tenantId, status: 'in_transit' },
        data: { status: 'completed', receivedById: user.id, receivedAt: new Date() },
      });
      if (!won.count) throw new BadRequestException('This transfer was already received or cancelled.');
      await this.stock.move(tx, {
        tenantId,
        skuId: transfer.skuId,
        warehouseId: transfer.destinationWarehouseId,
        otherWarehouseId: transfer.sourceWarehouseId,
        change: transfer.quantity,
        type: 'transfer_in',
        reason: `Received from ${transfer.sourceWarehouse.name}`,
        note: transfer.transferNumber,
        referenceType: 'transfer',
        referenceId: transfer.id,
        user,
      });
    }, STOCK_TX);
    const updated = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: {
        sku: true,
        sourceWarehouse: true,
        destinationWarehouse: true,
        initiatedBy: { select: { id: true, name: true, employeeCode: true } },
        receivedBy: { select: { id: true, name: true, employeeCode: true } },
      },
    });

    // 4. Audit Log
    await this.auditService.log({
      actorId: user.id,
      actorName: user.employeeCode,
      action: 'STATUS_CHANGE',
      entityName: 'StockTransfer',
      entityId: transfer.id,
      beforeState: { status: 'in_transit' },
      afterState: { status: 'completed' },
    });

    return updated;
  }

  /**
   * Cancel an in-transit transfer:
   * 1. Reverses source deduction (credits quantity back to source warehouse).
   * 2. Creates compensating StockMovement (type='transfer_cancel').
   * 3. Sets Transfer status='cancelled'.
   */
  async cancelTransfer(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);

    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: { sku: true, sourceWarehouse: true, destinationWarehouse: true },
    });

    if (!transfer) {
      throw new NotFoundException(`Stock transfer with ID ${id} not found.`);
    }

    if (transfer.status !== 'in_transit') {
      throw new BadRequestException(
        `Cannot cancel transfer ${transfer.transferNumber}: Status is already "${transfer.status}".`,
      );
    }

    if (user.role === 'sub_admin' && user.warehouseId && user.warehouseId !== transfer.sourceWarehouseId) {
      throw new ForbiddenException('Sub-Admins can only cancel transfers originating from their assigned warehouse.');
    }

    await this.prisma.$transaction(async (tx) => {
      const won = await tx.stockTransfer.updateMany({
        where: { id, tenantId, status: 'in_transit' },
        data: { status: 'cancelled', cancelledAt: new Date() },
      });
      if (!won.count) throw new BadRequestException('This transfer was already received or cancelled.');
      await this.stock.move(tx, {
        tenantId,
        skuId: transfer.skuId,
        warehouseId: transfer.sourceWarehouseId,
        otherWarehouseId: transfer.destinationWarehouseId,
        change: transfer.quantity,
        type: 'transfer_cancel',
        reason: 'Transfer cancelled',
        note: transfer.transferNumber,
        referenceType: 'transfer',
        referenceId: transfer.id,
        user,
      });
    }, STOCK_TX);
    const updated = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: {
        sku: true,
        sourceWarehouse: true,
        destinationWarehouse: true,
        initiatedBy: { select: { id: true, name: true, employeeCode: true } },
      },
    });

    // 4. Audit Log
    await this.auditService.log({
      actorId: user.id,
      actorName: user.employeeCode,
      action: 'STATUS_CHANGE',
      entityName: 'StockTransfer',
      entityId: transfer.id,
      beforeState: { status: 'in_transit' },
      afterState: { status: 'cancelled' },
    });

    return updated;
  }

  /**
   * Aggregates total in-transit stock figures across the system
   */
  async getInTransitSummary(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const where: any = { status: 'in_transit', tenantId };
    if (user.role === 'sub_admin' && user.warehouseId) {
      where.OR = [
        { sourceWarehouseId: user.warehouseId },
        { destinationWarehouseId: user.warehouseId },
      ];
    }

    const inTransitTransfers = await this.prisma.stockTransfer.findMany({
      where,
    });

    const totalInTransitQty = inTransitTransfers.reduce((sum, t) => sum + t.quantity, 0);
    const inTransitCount = inTransitTransfers.length;

    return {
      totalInTransitQuantity: totalInTransitQty,
      inTransitTransfersCount: inTransitCount,
    };
  }

  /**
   * Complete stock movement audit ledger across warehouses and SKUs
   * (Preserves and displays all historical movements, including for soft-deleted SKUs)
   */
  async getMovements(
    user: ScopedUser,
    query?: { warehouseId?: string; skuId?: string; type?: string; page?: number; limit?: number },
  ) {
    const tenantId = requireTenantId(user);
    const { page, limit, skip, take } = parsePagination(query, 25, 100);

    const where: any = {
      sku: { tenantId },
    };

    // Scoping
    if (user.role === 'sub_admin' && user.warehouseId) {
      where.OR = [
        { sourceWarehouseId: user.warehouseId },
        { destWarehouseId: user.warehouseId },
      ];
    } else if (query?.warehouseId) {
      where.OR = [
        { sourceWarehouseId: query.warehouseId },
        { destWarehouseId: query.warehouseId },
      ];
    }

    if (query?.skuId) {
      where.skuId = query.skuId;
    }

    if (query?.type) {
      where.type = query.type;
    }

    const [items, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          sku: true,
          supplier: true,
          sourceWarehouse: true,
          destWarehouse: true,
          performedBy: { select: { id: true, name: true, employeeCode: true } },
        },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);

    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Inventory Management — Project-wise Stock Position Methods
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Helper to compute calculated fields for a Project Stock Position
   */
  private computeProjectStockFields(data: any) {
    const quantity = Number(data.quantity) || 1;
    const bomQtyPerUnit = Number(data.bomQtyPerUnit) || 1;
    const batchQty = Number(data.batchQty) || 1;
    const plannedRequirement =
      data.plannedRequirement !== undefined && data.plannedRequirement !== null && !isNaN(Number(data.plannedRequirement))
        ? Number(data.plannedRequirement)
        : bomQtyPerUnit * batchQty;

    const openingStock = Number(data.openingStock) || 0;
    const inflow = Number(data.inflow) || 0;
    const outflow = Number(data.outflow) || 0;
    const presentStock =
      data.presentStock !== undefined && data.presentStock !== null && !isNaN(Number(data.presentStock))
        ? Number(data.presentStock)
        : openingStock + inflow - outflow;

    const shortage = Math.max(0, plannedRequirement - presentStock);

    let status = data.status;
    if (!status || status === 'Auto' || status === 'Automatic' || status === 'Sufficient') {
      if (shortage <= 0 && presentStock >= plannedRequirement * 1.5) {
        status = 'Surplus';
      } else if (shortage <= 0) {
        status = 'Sufficient';
      } else if (shortage > 0 && presentStock > 0) {
        status = 'Shortage';
      } else {
        status = 'Critical Shortage';
      }
    }

    return {
      project: String(data.project || 'General Project').trim(),
      reference: String(data.reference || '-').trim(),
      quantity,
      itemCode: String(data.itemCode || data.skuCode || '').trim(),
      partValue: data.partValue ? String(data.partValue).trim() : null,
      package: data.package || data.packageType ? String(data.package || data.packageType).trim() : null,
      unit: String(data.unit || 'Nos').trim(),
      bomQtyPerUnit,
      batchQty,
      plannedRequirement,
      openingStock,
      inflow,
      outflow,
      presentStock,
      shortage,
      status,
      notes: data.notes ? String(data.notes).trim() : null,
    };
  }

  /**
   * Get all Project-wise Stock Positions with filters
   */
  /**
   * Get all Project-wise Stock Positions with filters
   */
  async getProjectStockPositions(
    user: ScopedUser,
    query?: {
      project?: string;
      search?: string;
      status?: string;
      shortageOnly?: boolean;
    },
  ) {
    const tenantId = requireTenantId(user);
    const where: any = { deletedAt: null, tenantId };

    if (query?.project && query.project !== 'all') {
      where.project = query.project;
    }

    if (query?.status && query.status !== 'all') {
      where.status = query.status;
    }

    if (query?.shortageOnly) {
      where.shortage = { gt: 0 };
    }

    if (query?.search) {
      const q = query.search.trim();
      where.AND = [
        {
          OR: [
            { project: { contains: q } },
            { reference: { contains: q } },
            { itemCode: { contains: q } },
            { partValue: { contains: q } },
            { package: { contains: q } },
            { notes: { contains: q } },
          ],
        },
      ];
    }

    const items = await this.prisma.projectStockPosition.findMany({
      where,
      orderBy: [{ project: 'asc' }, { itemCode: 'asc' }],
    });

    const projectsList = await this.prisma.projectStockPosition.findMany({
      where: { deletedAt: null, tenantId },
      select: { project: true },
      distinct: ['project'],
      orderBy: { project: 'asc' },
    });

    return {
      items,
      total: items.length,
      projects: projectsList.map((p) => p.project),
    };
  }

  /**
   * Get KPI Metrics & Health Summary for Project-wise Stock Positions
   */
  async getProjectStockSummary(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const items = await this.prisma.projectStockPosition.findMany({
      where: { deletedAt: null, tenantId },
    });

    const totalPositions = items.length;
    const uniqueProjects = new Set(items.map((i) => i.project)).size;
    const totalPlannedRequirement = items.reduce((sum, i) => sum + i.plannedRequirement, 0);
    const totalPresentStock = items.reduce((sum, i) => sum + i.presentStock, 0);
    const totalShortageQty = items.reduce((sum, i) => sum + i.shortage, 0);
    const shortageItemsCount = items.filter((i) => i.shortage > 0).length;
    const criticalItemsCount = items.filter((i) => i.status === 'Critical Shortage' || (i.shortage > 0 && i.presentStock === 0)).length;
    const sufficientCount = items.filter((i) => i.shortage === 0).length;
    const totalSuppliers = await this.prisma.supplier.count({ where: { deletedAt: null, isActive: true, tenantId } });

    return {
      totalPositions,
      uniqueProjects,
      totalPlannedRequirement,
      totalPresentStock,
      totalShortageQty,
      shortageItemsCount,
      criticalItemsCount,
      sufficientCount,
      totalSuppliers,
    };
  }

  /**
   * Get all finished products (Product lines)
   */
  async getProducts(user?: ScopedUser) {
    const tenantId = requireTenantId(user);
    return this.prisma.product.findMany({
      where: { deletedAt: null, tenantId },
      include: {
        skus: {
          where: { deletedAt: null, tenantId },
          select: { id: true, skuCode: true, name: true, category: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Seed canonical product lines (idempotent upsert)
   */
  async seedFinishedProducts(user?: ScopedUser) {
    const tenantId = requireTenantId(user);
    const products = [
      { name: 'Control Panel', category: 'Controllers', description: 'Central control station and main logic controller' },
      { name: 'Power Amplifier', category: 'Audio Systems', description: 'Commercial amplifier units for distributed audio' },
      { name: 'Intercom Station', category: 'Intercom', description: 'Two-way duplex voice communications station' },
      { name: 'Speaker Unit', category: 'Audio Systems', description: 'Flush mount and horn speakers' },
      { name: 'Zone Module', category: 'Controllers', description: 'Addressable loop and zone distribution interface' },
      { name: 'Sensors & Alarms', category: 'Safety Systems', description: 'Optical smoke, heat, and panic alarm devices' },
      { name: 'IP PBX Gateway', category: 'Telephony', description: 'SIP telephony and hybrid VoIP gateway' },
      { name: 'Access Terminal', category: 'Access Control', description: 'Biometric and RFID security terminal' },
      { name: 'Network Switch', category: 'Networking', description: 'Managed Gigabit PoE+ Network Switch' },
    ];

    const results: any[] = [];
    for (const p of products) {
      const existing = await this.prisma.product.findFirst({ where: { name: p.name, deletedAt: null, tenantId } });
      if (existing) {
        results.push({ ...existing, action: 'skipped' });
      } else {
        const created = await this.prisma.product.create({ data: { ...p, tenantId } });
        results.push({ ...created, action: 'created' });
      }
    }
    if (user?.id) {
      await this.auditService.log({
        tenantId,
        actorId: user.id,
        actorName: (user as any)?.employeeCode || (user as any)?.name || 'Admin',
        action: 'SEED_FINISHED_PRODUCTS',
        entityName: 'Product',
        entityId: tenantId,
        afterState: { totalProducts: products.length, processed: results.length },
      }).catch(() => {});
    }

    return { success: true, products: results };
  }

  /**
   * Inventory dashboard counters — supplier count + reorder alerts
   */
  async getInventoryDashboard(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const [totalSuppliers, totalProducts, skusRaw] = await Promise.all([
      this.prisma.supplier.count({ where: { deletedAt: null, isActive: true, tenantId } }),
      this.prisma.product.count({ where: { deletedAt: null, tenantId } }),
      this.prisma.sku.findMany({
        where: { deletedAt: null, tenantId },
        include: {
          stockItems: true,
          preferredSupplier: { select: { id: true, name: true, phone: true } },
        },
      }),
    ]);

    const belowReorderPoint = skusRaw
      .map((sku) => {
        const totalOnHand = (sku.stockItems || []).reduce((s, si) => s + si.quantityOnHand, 0);
        return { sku, totalOnHand, isLowStock: totalOnHand <= sku.reorderPoint };
      })
      .filter((s) => s.isLowStock)
      .map(({ sku, totalOnHand }) => ({
        id: sku.id,
        skuCode: sku.skuCode,
        name: sku.name,
        category: sku.category,
        totalOnHand,
        reorderPoint: sku.reorderPoint,
        reorderQty: sku.reorderQty,
        preferredSupplier: sku.preferredSupplier,
        preferredSupplierId: sku.preferredSupplierId,
      }));

    return {
      totalSuppliers,
      totalProducts,
      belowReorderPointCount: belowReorderPoint.length,
      belowReorderPoint,
    };
  }

  /**
   * Get all stock movements for a specific supplier (purchase history)
   */
  async getSupplierPurchases(supplierId: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const movements = await this.prisma.stockMovement.findMany({
      where: {
        supplierId,
        type: 'inward',
        sku: { tenantId },
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true, category: true } },
        performedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return movements;
  }

  /**
   * Create a new Project Stock Position
   */
  async createProjectStockPosition(data: any, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (!data.project || !data.project.trim()) {
      throw new BadRequestException('Project name is required');
    }
    if (!data.itemCode || !data.itemCode.trim()) {
      throw new BadRequestException('Item Code is required');
    }

    return this.prisma.$transaction((tx) => this.addPosition(tx, tenantId, data, user, 'Stock added for project'), STOCK_TX);
  }

  /**
   * A project row and its stock. The quantity typed is goods that came in for the project,
   * so it is added to the item's total as well as marked for the project.
   */
  private async addPosition(tx: any, tenantId: string, data: any, user: ScopedUser, reason: string) {
    const f = this.computeProjectStockFields(data);
    const code = f.itemCode;
    let sku = data.skuId
      ? await tx.sku.findFirst({ where: { id: data.skuId, tenantId } })
      : await tx.sku.findFirst({ where: { tenantId, skuCode: { equals: code, mode: 'insensitive' } } });
    if (sku?.deletedAt) sku = await tx.sku.update({ where: { id: sku.id }, data: { deletedAt: null } });
    sku ||= await tx.sku.create({
      data: {
        tenantId,
        skuCode: code,
        name: f.partValue || code,
        category: 'General',
        unit: f.unit,
        packageType: f.package,
        isService: looksLikeService(f.partValue || ''),
        unitPrice: 0,
        costPrice: 0,
        reorderPoint: 10,
        reorderQty: 50,
      },
    });
    const same = await tx.projectStockPosition.findFirst({
      where: { tenantId, skuId: sku.id, project: { equals: f.project, mode: 'insensitive' }, deletedAt: null },
    });
    const qty = f.presentStock;
    const position = same
      ? await tx.projectStockPosition.update({
          where: { id: same.id },
          data: {
            plannedRequirement: Math.max(same.plannedRequirement, f.plannedRequirement),
            inflow: roundQty(same.inflow + qty),
            ...markFields(Math.max(same.plannedRequirement, f.plannedRequirement), same.presentStock + qty),
          },
        })
      : await tx.projectStockPosition.create({ data: { ...f, skuId: sku.id, tenantId } });
    await this.stock.move(tx, { tenantId, skuId: sku.id, change: qty, reason, note: isGeneralProject(f.project) ? null : f.project, user });
    return position;
  }

  /**
   * Update an existing Project Stock Position
   */
  async updateProjectStockPosition(id: string, data: any, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const existing = await this.prisma.projectStockPosition.findFirst({
      where: { id, tenantId },
    });
    if (!existing) {
      throw new NotFoundException(`Project stock position "${id}" not found`);
    }

    await this.prisma.$transaction((tx) => this.changePosition(tx, tenantId, existing, data, user, 'Project stock changed'), STOCK_TX);
    return this.prisma.projectStockPosition.findFirst({
      where: { id, tenantId },
    });
  }

  /** A different quantity on a project row means goods came in or went out, so the item's total moves with it. */
  private async changePosition(tx: any, tenantId: string, existing: any, data: any, user: ScopedUser, reason: string) {
    const merged = { ...existing, ...data, id: existing.id, tenantId };
    if (data.status === undefined || data.presentStock !== undefined) merged.status = 'Auto';
    const f = this.computeProjectStockFields(merged);
    const { itemCode, ...fields } = f; // the item itself is renamed on the item, not here
    await tx.projectStockPosition.update({ where: { id: existing.id }, data: fields });
    const diff = roundQty(f.presentStock - existing.presentStock);
    if (existing.skuId && diff) {
      await this.stock.move(tx, {
        tenantId,
        skuId: existing.skuId,
        change: diff,
        reason,
        note: isGeneralProject(f.project) ? null : f.project,
        user,
        allowNegative: false,
      });
    }
  }

  /**
   * Remove an item from a project. The goods stay in stock, free for other work.
   */
  async deleteProjectStockPosition(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const existing = await this.prisma.projectStockPosition.findFirst({
      where: { id, tenantId },
    });
    if (!existing) {
      throw new NotFoundException(`Project stock position "${id}" not found`);
    }

    return this.prisma.projectStockPosition.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  /**
   * Bulk import / replace Project Stock Positions
   */
  async bulkImportProjectStockPositions(rows: any[], user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('Rows array cannot be empty');
    }

    const created: any[] = [];
    for (const r of rows) {
      if (!r.project && !r.itemCode) continue;
      if (!String(r.itemCode || r.skuCode || '').trim()) continue;
      created.push(await this.prisma.$transaction((tx) => this.addPosition(tx, tenantId, r, user, 'Project stock import'), STOCK_TX));
    }

    return {
      success: true,
      importedCount: created.length,
    };
  }

  /**
   * Clear all inventory data completely fresh for the tenant (SKUs, Stock Items, Movements, Transfers, Project Stock Positions)
   */
  async clearAllInventory(confirmPhrase: string, password: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);

    if (!password || typeof password !== 'string' || password.trim().length === 0) {
      throw new BadRequestException('Current password is required to wipe inventory.');
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, passwordHash: true, failedLoginAttempts: true },
    });
    if (!dbUser || !dbUser.passwordHash) {
      throw new UnauthorizedException('User credentials not found.');
    }

    const passwordValid = await bcrypt.compare(password, dbUser.passwordHash);
    if (!passwordValid) {
      const currentAttempts = (dbUser.failedLoginAttempts || 0) + 1;
      const isLocked = currentAttempts >= 5;
      const lockedUntil = isLocked ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: currentAttempts, lockoutUntil: lockedUntil },
      }).catch(() => {});
      throw new UnauthorizedException('Invalid current password.');
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, code: true },
    });

    if (!tenant) throw new NotFoundException('Tenant organization not found.');

    const companyCode = (tenant.code || '').toUpperCase();
    const expectedHyphen = `WIPE-INVENTORY-${companyCode}`;
    const expectedDirect = `WIPE-INVENTORY${companyCode}`;
    const expectedSpace = `WIPE-INVENTORY ${companyCode}`;
    const normalizedConfirm = confirmPhrase ? confirmPhrase.trim().toUpperCase() : '';
    // The phrase must name this company — the bare "WIPE-INVENTORY" (which the UI sent by default) is no longer accepted
    const isWipeConfirm =
      Boolean(companyCode) &&
      (normalizedConfirm === expectedHyphen ||
        normalizedConfirm === expectedDirect ||
        normalizedConfirm === expectedSpace);

    if (!isWipeConfirm) {
      throw new BadRequestException(`Confirmation phrase invalid. Type exactly "${expectedHyphen}".`);
    }

    // Enforce 1-hour rate limit per company via persistent AuditLog query
    const latestAuditLog = await this.prisma.auditLog.findFirst({
      where: {
        tenantId,
        action: { in: ['WIPE_TENANT_INVENTORY', 'INVENTORY_CLEAR_ALL'] },
      },
      orderBy: { timestamp: 'desc' },
    });

    if (latestAuditLog && latestAuditLog.timestamp) {
      const lastClearedTime = new Date(latestAuditLog.timestamp).getTime();
      const elapsedMs = Date.now() - lastClearedTime;
      if (elapsedMs < 3600000) {
        const remainingMins = Math.ceil((3600000 - elapsedMs) / 60000);
        throw new HttpException(
          `Clear all inventory rate limited. Maximum 1 call per hour per company. Try again in ${remainingMins} minutes.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // 0. Trigger a fresh backup as a safety net
    await this.backupService.createBackup(user);

    // 1. Delete stock positions for this tenant
    await this.prisma.projectStockPosition.deleteMany({ where: { tenantId } });

    await this.prisma.stockCheck.deleteMany({ where: { tenantId } });
    await this.prisma.buyListItem.deleteMany({ where: { tenantId } });

    // 2. Delete stock transfers for this tenant
    await this.prisma.stockTransfer.deleteMany({ where: { tenantId } });

    // 3. Delete stock movements and items for SKUs belonging to this tenant
    const tenantSkus = await this.prisma.sku.findMany({
      where: { tenantId },
      select: { id: true },
    });
    const tenantSkuIds = tenantSkus.map((s) => s.id);

    if (tenantSkuIds.length > 0) {
      await this.prisma.stockMovement.deleteMany({
        where: { skuId: { in: tenantSkuIds } },
      });

      await this.prisma.stockItem.deleteMany({
        where: { skuId: { in: tenantSkuIds } },
      });
    }

    // 4. Unlink SKUs from existing orders/invoices/quotations if any, or soft-delete unused
    const orderLines = await this.prisma.orderLine.findMany({
      where: { order: { tenantId } },
      select: { skuId: true },
    });
    const invoiceLines = await this.prisma.invoiceLine.findMany({
      where: { invoice: { tenantId } },
      select: { skuId: true },
    });
    const quoteLines = await this.prisma.quotationLine.findMany({
      where: { quotation: { tenantId } },
      select: { skuId: true },
    });

    const referencedSkuIds = new Set([
      ...orderLines.map((l) => l.skuId),
      ...invoiceLines.map((l) => l.skuId).filter(Boolean) as string[],
      ...quoteLines.map((l) => l.skuId).filter(Boolean) as string[],
    ]);

    // Delete all SKUs not locked by orders for this tenant
    await this.prisma.sku.deleteMany({
      where: {
        tenantId,
        id: { notIn: Array.from(referencedSkuIds) },
      },
    });

    // For any SKUs locked by historical orders, mark them soft-deleted so inventory catalog is 100% clean
    await this.prisma.sku.updateMany({
      where: {
        tenantId,
        id: { in: Array.from(referencedSkuIds) },
      },
      data: {
        deletedAt: new Date(),
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.id,
        actorName: (user as any)?.name || user.employeeCode || 'Administrator',
        action: 'WIPE_TENANT_INVENTORY',
        entityName: 'Inventory',
        entityId: tenantId,
        afterState: JSON.stringify({ confirmPhrase, clearedAt: new Date().toISOString() }),
      },
    }).catch(() => {});

    return {
      success: true,
      message: `All inventory data for company ${tenant.code} cleared fresh.`,
    };
  }

  // ─── Purchase Bills & Soft Copies Repository (Database Backed) ───────────────

  /**
   * High-Speed Atomic Bulk Edit for Components
   */
  async bulkEditComponents(
    body: {
      items?: Array<{ skuId?: string; positionId?: string; skuCode?: string; name?: string }>;
      positionIds?: string[];
      skuIds?: string[];
      updates?: {
        project?: string;
        supplierName?: string;
        packageType?: string;
        unit?: string;
        unitPrice?: number;
        costPrice?: number;
        taxRate?: number;
        plannedRequirement?: number;
        presentStock?: number;
      };
      rowUpdates?: Array<{
        skuId?: string;
        positionId?: string;
        project?: string;
        supplier?: string;
        packageType?: string;
        unit?: string;
        unitPrice?: number;
        taxRate?: number;
        plannedRequirement?: number;
        presentStock?: number;
      }>;
    },
    user: ScopedUser,
  ) {
    const tenantId = requireTenantId(user);
    const { items, positionIds, skuIds, updates, rowUpdates } = body;

    let updatedCount = 0;

    // Normalize rowUpdates from rowUpdates, items, or components
    let effectiveRowUpdates: any[] = Array.isArray(rowUpdates) ? [...rowUpdates] : [];
    if (effectiveRowUpdates.length === 0) {
      const candidateList = Array.isArray(items) ? items : (Array.isArray((body as any).components) ? (body as any).components : []);
      if (candidateList.length > 0) {
        effectiveRowUpdates = candidateList.map((it: any) => ({
          positionId: it.positionId || it.id,
          skuId: it.skuId,
          project: it.updates?.project ?? it.project,
          supplier: it.updates?.supplierName ?? it.updates?.supplier ?? it.supplierName ?? it.supplier,
          supplierName: it.updates?.supplierName ?? it.updates?.supplier ?? it.supplierName ?? it.supplier,
          packageType: it.updates?.packageType ?? it.updates?.unit ?? it.packageType ?? it.unit,
          unit: it.updates?.unit ?? it.updates?.packageType ?? it.unit ?? it.packageType,
          unitPrice: it.updates?.unitPrice ?? it.unitPrice,
          taxRate: it.updates?.taxRate ?? it.taxRate,
          plannedRequirement: it.updates?.plannedRequirement ?? it.plannedRequirement,
          presentStock: it.updates?.presentStock ?? it.presentStock,
        }));
      }
    }

    // Handle Mode B (Row-by-Row Spreadsheet Updates)
    if (effectiveRowUpdates.length > 0) {
      const positionUpdates = effectiveRowUpdates.filter((r) => r.positionId || r.id);
      const skuUpdates = effectiveRowUpdates.filter((r) => r.skuId);

      await this.prisma.$transaction(async (tx) => {
        for (const r of positionUpdates) {
          const targetPosId = r.positionId || r.id;
          const updateData: any = {};
          if (r.project !== undefined && r.project !== null) updateData.project = String(r.project).trim();
          if (r.packageType !== undefined && r.packageType !== null) updateData.package = String(r.packageType).trim();
          if (r.unit !== undefined && r.unit !== null) updateData.unit = String(r.unit).trim();
          if (r.supplier !== undefined || r.supplierName !== undefined) {
            const supp = (r.supplierName || r.supplier || '').trim();
            if (supp) updateData.notes = `Supplier: ${supp}`;
          }
          if (r.plannedRequirement !== undefined && r.plannedRequirement !== null && !isNaN(Number(r.plannedRequirement))) {
            updateData.plannedRequirement = Number(r.plannedRequirement);
          }
          if (r.presentStock !== undefined && r.presentStock !== null && !isNaN(Number(r.presentStock))) {
            updateData.presentStock = Number(r.presentStock);
          }

          if (Object.keys(updateData).length > 0 && targetPosId) {
            const existing = await tx.projectStockPosition.findFirst({ where: { id: targetPosId, tenantId, deletedAt: null } });
            if (existing) {
              await this.changePosition(tx, tenantId, existing, updateData, user, 'Bulk edit');
              updatedCount++;
            }
          }
        }

        for (const r of skuUpdates) {
          const updateData: any = {};
          // The bulk form shows the buying price; the selling price is left alone
          if (r.unitPrice !== undefined && r.unitPrice !== null && !isNaN(Number(r.unitPrice))) {
            updateData.costPrice = Number(r.unitPrice);
          }
          if (r.taxRate !== undefined && r.taxRate !== null && !isNaN(Number(r.taxRate))) {
            updateData.taxRate = Number(r.taxRate);
          }
          if (r.packageType) updateData.packageType = String(r.packageType).trim();
          if (r.unit) updateData.unit = String(r.unit).trim();

          if (Object.keys(updateData).length > 0 && r.skuId) {
            await tx.sku.updateMany({
              where: { id: r.skuId, tenantId },
              data: updateData,
            });
          }
        }
      });

      return {
        success: true,
        updatedCount: effectiveRowUpdates.length,
        message: `Successfully updated ${effectiveRowUpdates.length} components.`,
      };
    }

    // Handle Mode A (Fast 1-Click Batch Updates)
    if (updates && Object.keys(updates).length > 0) {
      const targetPosIds: string[] = [];
      const targetSkuIds: string[] = [];

      if (Array.isArray(positionIds)) {
        targetPosIds.push(...positionIds);
      }
      if (Array.isArray(skuIds)) {
        targetSkuIds.push(...skuIds);
      }
      if (Array.isArray(items)) {
        items.forEach((it) => {
          if (it.positionId) targetPosIds.push(it.positionId);
          if (it.skuId) targetSkuIds.push(it.skuId);
        });
      }

      const uniquePosIds = Array.from(new Set(targetPosIds));
      const uniqueSkuIds = Array.from(new Set(targetSkuIds));

      const posUpdateData: any = {};
      if (updates.project !== undefined && updates.project.trim()) {
        posUpdateData.project = updates.project.trim();
      }
      if (updates.packageType !== undefined) {
        posUpdateData.package = updates.packageType;
      }
      if (updates.unit !== undefined) {
        posUpdateData.unit = updates.unit;
      }
      if (updates.supplierName !== undefined && updates.supplierName.trim()) {
        posUpdateData.notes = `Supplier: ${updates.supplierName.trim()}`;
      }
      if (updates.plannedRequirement !== undefined && !isNaN(Number(updates.plannedRequirement))) {
        posUpdateData.plannedRequirement = Number(updates.plannedRequirement);
      }
      if (updates.presentStock !== undefined && !isNaN(Number(updates.presentStock))) {
        posUpdateData.presentStock = Number(updates.presentStock);
      }

      const skuUpdateData: any = {};
      if (updates.unitPrice !== undefined && !isNaN(Number(updates.unitPrice))) {
        skuUpdateData.costPrice = Number(updates.unitPrice);
      }
      if (updates.taxRate !== undefined && !isNaN(Number(updates.taxRate))) {
        skuUpdateData.taxRate = Number(updates.taxRate);
      }
      if (updates.packageType !== undefined) {
        skuUpdateData.packageType = updates.packageType;
      }
      if (updates.unit !== undefined) {
        skuUpdateData.unit = updates.unit;
      }

      await this.prisma.$transaction(async (tx) => {
        if (uniquePosIds.length > 0 && Object.keys(posUpdateData).length > 0) {
          const rows = await tx.projectStockPosition.findMany({ where: { id: { in: uniquePosIds }, tenantId, deletedAt: null } });
          for (const row of rows) await this.changePosition(tx, tenantId, row, posUpdateData, user, 'Bulk edit');
          updatedCount += rows.length;
        }

        if (uniqueSkuIds.length > 0 && Object.keys(skuUpdateData).length > 0) {
          await tx.sku.updateMany({
            where: { id: { in: uniqueSkuIds }, tenantId },
            data: skuUpdateData,
          });
        }
      });

      return {
        success: true,
        updatedCount: Math.max(uniquePosIds.length, uniqueSkuIds.length),
        message: `Successfully updated ${Math.max(uniquePosIds.length, uniqueSkuIds.length)} components.`,
      };
    }

    throw new BadRequestException('No updates provided for bulk edit');
  }
}



