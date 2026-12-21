/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Controller, Get, Post, Put, Patch, Delete, Param, Body, Query, Res, UseGuards, UseInterceptors, UploadedFile, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PageAccess } from '../auth/page-access.decorator';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { InventoryService } from './inventory.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { requireTenantId } from '../common/tenant.util';
import { validateUploadedFile } from '../common/file-validator';
import {
  CreateWarehouseDto,
  RecordMovementDto,
  CreateSkuDto,
  UpdateSkuDto,
  BulkDeleteSkusDto,
  ImportInventoryDto,
  TransferStockDto,
  CreateProjectStockDto,
  UpdateProjectStockDto,
  AssignProjectStockDto,
  BulkImportProjectStockDto,
  AllocateProjectStockDto,
  BulkEditComponentsDto,
  RecordPurchaseDto,
  RecordProjectStockPurchaseDto,
  RecordComponentPurchaseDto,
  ClearAllInventoryDto,
} from './dto/inventory.dto';
import { SavePartsListDto } from './dto/parts-list.dto';
import { SaveBillDto, CancelBillDto, CheckBillPaymentDto } from './dto/bill.dto';
import { BillsService } from './bills.service';
import { ItemsService } from './items.service';
import { ProductsService } from './products.service';
import { ListCheckService } from './list-check.service';
import { DuplicatesService } from './duplicates.service';
import { ApplyListDto, CheckListDto, FixCategoriesDto, MergeItemsDto } from './dto/list-check.dto';
import { AddToBuyListDto, BulkItemsDto, BuyQuantityDto, MakeProductDto, PhotoDto, ResolveStockCheckDto, SavePartsDto, StockActionDto, UpdateWarehouseDto } from './dto/item.dto';
import * as Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { Response } from 'express';
import * as multer from 'multer';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';

@Controller('inventory')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('inventory')
export class InventoryController {
  constructor(
    private inventoryService: InventoryService,
    private billsService: BillsService,
    private itemsService: ItemsService,
    private productsService: ProductsService,
    private listCheck: ListCheckService,
    private duplicates: DuplicatesService,
  ) {}

  // ─── Inventory page ─────────────────────────────────────────────────────────

  @Get('items')
  listItems(@CurrentUser() user: ScopedUser, @Query() query: any) {
    return this.itemsService.list(user, query);
  }

  @Post('items/bulk')
  bulkItems(@Body() body: BulkItemsDto, @CurrentUser() user: ScopedUser) {
    return this.itemsService.bulk(body, user);
  }

  @Get('items/:id')
  getItem(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.itemsService.get(id, user);
  }

  @Delete('items/:id')
  removeItem(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.itemsService.remove(id, user);
  }

  @Patch('items/:id/photo')
  setItemPhoto(@Param('id') id: string, @Body() body: PhotoDto, @CurrentUser() user: ScopedUser) {
    return this.itemsService.setPhoto(id, body.data, user);
  }

  // Products: items with a parts list

  @Get('assemblies')
  listAssemblies(@CurrentUser() user: ScopedUser) {
    return this.productsService.list(user);
  }

  @Put('assemblies/:id')
  saveAssembly(@Param('id') id: string, @Body() body: SavePartsDto, @CurrentUser() user: ScopedUser) {
    return this.productsService.saveParts(id, body, user);
  }

  @Post('assemblies/:id/make')
  makeAssembly(@Param('id') id: string, @Body() body: MakeProductDto, @CurrentUser() user: ScopedUser) {
    return this.productsService.make(id, body, user);
  }

  /** Check a parts list (BOM, buying list) against the inventory. Changes nothing. */
  @Post('check-list')
  checkList(@Body() body: CheckListDto, @CurrentUser() user: ScopedUser) {
    return this.listCheck.check(body, user);
  }

  /** After the check: make the new items and put what is short on the buying list */
  @Post('check-list/apply')
  applyList(@Body() body: ApplyListDto, @CurrentUser() user: ScopedUser) {
    return this.listCheck.apply(body, user);
  }

  /** For a new item: the category its name suggests and the next code */
  @Get('suggest')
  suggestItem(@Query('name') name: string, @Query('package') pack: string, @Query('category') category: string, @CurrentUser() user: ScopedUser) {
    return this.duplicates.suggest(String(name || '').slice(0, 200), String(pack || '').slice(0, 60), String(category || '').slice(0, 100), user);
  }

  /** Items under no real category whose name says what they are */
  @Get('category-fixes')
  categoryFixes(@CurrentUser() user: ScopedUser) {
    return this.duplicates.categoryFixes(user);
  }

  @Post('category-fixes')
  fixCategories(@Body() body: FixCategoriesDto, @CurrentUser() user: ScopedUser) {
    return this.duplicates.fixCategories(body.changes, user);
  }

  /** Items that are most likely the same part */
  @Get('duplicates')
  findDuplicates(@CurrentUser() user: ScopedUser) {
    return this.duplicates.find(user);
  }

  /** Keep one item and merge the others into it */
  @Post('duplicates/merge')
  mergeDuplicates(@Body() body: MergeItemsDto, @CurrentUser() user: ScopedUser) {
    return this.duplicates.merge(body.keepId, body.mergeIds, user);
  }

  /** A list of names, with or without quantities */
  @Post('parts-list')
  savePartsList(@Body() body: SavePartsListDto, @CurrentUser() user: ScopedUser) {
    return this.productsService.saveList(body, user);
  }

  @Post('stock-actions')
  stockAction(@Body() body: StockActionDto, @CurrentUser() user: ScopedUser) {
    return this.itemsService.act(body, user);
  }

  @Get('history')
  getHistory(@CurrentUser() user: ScopedUser, @Query() query: any) {
    return this.itemsService.movements(user, query);
  }

  @Get('stock-checks')
  getStockChecks(@CurrentUser() user: ScopedUser) {
    return this.itemsService.checks(user);
  }

  @Post('stock-checks/:id')
  resolveStockCheck(@Param('id') id: string, @Body() body: ResolveStockCheckDto, @CurrentUser() user: ScopedUser) {
    return this.itemsService.resolveCheck(id, body.quantity, user);
  }

  @Get('buy-list')
  getBuyList(@CurrentUser() user: ScopedUser) {
    return this.itemsService.buyList(user);
  }

  @Post('buy-list')
  addToBuyList(@Body() body: AddToBuyListDto, @CurrentUser() user: ScopedUser) {
    return this.itemsService.addToBuyList(body, user);
  }

  @Patch('buy-list/:id')
  setBuyQuantity(@Param('id') id: string, @Body() body: BuyQuantityDto, @CurrentUser() user: ScopedUser) {
    return this.itemsService.setBuyQuantity(id, body.quantity, user);
  }

  @Post('buy-list/clear')
  clearBuyList(@CurrentUser() user: ScopedUser) {
    return this.itemsService.removeFromBuyList(user);
  }

  @Post('buy-list/:id/remove')
  removeFromBuyList(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.itemsService.removeFromBuyList(user, id);
  }

  @Patch('warehouses/:id')
  updateWarehouse(@Param('id') id: string, @Body() body: UpdateWarehouseDto, @CurrentUser() user: ScopedUser) {
    return this.itemsService.updateWarehouse(id, body, user);
  }

  @Get('stock')
  getStockLevels(
    @CurrentUser() user: ScopedUser,
    @Query('warehouseId') warehouseId?: string,
    @Query('search') search?: string,
    @Query('lowStock') lowStock?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.inventoryService.getStockLevels(user, {
      warehouseId,
      search,
      lowStock: lowStock === 'true',
      page,
      limit,
    });
  }

  @Post('movements')
  recordMovement(@Body() data: RecordMovementDto, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.recordMovement(data, user);
  }

  @Get('movements')
  getMovements(
    @CurrentUser() user: ScopedUser,
    @Query('warehouseId') warehouseId?: string,
    @Query('skuId') skuId?: string,
    @Query('type') type?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.inventoryService.getMovements(user, { warehouseId, skuId, type, page, limit });
  }

  @Get('reorder-alerts')
  getReorderAlerts(@CurrentUser() user: ScopedUser) {
    return this.inventoryService.getReorderAlerts(user);
  }

  @Get('warehouses')
  getWarehouses(@CurrentUser() user: ScopedUser) {
    return this.inventoryService.getWarehouses(user);
  }

  @Post('warehouses')
  createWarehouse(
    @Body() data: CreateWarehouseDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.inventoryService.createWarehouse(data, user);
  }

  @Get('skus')
  @PageAccess('inventory', 'quotations', 'orders', 'invoices', 'suppliers')
  getSkus(@CurrentUser() user: ScopedUser, @Query('search') search?: string) {
    return this.inventoryService.getSkus(user, search);
  }

  @Get('skus/:id')
  @PageAccess('inventory', 'quotations', 'orders', 'invoices', 'suppliers')
  getSku(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.getSkuById(id, user);
  }

  @Post('skus')
  createSku(@Body() data: CreateSkuDto, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.createSku(data, user);
  }

  @Patch('skus/:id')
  updateSku(@Param('id') id: string, @Body() data: UpdateSkuDto, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.updateSku(id, data, user);
  }

  @Delete('skus/:id')
  deleteSku(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.itemsService.remove(id, user);
  }

  @Post('skus/bulk-delete')
  @Roles('administrator', 'tenant_admin', 'admin')
  async bulkDeleteSkus(@Body() body: BulkDeleteSkusDto, @CurrentUser() user: ScopedUser) {
    const trimmedConf = body.confirmation?.trim();

    // 1. Refuse auto-filled generic confirmation keywords
    const genericConfirmations = ['CONFIRM_DELETE', 'DELETE', 'CONFIRM', 'TRUE', 'YES', 'OK', 'FORCE', 'CONFIRMED'];
    if (!trimmedConf || genericConfirmations.includes(trimmedConf.toUpperCase())) {
      throw new BadRequestException('Bulk SKU deletion requires explicit typed confirmation phrase (e.g., "DELETE <count> PRODUCTS"), not an auto-filled generic keyword.');
    }

    // 2. Validate count parameter
    if (typeof body.count !== 'number' || body.count !== body.ids?.length) {
      throw new BadRequestException(`Bulk SKU deletion count mismatch: provided count (${body.count}) does not match ids length (${body.ids?.length || 0}).`);
    }

    // 3. Typed confirmation must match count pattern (e.g., "DELETE 12 PRODUCTS" or "DELETE 12 SKUS")
    const expectedCountPattern = new RegExp(`\\b${body.count}\\b`);
    if (!expectedCountPattern.test(trimmedConf) || !/^DELETE\s+\d+\s+(PRODUCTS|SKUS|ITEMS)/i.test(trimmedConf)) {
      throw new BadRequestException(`Typed confirmation must follow format "DELETE ${body.count} PRODUCTS".`);
    }

    // 4. Validate company match
    const userCompany = user.tenant?.name || '';
    const userSlug = user.tenant?.slug || '';
    const bodyCompany = (body.company || '').trim();

    if (!bodyCompany && !trimmedConf.toLowerCase().includes(userCompany.toLowerCase())) {
      throw new BadRequestException('Bulk SKU deletion requires company confirmation matching your company name.');
    }

    if (bodyCompany && userCompany) {
      if (bodyCompany.toLowerCase() !== userCompany.toLowerCase() && bodyCompany.toLowerCase() !== userSlug.toLowerCase()) {
        throw new BadRequestException(`Provided company "${bodyCompany}" does not match authorized company.`);
      }
    }

    return this.inventoryService.bulkDeleteSkus(body.ids, user, { confirmation: trimmedConf, company: bodyCompany || userCompany });
  }

  /**
   * Raw Multipart File Upload for Excel (.xlsx/.xls) or CSV with 50MB limit
   */
  @Post('import-csv')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 50 * 1024 * 1024 }, // 50MB multipart limit
    }),
  )
  async importCsv(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: ScopedUser,
    @Query('warehouseCode') warehouseCode?: string,
  ) {
    if (!file) {
      throw new BadRequestException('Spreadsheet/CSV file is required');
    }

    validateUploadedFile(file, 'spreadsheet', 50 * 1024 * 1024);

    let records: any[] = [];

    const lowerName = file.originalname.toLowerCase();

    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      try {
        const workbook = XLSX.read(file.buffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        
        // Convert to 2D array of rows to scan for real header row
        const rawRows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        
        if (!rawRows || rawRows.length === 0) {
          throw new BadRequestException('Spreadsheet is empty');
        }

        // Find the row index that contains actual column headers (skip top titles/banners)
        let headerRowIndex = -1;
        const keywords = ['sku', 'item', 'code', 'part', 'component', 'description', 'specs', 'project', 'unit', 'price', 'rate', 'quantity', 'qty', 'stock'];

        for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
          const row = rawRows[i];
          if (!Array.isArray(row)) continue;
          const rowText = row.map((c) => String(c || '').toLowerCase().trim()).join(' ');
          let matches = 0;
          for (const kw of keywords) {
            if (rowText.includes(kw)) matches++;
          }
          if (matches >= 2) {
            headerRowIndex = i;
            break;
          }
        }

        if (headerRowIndex === -1) {
          headerRowIndex = 0;
        }

        if (rawRows.length > 5000) {
          throw new BadRequestException('Spreadsheet exceeds maximum allowed rows limit of 5000.');
        }

        const bannedHeaders = new Set(['__proto__', 'constructor', 'prototype']);
        const headers = rawRows[headerRowIndex].map((h) => String(h || '').trim());
        if (headers.length > 100) {
          throw new BadRequestException('Spreadsheet exceeds maximum allowed columns limit of 100.');
        }

        for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
          const row = rawRows[r];
          if (!Array.isArray(row) || row.every((c) => c === '' || c === null || c === undefined)) {
            continue;
          }
          const obj: any = Object.create(null);
          let hasData = false;
          for (let c = 0; c < headers.length; c++) {
            const h = headers[c];
            if (h && !bannedHeaders.has(h.toLowerCase())) {
              obj[h] = row[c];
              if (row[c] !== '' && row[c] !== null && row[c] !== undefined) {
                hasData = true;
              }
            }
          }
          if (hasData) {
            records.push(obj);
          }
        }
      } catch (err: any) {
        throw new BadRequestException(`Excel parsing error: ${err.message}`);
      }
    } else {
      const csvContent = file.buffer.toString('utf-8');
      const parsed = Papa.parse(csvContent, { header: false, skipEmptyLines: true });
      const rawRows: any[][] = parsed.data as any[][];

      if (!rawRows || rawRows.length === 0) {
        throw new BadRequestException('CSV file is empty');
      }

      if (rawRows.length > 5000) {
        throw new BadRequestException('Spreadsheet exceeds maximum allowed rows limit of 5000.');
      }

      let headerRowIndex = -1;
      const keywords = ['sku', 'item', 'code', 'part', 'component', 'description', 'specs', 'project', 'unit', 'price', 'rate', 'quantity', 'qty', 'stock'];

      for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
        const row = rawRows[i];
        if (!Array.isArray(row)) continue;
        const rowText = row.map((c) => String(c || '').toLowerCase().trim()).join(' ');
        let matches = 0;
        for (const kw of keywords) {
          if (rowText.includes(kw)) matches++;
        }
        if (matches >= 2) {
          headerRowIndex = i;
          break;
        }
      }

      if (headerRowIndex === -1) {
        headerRowIndex = 0;
      }

      const bannedHeaders = new Set(['__proto__', 'constructor', 'prototype']);
      const headers = rawRows[headerRowIndex].map((h) => String(h || '').trim());
      if (headers.length > 100) {
        throw new BadRequestException('Spreadsheet exceeds maximum allowed columns limit of 100.');
      }

      for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
        const row = rawRows[r];
        if (!Array.isArray(row) || row.every((c) => c === '' || c === null || c === undefined)) {
          continue;
        }
        const obj: any = Object.create(null);
        let hasData = false;
        for (let c = 0; c < headers.length; c++) {
          const h = headers[c];
          if (h && !bannedHeaders.has(h.toLowerCase())) {
            obj[h] = row[c];
            if (row[c] !== '' && row[c] !== null && row[c] !== undefined) {
              hasData = true;
            }
          }
        }
        if (hasData) {
          records.push(obj);
        }
      }
    }

    return this.inventoryService.importSpreadsheet(records, user, warehouseCode);
  }

  @Post('import-json')
  async importJson(
    @Body() body: ImportInventoryDto,
    @CurrentUser() user: ScopedUser,
  ) {
    if (!body.records || !Array.isArray(body.records)) {
      throw new BadRequestException('Records array is required');
    }
    return this.inventoryService.importSpreadsheet(body.records, user, body.warehouseCode);
  }

  @Get('template-csv')
  downloadTemplate(@Res() res: Response) {
    const csvContent = `SKU Code,Name,Category,HSN Code,Package Type,Unit Price,Cost Price,Reorder Point,Reorder Qty,Quantity,Supplier Name,Bin\n`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="inventory_import_template.csv"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(csvContent);
  }

  // ─── Stock Transfers Endpoints ──────────────────────────────────────────────

  @Post('transfers')
  async initiateTransfer(
    @Body() body: TransferStockDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.inventoryService.initiateTransfer(body, user);
  }

  @Get('transfers')
  async getTransfers(
    @CurrentUser() user: ScopedUser,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('status') status?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('search') search?: string,
  ) {
    return this.inventoryService.getTransfers(user, { page, limit, status, warehouseId, search });
  }

  @Get('transfers/summary')
  async getTransfersSummary(@CurrentUser() user: ScopedUser) {
    return this.inventoryService.getInTransitSummary(user);
  }

  @Patch('transfers/:id/receive')
  async receiveTransfer(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.receiveTransfer(id, user);
  }

  @Patch('transfers/:id/cancel')
  async cancelTransfer(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.cancelTransfer(id, user);
  }

  // ─── Inventory Management — Project-wise Stock Position Endpoints ───────────

  @Get('project-stock')
  @PageAccess('inventory', 'bills', 'purchase_bills')
  async getProjectStock(
    @CurrentUser() user: ScopedUser,
    @Query('project') project?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('shortageOnly') shortageOnly?: string,
  ) {
    return this.inventoryService.getProjectStockPositions(user, {
      project,
      search,
      status,
      shortageOnly: shortageOnly === 'true',
    });
  }

  @Get('project-stock/summary')
  @PageAccess('inventory', 'bills', 'purchase_bills')
  async getProjectStockSummary(@CurrentUser() user: ScopedUser) {
    return this.inventoryService.getProjectStockSummary(user);
  }

  @Post('project-stock')
  async createProjectStock(@Body() data: CreateProjectStockDto, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.createProjectStockPosition(data, user);
  }

  @Patch('project-stock/:id')
  async updateProjectStock(
    @Param('id') id: string,
    @Body() data: UpdateProjectStockDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.inventoryService.updateProjectStockPosition(id, data, user);
  }

  @Post('project-stock/:id/purchase')
  @PageAccess('inventory', 'bills', 'purchase_bills')
  async recordProjectStockPurchase(
    @Param('id') id: string,
    @Body() body: RecordProjectStockPurchaseDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.billsService.projectPurchase(id, body, user);
  }

  @Post('project-stock/atomic-purchase')
  @PageAccess('inventory', 'bills', 'purchase_bills')
  async recordComponentPurchase(
    @Body() body: RecordComponentPurchaseDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.billsService.componentPurchase(body, user);
  }

  @Delete('project-stock/:id')
  async deleteProjectStock(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.deleteProjectStockPosition(id, user);
  }

  @Post('project-stock/bulk')
  async bulkImportProjectStock(@Body() body: BulkImportProjectStockDto, @CurrentUser() user: ScopedUser) {
    if (!body.rows || !Array.isArray(body.rows)) {
      throw new BadRequestException('Invalid payload: rows array required');
    }
    return this.inventoryService.bulkImportProjectStockPositions(body.rows, user);
  }

  @Post('clear-all')
  @Roles('administrator', 'tenant_admin', 'admin')
  async clearAllInventory(@Body() body: ClearAllInventoryDto, @CurrentUser() user: ScopedUser) {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Clear all inventory is strictly disabled in production.');
    }
    return this.inventoryService.clearAllInventory(body.confirmPhrase, body.password, user);
  }

  @Get('project-stock/template-csv')
  downloadProjectStockTemplate(@Res() res: Response) {
    const csvContent = `Project,Reference,Quantity,Item Code,Part Value,Package,Unit,BOM Qty / Unit,Batch Qty,Planned Requirement,Opening Stock,Inflow,Outflow,Present Stock,Shortage,Status,Notes\n`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="project_stock_position_template.csv"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(csvContent);
  }

  // ─── Finished Products (3-Tier) ─────────────────────────────────────────────

  @Get('products')
  async getProducts(@CurrentUser() user: ScopedUser) {
    return this.inventoryService.getProducts(user);
  }

  @Post('seed-products')
  @Roles('tenant_admin', 'admin')
  async seedProducts(@CurrentUser() user: ScopedUser) {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Product seeding is strictly disabled in production.');
    }
    return this.inventoryService.seedFinishedProducts(user);
  }

  // ─── Inventory Dashboard ─────────────────────────────────────────────────────

  @Get('dashboard')
  async getInventoryDashboard(@CurrentUser() user: ScopedUser) {
    return this.inventoryService.getInventoryDashboard(user);
  }

  // ─── Purchase Document Upload ────────────────────────────────────────────────

  @Post('purchase-documents/upload')
  @PageAccess('inventory', 'bills', 'purchase_bills', 'suppliers')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
    }),
  )
  async uploadPurchaseDocument(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: ScopedUser,
  ) {
    if (!file) throw new BadRequestException('File is required');

    // Kept in the database: the live server's disk is wiped on every restart
    return this.billsService.saveDocument(file, user);
  }


  // ─── Protected Streaming of Purchase Documents ──────────────────────────────


  @Get('purchase-documents/:filename')
  @PageAccess('inventory', 'bills', 'purchase_bills', 'suppliers')
  async streamPurchaseDoc(
    @Param('filename') filename: string,
    @CurrentUser() user: ScopedUser,
    @Res() res: Response,
  ) {
    const tenantId = requireTenantId(user);
    return this.serveSafeTenantDoc(tenantId, filename, user, res);
  }

  @Get('purchase-documents/:tenantId/:filename')
  @PageAccess('inventory', 'bills', 'purchase_bills', 'suppliers')
  async streamPurchaseDocWithTenant(
    @Param('tenantId') targetTenantId: string,
    @Param('filename') filename: string,
    @CurrentUser() user: ScopedUser,
    @Res() res: Response,
  ) {
    return this.serveSafeTenantDoc(targetTenantId, filename, user, res);
  }

  @Get('uploads/purchase-docs/:filename')
  @PageAccess('inventory', 'bills', 'purchase_bills', 'suppliers')
  async streamLegacyPurchaseDoc(
    @Param('filename') filename: string,
    @CurrentUser() user: ScopedUser,
    @Res() res: Response,
  ) {
    const tenantId = requireTenantId(user);
    return this.serveSafeTenantDoc(tenantId, filename, user, res);
  }

  private async serveSafeTenantDoc(
    targetTenantId: string,
    filename: string,
    user: ScopedUser,
    res: Response,
  ) {
    if (
      !filename ||
      filename.includes('..') ||
      filename.includes('/') ||
      filename.includes('\\') ||
      !targetTenantId ||
      targetTenantId.includes('..') ||
      targetTenantId.includes('/') ||
      targetTenantId.includes('\\')
    ) {
      throw new BadRequestException('Invalid filename or path traversal detected.');
    }

    const userTenantId = requireTenantId(user);
    if (user.role !== 'platform_super_admin' && userTenantId !== targetTenantId) {
      throw new ForbiddenException('Access denied to cross-tenant documents.');
    }

    const stored = await this.billsService.findDocument(targetTenantId, filename);
    if (stored) {
      res.setHeader('Content-Type', stored.mimeType);
      res.setHeader('Content-Disposition', stored.mimeType.startsWith('image/') ? 'inline' : `attachment; filename="${stored.filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(stored.data);
    }

    // Files saved on disk by older versions
    const possibleDirs = [
      path.resolve(process.cwd(), '../../purchase-documents', targetTenantId),
      path.resolve(process.cwd(), '../purchase-documents', targetTenantId),
      path.resolve(process.cwd(), 'purchase-documents', targetTenantId),
    ];

    let safePath = '';
    for (const dir of possibleDirs) {
      const candidate = path.resolve(dir, path.basename(filename));
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        safePath = candidate;
        break;
      }
    }

    if (!safePath) {
      throw new NotFoundException('Requested document was not found.');
    }

    const ext = path.extname(filename).toLowerCase();
    const isImage = ext === '.png' || ext === '.jpg' || ext === '.jpeg';
    const cleanBasename = path.basename(filename);

    if (isImage) {
      res.setHeader('Content-Disposition', 'inline');
    } else {
      res.setHeader('Content-Disposition', `attachment; filename="${cleanBasename}"`);
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(safePath);
  }

  // ─── Supplier Purchase History ───────────────────────────────────────────────

  @Get('suppliers/:supplierId/purchases')
  @PageAccess('inventory', 'suppliers')
  async getSupplierPurchases(
    @Param('supplierId') supplierId: string,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.inventoryService.getSupplierPurchases(supplierId, user);
  }

  @Post('suppliers/:supplierId/purchase')
  @PageAccess('inventory', 'suppliers')
  async recordSupplierPurchase(
    @Param('supplierId') supplierId: string,
    @Body() body: RecordPurchaseDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.billsService.supplierPurchase(supplierId, body, user);
  }

  // ─── Purchase Bills & Soft Copies Repository ─────────────────────────────────

  @Get('purchase-bills')
  @PageAccess('bills', 'purchase_bills')
  async getPurchaseBills(@CurrentUser() user: ScopedUser, @Query() query: any) {
    return this.billsService.list(user, query);
  }

  // The bill form also opens from the Inventory and Suppliers pages
  @Get('purchase-bills/form-data')
  @PageAccess('inventory', 'suppliers', 'bills', 'purchase_bills')
  async getBillFormData(@CurrentUser() user: ScopedUser) {
    return this.billsService.formData(user);
  }

  @Get('purchase-bills/:id')
  @PageAccess('bills', 'purchase_bills')
  async getPurchaseBill(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.billsService.get(id, user);
  }

  @Post('purchase-bills')
  @PageAccess('inventory', 'suppliers', 'bills', 'purchase_bills')
  async createPurchaseBill(@Body() body: SaveBillDto, @CurrentUser() user: ScopedUser) {
    return this.billsService.create(body, user);
  }

  @Patch('purchase-bills/:id')
  @PageAccess('bills', 'purchase_bills')
  async updatePurchaseBill(@Param('id') id: string, @Body() body: SaveBillDto, @CurrentUser() user: ScopedUser) {
    return this.billsService.update(id, body, user);
  }

  @Post('purchase-bills/:id/cancel')
  @PageAccess('bills', 'purchase_bills')
  async cancelPurchaseBill(@Param('id') id: string, @Body() body: CancelBillDto, @CurrentUser() user: ScopedUser) {
    return this.billsService.cancel(id, body.reason, user);
  }

  @Post('purchase-bills/:id/payment-check')
  @PageAccess('bills', 'purchase_bills')
  async checkBillPayment(@Param('id') id: string, @Body() body: CheckBillPaymentDto, @CurrentUser() user: ScopedUser) {
    return this.billsService.checkPayment(id, body.paid, user);
  }

  @Delete('purchase-bills/:id')
  @PageAccess('bills', 'purchase_bills')
  async deletePurchaseBill(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.billsService.cancel(id, 'Bill deleted', user);
  }


  // ─── High-Speed Bulk Component Editing ──────────────────────────────────────

  @Post('bulk-edit')
  async bulkEditComponents(@Body() body: BulkEditComponentsDto, @CurrentUser() user: ScopedUser) {
    return this.inventoryService.bulkEditComponents(body, user);
  }
}




