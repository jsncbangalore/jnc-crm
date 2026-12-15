/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Optional, Logger } from '@nestjs/common';
import { FlowEngineService } from '../flows/flow-engine.service';
import { moveLeadToWon } from '../leads/lead-won.util';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { ScopingService, ScopedUser } from '../auth/scoping.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { PostingService } from '../ledger/posting.service';
import { PaymentsService } from '../payments/payments.service';
import { DocumentSeriesService } from '../common/document-series.service';
import { StockEffect, StockService } from '../inventory/stock.service';
import { getIndianFinancialYear, getFinancialYearDateBounds } from '../ledger/ledger.service';
import { requireTenantId } from '../common/tenant.util';
import { parsePagination } from '../common/pagination.util';
import { calculateGst, numberToIndianWords, roundInvoiceTotal, deriveInvoiceRoundOff } from './invoice-config';
import { generateInvoicePdfBuffer } from './pdf-generator';
import { Group, TARGETS, Target, groupOf, keepSource, keyOf, leftOf, tooMuch, usedOf } from './convert.util';
import { validateLutStatus } from './lut-validator';
import { UpdateInvoiceDto } from './dto/invoicing.dto';
import { sanitizeHtml } from '../common/html-sanitize.util';
import { decryptAtRest } from '../common/encryption.util';
import { getCompanyProfileCompleteness, getUnifiedCompanyProfile, updateUnifiedCompanyProfile } from '../common/company-profile.util';
import { canAccessPage, isAdminOrSubAdminRole, isTenantAdminRole, normalizeRole } from '../common/roles-permissions';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { validateDocumentAmountLimits, isPlaceholderCustomerName } from '../common/shared-validation';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { checkProjectId } from '../projects/project-link.util';
const ptp = require('pdf-to-printer');

/** The name of each document, as it stands in emails and file names */
const DOCUMENT_TITLES: Record<string, string> = {
  tax_invoice: 'Tax Invoice', sez_invoice: 'Tax Invoice (SEZ / LUT)', proforma_invoice: 'Proforma Invoice', delivery_challan: 'Delivery Challan', credit_note: 'Credit Note', debit_note: 'Debit Note', purchase_order: 'Purchase Order', bill_of_supply: 'Bill of Supply',
};
const fileTitle = (docType: string) => (docType === 'sez_invoice' ? 'SEZ_Tax_Invoice' : (DOCUMENT_TITLES[docType] || 'Document').replace(/ /g, '_'));

@Injectable()
export class InvoicingService {
  private readonly logger = new Logger(InvoicingService.name);

  constructor(
    private prisma: PrismaService,
    private scopingService: ScopingService,
    private notificationsService: NotificationsService,
    private auditService: AuditService,
    private paymentsService: PaymentsService,
    private documentSeriesService: DocumentSeriesService,
    @Optional() private postingService?: PostingService,
    @Optional() private stock?: StockService,
    @Optional() private flows?: FlowEngineService,
  ) {}

  /**
   * Generates sequential Invoice Number per Indian Financial Year (April - March)
   * Format: [PREFIX]/26-27/0001
   * Numbers are NEVER reused even if voided.
   */
  async generateFinancialYearInvoiceNumber(date: Date = new Date(), prefix?: string, tenantId?: string, customTx?: any): Promise<string> {
    if (tenantId) {
      const res = await this.documentSeriesService.getNextDocumentNumber(
        tenantId,
        'tax_invoice',
        date,
        customTx || this.prisma,
        prefix
      );
      return res.formattedNumber;
    }

    const year = date.getFullYear();
    const month = date.getMonth(); // 0-indexed (0 = Jan, 3 = Apr, 11 = Dec)

    let fyStartYear: number;
    let fyEndYear: number;

    if (month >= 3) {
      // April to December
      fyStartYear = year;
      fyEndYear = year + 1;
    } else {
      // January to March
      fyStartYear = year - 1;
      fyEndYear = year;
    }

    const fyCode = `${String(fyStartYear).slice(-2)}-${String(fyEndYear).slice(-2)}`;
    let cleanPrefix = prefix?.trim().toUpperCase() || 'INV';
    return `${cleanPrefix}/${fyCode}/0001`;
  }

  /**
   * Generates GST-compliant Invoice from an existing Order
   */
  async generateInvoiceForOrder(
    orderId: string,
    user: ScopedUser,
    options?: { paymentTerms?: string; dueDate?: string; notes?: string; isPartial?: boolean },
  ) {
    const tenantId = requireTenantId(user);
    const scopeWhere = this.scopingService.getOrderScope(user);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, ...scopeWhere },
      include: {
        lines: { include: { sku: true } },
        contact: { include: { company: true } },
        invoices: { where: { isVoided: false } },
      },
    });

    if (!order || order.deletedAt) {
      throw new NotFoundException('Order not found');
    }

    // Must be confirmed or later
    if (order.status === 'cancelled') {
      throw new BadRequestException('Cannot generate invoice for a cancelled order');
    }

    // If an active invoice already exists and partial is not requested, return it (idempotent per order)
    if (order.invoices && order.invoices.length > 0 && !options?.isPartial) {
      return this.findOne(order.invoices[0].id, user);
    }

    // Determine Customer State for GST calculation (Home State: Karnataka)
    const customerCompany = order.contact?.company;
    const customerState = customerCompany?.state || 'Karnataka';
    const customerGstin = customerCompany?.gstin || undefined;

    return this.prisma.$transaction(async (tx) => {
      // Generate FY sequential number with row lock
      const invoiceNumber = await this.generateFinancialYearInvoiceNumber(new Date(), undefined, user.tenantId, tx);

      // Calculate line items with tax breakdown & snapshot HSN codes
      let subtotal = 0;
      let totalCgst = 0;
      let totalSgst = 0;
      let totalIgst = 0;

      const lineItemsData = order.lines.map((orderLine) => {
        const lineTaxable = orderLine.quantity * orderLine.unitPrice;
        // Dynamically read tax rate configured on the specific SKU / Line Item (e.g. 18%, 12%, 28%, 5%)
        const taxRate = orderLine.sku?.taxRate ?? orderLine.taxRate ?? 18.0;
        const taxCalc = calculateGst(lineTaxable, customerState, taxRate);

        subtotal += lineTaxable;
        totalCgst += taxCalc.cgstAmount;
        totalSgst += taxCalc.sgstAmount;
        totalIgst += taxCalc.igstAmount;

        return {
          skuId: orderLine.skuId,
          hsnCode: orderLine.sku?.hsnCode || null, // Snapshot at generation time
          description: orderLine.sku?.name || 'Electronic Security / Communication System Item',
          quantity: orderLine.quantity,
          unitPrice: orderLine.unitPrice,
          taxRate,
          cgstRate: taxCalc.cgstRate,
          cgstAmount: taxCalc.cgstAmount,
          sgstRate: taxCalc.sgstRate,
          sgstAmount: taxCalc.sgstAmount,
          igstRate: taxCalc.igstRate,
          igstAmount: taxCalc.igstAmount,
          lineTotal: taxCalc.grandTotal,
        };
      });

      // Check tenant auto-allocate advance setting (default: true)
      const tenantSetting = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { autoAllocateAdvance: true },
      });
      const autoAllocateEnabled = tenantSetting?.autoAllocateAdvance !== false;

      // Round the invoice total to the rupee; the difference prints as "Round off"
      const totalAmount = roundInvoiceTotal(subtotal + totalCgst + totalSgst + totalIgst);
      const advanceAdjusted = autoAllocateEnabled
        ? ((order.paidAmount && order.paidAmount > 0) ? order.paidAmount : (order.advanceAmount || 0))
        : 0;
      let balanceDue = Math.max(0, Number((totalAmount - advanceAdjusted).toFixed(2)));
      let initialPaymentStatus = 'unpaid';
      if (advanceAdjusted >= totalAmount - 0.5) {
        initialPaymentStatus = 'paid';
        balanceDue = 0; // only a rounding difference is left
      } else if (advanceAdjusted > 0) {
        initialPaymentStatus = 'partial';
      }

      const invoice = await tx.invoice.create({
        data: {
          tenantId: requireTenantId(user.tenantId || (order as any).tenantId),
          invoiceNumber,
          orderId: order.id,
          projectId: order.projectId,
          quotationId: order.quotationId,
          customerId: order.customerId || customerCompany?.id || undefined,
          companyId: order.customerId || customerCompany?.id || undefined,
          createdById: user.id,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          customerEmail: order.customerEmail,
          customerGstin,
          customerState,
          billingAddress: order.shippingAddress || customerCompany?.address || '',
          subtotal,
          cgstAmount: totalCgst,
          sgstAmount: totalSgst,
          igstAmount: totalIgst,
          totalAmount,
          advanceAdjusted,
          balanceDue,
          paymentStatus: initialPaymentStatus,
          transactionRef: order.paymentRef,
          paymentTerms: options?.paymentTerms || (advanceAdjusted > 0 ? `Advance Adjusted (Bal: Rs. ${balanceDue.toLocaleString('en-IN')})` : 'Net 30 Days'),
          dueDate: options?.dueDate ? new Date(options?.dueDate) : new Date(Date.now() + 30 * 86_400_000), // Net 30 days
          notes: sanitizeHtml(options?.notes || order.notes),

          lines: {
            create: lineItemsData,
          },
        },
        include: {
          lines: { include: { sku: true } },
          order: true,
          payments: true,
          createdBy: { select: { id: true, name: true, employeeCode: true } },
        },
      });

      // Record Audit Log within tx
      await this.auditService.log({
        actorId: user.id,
        actorName: user.employeeCode,
        action: 'CREATE',
        entityName: 'Invoice',
        entityId: invoice.id,
        afterState: { invoiceNumber, orderId: order.id, totalAmount },
      }, tx);

      // Link any existing unallocated advance payments on this order to the new invoice
      if (advanceAdjusted > 0) {
        const existingOrderPayments = await tx.paymentRecord.findMany({
          where: { orderId: order.id, tenantId },
          include: { allocations: true },
        });

        let remainingToAllocate = advanceAdjusted;
        for (const pmt of existingOrderPayments) {
          if (remainingToAllocate <= 0) break;
          const totalAlloc = pmt.allocations.reduce((sum: number, a: any) => sum + Number(a.amount || 0), 0);
          const unallocatedInPmt = Math.max(0, Number(pmt.amount) - totalAlloc);
          if (unallocatedInPmt > 0) {
            const toAlloc = Math.min(remainingToAllocate, unallocatedInPmt);
            await tx.paymentAllocation.create({
              data: {
                tenantId,
                paymentType: 'customer_receipt',
                paymentRecordId: pmt.id,
                invoiceId: invoice.id,
                amount: new Prisma.Decimal(toAlloc.toFixed(2)),
              },
            });
            remainingToAllocate -= toAlloc;
          }
        }
      }

      // Automated LUT Validity Verification for SEZ Invoices
      if (invoice.isSez || invoice.docType === 'sez_invoice') {
        const lutStatus = validateLutStatus(invoice.lutBondNo || '', invoice.lutValidity || '', invoice.invoiceDate);
        if (lutStatus.isExpired || lutStatus.isExpiringSoon) {
          await this.auditService.log({
            actorId: user.id,
            actorName: user.employeeCode,
            action: 'SEZ_LUT_WARNING',
            entityName: 'Invoice',
            entityId: invoice.id,
            afterState: {
              invoiceNumber: invoice.invoiceNumber,
              docType: invoice.docType,
              customerName: invoice.customerName,
              totalAmount: invoice.totalAmount,
              lutBondNo: invoice.lutBondNo,
              lutValidity: invoice.lutValidity,
              severity: lutStatus.severity,
              warningMessage: lutStatus.warningMessage,
              daysRemaining: lutStatus.daysRemaining,
              acknowledgedByUser: !!(options as any)?.lutAcknowledged,
            },
          }, tx);
        }
      }

      // Post to ledger within the same interactive transaction
      await this.postingService?.postInvoice(invoice, user, tx);

      return invoice;
    });
  }

  /**
   * Generates next sequential document number for any document type:
   * - Tax Invoice: [PREFIX]/26-27/0001 or 002/26-27
   * - SEZ Invoice: 013/25-26
   * - Proforma Invoice: 006/26-27 or PI/26-27/0001
   * - Delivery Challan: 024/26-27 or DC/26-27/0001
   */
  async getNextDocumentNumber(
    docType: string = 'tax_invoice',
    customPrefix?: string,
    user?: ScopedUser,
    customTx?: any
  ): Promise<string> {
    const tenantId = requireTenantId(user);
    const series = await this.documentSeriesService.getNextDocumentNumber(
      tenantId,
      docType,
      new Date(),
      customTx,
      customPrefix
    );
    return series.formattedNumber;
  }

  /** Read-only preview of the next document number (nothing is reserved). */
  async previewNextDocumentNumber(docType: string = 'tax_invoice', customPrefix?: string, user?: ScopedUser): Promise<string> {
    const tenantId = requireTenantId(user);
    const series = await this.documentSeriesService.peekNextDocumentNumber(tenantId, docType, new Date(), customPrefix);
    return series.formattedNumber;
  }

  /**
   * Direct creation of any document type (Tax Invoice, SEZ Invoice, Proforma Invoice, Delivery Challan)
   */
  async createDirectDocument(
    user: ScopedUser,
    dto: {
      docType?: string; // tax_invoice | sez_invoice | proforma_invoice | delivery_challan
      orderId?: string;
      quotationId?: string;
      projectId?: string;
      invoiceNumber?: string;
      invoiceDate?: string;
      dueDate?: string;
      poDate?: string;
      buyerOrderNo?: string;
      referenceNo?: string;
      deliverySchedule?: string;
      paymentTerms?: string;
      paymentStatus?: string;
      customerName: string;
      customerPhone: string;
      customerEmail?: string;
      customerGstin?: string;
      customerState?: string;
      billingAddress?: string;
      deliveryAddress?: string;
      lutBondNo?: string;
      lutValidity?: string;
      isSez?: boolean;
      advancePercent?: number;
      advanceAdjusted?: number;
      balanceDue?: number;
      paymentMethod?: string;
      transactionRef?: string;
      notes?: string;
      lines: Array<{
        skuId?: string;
        hsnCode?: string;
        description: string;
        unit?: string;
        quantity: number;
        unitPrice: number;
        taxRate?: number;
      }>;
    },
  ) {
    const tenantId = requireTenantId(user);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) {
      throw new BadRequestException('Tenant not found.');
    }

    const docType = dto.docType || 'tax_invoice';
    const isSez = docType === 'sez_invoice' || !!dto.isSez;

    // The saved invoice, PDF and ledger only support 0% (LUT). Refuse instead of silently billing without the IGST shown on screen.
    if (isSez && (dto as any).sezType === 'igst') {
      throw new BadRequestException('SEZ invoices with IGST are not supported yet. Please choose "Zero-Rated under LUT".');
    }

    const completeness = await getCompanyProfileCompleteness(this.prisma, tenantId, {
      isSez,
      dtoLutBondNo: dto.lutBondNo,
    });

    if (!completeness.complete) {
      throw new BadRequestException(
        `Cannot create invoice. Company profile in Settings is incomplete. Missing: ${completeness.missing.join(', ')}.`
      );
    }

    const fieldErrors: Record<string, string> = {};

    const rawCustName = dto.customerName?.trim();
    if (!rawCustName || isPlaceholderCustomerName(rawCustName)) {
      fieldErrors.customerName = 'A real customer is required. Generic placeholder names like Valued Client, Customer, Test, Walk-in, or NA are not permitted.';
    }

    let resolvedPhone = dto.customerPhone?.trim();
    if (!resolvedPhone) {
      if ((dto as any).customerId || (dto as any).companyId) {
        const contact = await this.prisma.contact.findFirst({
          where: { companyId: (dto as any).customerId || (dto as any).companyId, tenantId },
          select: { phone: true },
        });
        if (contact?.phone?.trim()) {
          resolvedPhone = contact.phone.trim();
        }
      }
    }
    if (!resolvedPhone) {
      resolvedPhone = '-';
    }

    const rawItems = (dto.lines && dto.lines.length > 0 ? dto.lines : (dto as any).items) || [];
    const isTaxInvoice = docType === 'tax_invoice' || docType === 'sez_invoice';

    if (!rawItems || rawItems.length === 0) {
      fieldErrors.lines = 'At least one line item is required';
    } else {
      rawItems.forEach((line: any, idx: number) => {
        if (!line.description || !line.description.trim()) {
          fieldErrors[`lines[${idx}].description`] = `Line ${idx + 1}: Description is required`;
        }
        if (line.quantity === undefined || line.quantity === null || Number(line.quantity) <= 0) {
          fieldErrors[`lines[${idx}].quantity`] = `Line ${idx + 1}: Quantity must be greater than 0`;
        } else if (!Number.isInteger(Number(line.quantity))) {
          // Quantities are stored as whole numbers; a decimal used to be rounded while the total was not
          fieldErrors[`lines[${idx}].quantity`] = `Line ${idx + 1}: Quantity must be a whole number`;
        }
        if (line.unitPrice === undefined || line.unitPrice === null || Number(line.unitPrice) < 0) {
          fieldErrors[`lines[${idx}].unitPrice`] = `Line ${idx + 1}: Unit price must be 0 or positive`;
        } else if (docType !== 'delivery_challan' && Number(line.unitPrice) <= 0) {
          fieldErrors[`lines[${idx}].unitPrice`] = `Line ${idx + 1}: Unit rate must be greater than 0`;
        }

        const effectiveTaxRate = line.taxRate !== undefined && line.taxRate !== null ? Number(line.taxRate) : 18.0;
        const isExplicitlyExempt = Boolean(
          line.isExempt ||
          line.isNilRated ||
          line.taxExemption === 'exempt' ||
          line.taxExemption === 'nil_rated' ||
          (line.taxExemptReason && String(line.taxExemptReason).trim().length > 0)
        );

        if (isTaxInvoice && effectiveTaxRate === 0 && !isExplicitlyExempt) {
          fieldErrors[`lines[${idx}].taxRate`] = `Line ${idx + 1} (${line.description || 'Item'}): Tax Invoices require a valid GST rate. A 0% GST rate is permitted only through an explicit 'Exempt or nil rated' selection.`;
        }
      });
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new BadRequestException({
        message: 'Validation failed for document creation',
        fieldErrors,
      });
    }

    // Verify skuIds to prevent P2003 foreign key violation
    const skuIds = rawItems.map((l) => l.skuId).filter((id): id is string => !!id && typeof id === 'string');
    let validSkuIds = new Set<string>();
    if (skuIds.length > 0) {
      const existingSkus = await this.prisma.sku.findMany({
        where: { id: { in: skuIds }, tenantId },
        select: { id: true },
      });
      validSkuIds = new Set(existingSkus.map((s) => s.id));
    }

    const customerState = dto.customerState || tenant.state || 'Karnataka';

    const invoiceDateObj = dto.invoiceDate ? new Date(dto.invoiceDate) : new Date();
    if (isNaN(invoiceDateObj.getTime())) {
      fieldErrors.invoiceDate = 'A valid invoice date is required.';
    }

    if (dto.dueDate && dto.invoiceDate) {
      const dueDateObj = new Date(dto.dueDate);
      if (!isNaN(dueDateObj.getTime()) && !isNaN(invoiceDateObj.getTime()) && dueDateObj < invoiceDateObj) {
        fieldErrors.dueDate = 'Due date cannot be earlier than invoice date';
      }
    }


    if (Object.keys(fieldErrors).length > 0) {
      throw new BadRequestException({
        message: 'Validation failed for document creation',
        fieldErrors,
      });
    }

    const fyCode = getIndianFinancialYear(invoiceDateObj);
    const fyBounds = getFinancialYearDateBounds(fyCode);

    let boughtBy: string | null = null; // the lead of the quotation this invoice is made from
    let boughtWith = '';
    const saved = await this.prisma.$transaction(async (tx) => {
      // Number Order Invariant: Block documents dated before the latest issued date of the same series unless an admin confirms
      const latestDoc = await tx.invoice.findFirst({
        where: {
          tenantId,
          docType,
          invoiceDate: { gte: fyBounds.start, lte: fyBounds.end },
          isVoided: false,
        },
        orderBy: { invoiceDate: 'desc' },
        select: { invoiceNumber: true, invoiceDate: true },
      });
      if (latestDoc) {
        const latestDate = new Date(latestDoc.invoiceDate);
        // Fix (2026-12-03): compare calendar days in IST, not full timestamps. A document dated
        // "today" (midnight) was wrongly blocked when an earlier document of the same day had a later time.
        const toIstDay = (d: Date) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
        const newDay = toIstDay(invoiceDateObj);
        const latestDay = toIstDay(latestDate);
        if (newDay < latestDay && !(dto as any).adminConfirmBackdate && !(dto as any).adminConfirmed) {
          throw new BadRequestException(
            `Document date (${newDay}) cannot be earlier than the latest issued document in this series (${latestDoc.invoiceNumber} dated ${latestDay}). Admin confirmation required to backdate.`
          );
        }
      }

      // Credit Note Invariant: References an existing posted invoice of the same party
      let referencedInvoice: any = null;
      if (docType === 'credit_note') {
        const refNo = (dto.referenceNo || (dto as any).invoiceId || (dto as any).originalInvoiceNumber || '').trim();
        if (!refNo) {
          throw new BadRequestException('A credit note must reference an existing posted invoice of the same party.');
        }
        referencedInvoice = await tx.invoice.findFirst({
          where: {
            tenantId,
            OR: [{ id: refNo }, { invoiceNumber: refNo }],
            docType: { in: ['tax_invoice', 'sez_invoice'] },
            isVoided: false,
          },
        });
        if (!referencedInvoice) {
          throw new BadRequestException(`Referenced invoice "${refNo}" not found, voided, or is not an active sales invoice.`);
        }
        const targetPartyId = (dto as any).companyId || (dto as any).customerId;
        if (targetPartyId && referencedInvoice.customerId && referencedInvoice.customerId !== targetPartyId && referencedInvoice.companyId !== targetPartyId) {
          throw new BadRequestException('Credit note customer does not match the customer on the referenced invoice.');
        }
      }

      const convert = (dto as any).convertFromId ? await this.checkConvert(tx, tenantId, user, docType, dto as any) : null;

      let invoiceNumber = dto.invoiceNumber?.trim();
      const isManualNumber = Boolean((dto as any).isManualNumber);

      if (isManualNumber && invoiceNumber) {
        const canManualOverride = isTenantAdminRole(user.role);
        if (!canManualOverride) {
          throw new ForbiddenException('Only administrators can manually override document numbering.');
        }
        const existing = await tx.invoice.findFirst({ where: { invoiceNumber, tenantId } });
        if (existing) {
          throw new BadRequestException({
            message: `Document number "${invoiceNumber}" already exists in the system.`,
            fieldErrors: { invoiceNumber: `Document number "${invoiceNumber}" already exists` },
          });
        }
        await this.auditService.log({
          tenantId,
          actorId: user.id,
          actorName: user.employeeCode || user.id,
          action: 'MANUAL_DOCUMENT_NUMBER_OVERRIDE',
          entityName: 'Invoice',
          entityId: invoiceNumber,
          afterState: { manualInvoiceNumber: invoiceNumber, docType },
        }, tx);
      } else {
        // A number that was once typed by hand is already used: go on to the next one
        for (let tries = 0; ; tries++) {
          const seriesResult = await this.documentSeriesService.getNextDocumentNumber(tenantId, docType, invoiceDateObj, tx);
          invoiceNumber = seriesResult.formattedNumber;
          if (tries >= 500 || !(await tx.invoice.findFirst({ where: { tenantId, invoiceNumber }, select: { id: true } }))) break;
        }
      }

      let subtotal = 0;
      let totalCgst = 0;
      let totalSgst = 0;
      let totalIgst = 0;

      const lineItemsData = rawItems.map((line: any) => {
        const lineTaxable = Number((line.quantity * line.unitPrice).toFixed(2));
        const taxRate = docType === 'delivery_challan' ? 0 : (line.taxRate ?? 18.0);
        const taxCalc = calculateGst(lineTaxable, customerState, taxRate, isSez);

        const isExplicitlyExempt = Boolean(
          line.isExempt ||
          line.isNilRated ||
          line.taxExemption === 'exempt' ||
          line.taxExemption === 'nil_rated' ||
          (line.taxExemptReason && String(line.taxExemptReason).trim().length > 0)
        );
        let description = line.description;
        if (taxRate === 0 && isExplicitlyExempt && !description.toLowerCase().includes('exempt') && !description.toLowerCase().includes('nil rated')) {
          description = `${description} (Exempt / Nil rated)`;
        }

        subtotal += lineTaxable;
        totalCgst += taxCalc.cgstAmount;
        totalSgst += taxCalc.sgstAmount;
        totalIgst += taxCalc.igstAmount;

        return {
          skuId: (line.skuId && validSkuIds.has(line.skuId)) ? line.skuId : undefined,
          hsnCode: line.hsnCode?.trim() || (docType === 'delivery_challan' ? '-' : null), // never invented: a wrong HSN on a tax invoice is worse than none
          description,
          unit: line.unit || "No's",
          sourceKey: convert?.keyFor(line) ?? null,
          quantity: Math.max(1, Math.round(Number(line.quantity) || 1)),
          unitPrice: Number(line.unitPrice) || 0,
          taxRate,
          cgstRate: taxCalc.cgstRate,
          cgstAmount: taxCalc.cgstAmount,
          sgstRate: taxCalc.sgstRate,
          sgstAmount: taxCalc.sgstAmount,
          igstRate: taxCalc.igstRate,
          igstAmount: taxCalc.igstAmount,
          lineTotal: docType === 'delivery_challan' ? lineTaxable : taxCalc.grandTotal,
        };
      });

      let totalAmount = docType === 'delivery_challan'
        ? subtotal
        : roundInvoiceTotal(isSez ? subtotal : subtotal + totalCgst + totalSgst + totalIgst);

      // High-Value Threshold check (default 1 Crore, configurable per company)
      let highValueThreshold = 10_000_000;
      try {
        const hvSetting = await this.prisma.systemSetting.findUnique({
          where: { key: `tenant:${tenantId}:highValueThreshold` },
        });
        if (hvSetting && hvSetting.value) {
          const parsed = Number(hvSetting.value);
          if (!isNaN(parsed) && parsed > 0) highValueThreshold = parsed;
        }
      } catch {}

      const isHighAmount = totalAmount > highValueThreshold;
      const isConfirmedHigh = Boolean((dto as any).confirmedHighAmount || (dto as any).confirmHighAmount);

      if (isHighAmount) {
        if (!isConfirmedHigh) {
          throw new BadRequestException('This document is above the high-value limit. Please confirm.');
        }
        const perms = await getEffectivePermissionsForUser(this.prisma, user);
        if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'invoices', 'create_edit')) {
          throw new ForbiddenException('Your role is not authorized to approve high-value documents.');
        }
      }

      // Validate Document Amount Limits (Item 8)
      const amountLimitCheck = validateDocumentAmountLimits({
        totalAmount,
        lines: lineItemsData,
        warningDocumentAmount: highValueThreshold,
        confirmedHighAmount: isConfirmedHigh,
      });
      if (!amountLimitCheck.valid) {
        throw new BadRequestException(amountLimitCheck.error);
      }
      if (amountLimitCheck.needsConfirmation) {
        throw new BadRequestException(amountLimitCheck.warning);
      }

      if (docType === 'credit_note' && referencedInvoice) {
        // Check date >= invoice date
        const invIssueDate = new Date((referencedInvoice as any).issueDate || referencedInvoice.invoiceDate || referencedInvoice.createdAt);
        const cnIssueDate = (dto as any).issueDate ? new Date((dto as any).issueDate) : (dto.invoiceDate ? new Date(dto.invoiceDate) : new Date());
        if (cnIssueDate < invIssueDate) {
          throw new BadRequestException(
            `Credit note date (${cnIssueDate.toISOString().slice(0, 10)}) cannot precede referenced invoice date (${invIssueDate.toISOString().slice(0, 10)}).`
          );
        }

        // Cap calculation: Invoice total minus earlier credit notes (NOT unpaid balance)
        const earlierCreditNotes = await tx.invoice.findMany({
          where: {
            tenantId,
            docType: 'credit_note',
            isVoided: false,
            OR: [
              { referenceNo: referencedInvoice.invoiceNumber },
              { referenceNo: referencedInvoice.id },
            ],
          },
          select: { totalAmount: true },
        });
        const earlierCnTotal = earlierCreditNotes.reduce((sum, cn) => sum + Number(cn.totalAmount || 0), 0);
        const invTotal = Number(referencedInvoice.totalAmount || 0);
        const maxAllowed = Math.max(0, Number((invTotal - earlierCnTotal).toFixed(2)));

        // A full credit against an older (unrounded) invoice can exceed it only by the rounding — cap it instead
        if (totalAmount > maxAllowed && totalAmount - maxAllowed < 1) {
          totalAmount = maxAllowed;
        }
        if (totalAmount > maxAllowed) {
          throw new BadRequestException(
            `Credit note amount (₹${totalAmount}) cannot exceed invoice total minus earlier credit notes (₹${maxAllowed}). Total invoice: ₹${invTotal}, earlier credit notes: ₹${earlierCnTotal}.`
          );
        }

        // GST statutory deadline warning (Section 34(2) of CGST Act: 30th November following financial year)
        const invYear = invIssueDate.getFullYear();
        const invMonth = invIssueDate.getMonth(); // 0-indexed: 0 is Jan, 2 is March
        const fyEndYear = invMonth >= 3 ? invYear + 1 : invYear;
        const gstDeadline = new Date(fyEndYear, 10, 30, 23, 59, 59); // 30 November
        if (cnIssueDate > gstDeadline) {
          this.logger.warn(
            `Warning: Under Section 34(2) of the CGST Act, the statutory deadline (30th November following FY ${fyEndYear - 1}-${String(fyEndYear).slice(-2)}) for GST tax adjustment on credit notes has lapsed.`
          );
        }
      }

      let resolvedCompanyId = (dto as any).companyId || (dto as any).customerId || undefined;
      if (!resolvedCompanyId) {
        if (dto.customerGstin?.trim()) {
          const matchedByGstin = await tx.company.findFirst({
            where: { tenantId, gstin: { equals: dto.customerGstin.trim(), mode: 'insensitive' }, deletedAt: null },
            select: { id: true },
          });
          if (matchedByGstin) {
            resolvedCompanyId = matchedByGstin.id;
          }
        }
        if (!resolvedCompanyId && dto.customerName?.trim()) {
          const matchedByName = await tx.company.findMany({
            where: { tenantId, name: { equals: dto.customerName.trim(), mode: 'insensitive' }, deletedAt: null },
            select: { id: true },
          });
          // Only auto-link if EXACTLY ONE company exists with this name (prevents ambiguity if two companies share name)
          if (matchedByName.length === 1) {
            resolvedCompanyId = matchedByName[0].id;
          }
        }
      }

      const advancePercent = dto.advancePercent ?? (docType === 'proforma_invoice' ? 50 : undefined);
      const advanceAmount = advancePercent ? Number(((totalAmount * advancePercent) / 100).toFixed(2)) : undefined;

      // Handle Advances: Query unallocated customer advances if applyAdvance is requested
      let effectiveAdvanceAdjusted = 0;
      const availableAdvancePayments: Array<{ payment: any; unallocated: number }> = [];
      if (((dto as any).applyAdvance || (dto.advanceAdjusted && Number(dto.advanceAdjusted) > 0)) && resolvedCompanyId) {
        const unallocatedPayments = await tx.paymentRecord.findMany({
          where: {
            tenantId,
            customerId: resolvedCompanyId,
            reversalOfId: null,
            reversals: { none: {} },
            paymentType: { not: 'refund' },
            amount: { gt: 0 },
          },
          include: { allocations: true },
          orderBy: { paymentDate: 'asc' },
        });
        let availableAdvance = 0;
        for (const p of unallocatedPayments) {
          const allocSum = (p.allocations || []).reduce((s: number, a: any) => s + Number(a.amount), 0);
          const unallocated = Number((p.amount - allocSum).toFixed(2));
          if (unallocated > 0.01) {
            availableAdvance += unallocated;
            availableAdvancePayments.push({ payment: p, unallocated });
          }
        }
        availableAdvance = Number(availableAdvance.toFixed(2));
        if (dto.advanceAdjusted && Number(dto.advanceAdjusted) > 0 && availableAdvance < 0.01) {
          throw new BadRequestException({
            message: 'No unallocated advance payments found for this customer.',
            fieldErrors: { advanceAdjusted: 'No unallocated advance payments exist for this customer.' },
          });
        }
        const requestedAdv = dto.advanceAdjusted ? Number(dto.advanceAdjusted) : availableAdvance;
        effectiveAdvanceAdjusted = Math.min(Number(totalAmount.toFixed(2)), Math.min(requestedAdv, availableAdvance));
      }

      if (effectiveAdvanceAdjusted > Number(totalAmount.toFixed(2))) {
        throw new BadRequestException(
          `Advance payment (₹${effectiveAdvanceAdjusted.toFixed(2)}) cannot exceed the invoice total amount of ₹${totalAmount.toFixed(2)}.`
        );
      }

      // What was paid on the proforma belongs to the invoice made from it
      const advanceFromPool = effectiveAdvanceAdjusted;
      const carried = convert && isTaxInvoice ? Number(Math.min(convert.paid, Math.max(0, totalAmount - effectiveAdvanceAdjusted)).toFixed(2)) : 0;
      effectiveAdvanceAdjusted = Number((effectiveAdvanceAdjusted + carried).toFixed(2));

      // Handle Record Payment Now: Single-transaction cash or electronic settlement
      const payNow = (dto as any).recordPaymentNow;
      let payNowAmount = 0;
      if (payNow && Number(payNow.amount) > 0) {
        payNowAmount = Number(Number(payNow.amount).toFixed(2));
      }

      // A credit note is money owed TO the customer: a receipt can't be recorded against it
      if (docType === 'credit_note' && (payNowAmount > 0 || effectiveAdvanceAdjusted > 0)) {
        throw new BadRequestException({
          message: 'A credit note cannot take a payment or advance. It is applied to the referenced invoice automatically.',
          fieldErrors: { payment: 'Untick "Record payment now" for a credit note' },
        });
      }

      // Payment Guard: Total payments (received + advance) cannot exceed invoice total
      if (Number((payNowAmount + effectiveAdvanceAdjusted).toFixed(2)) > Number(totalAmount.toFixed(2))) {
        throw new BadRequestException({
          message: 'Total payments (payment received + advance adjusted) cannot exceed the document total.',
          fieldErrors: { payment: 'Total payments cannot exceed document total' },
        });
      }

      // Calculate Derived Payment Status & Balance Due (NEVER manual status)
      const postAdvanceBalance = Math.max(0, Number((totalAmount - effectiveAdvanceAdjusted).toFixed(2)));
      const finalBalanceDue = Math.max(0, Number((postAdvanceBalance - payNowAmount).toFixed(2)));

      let derivedStatus = 'unpaid';
      if (totalAmount <= 0) {
        derivedStatus = 'unpaid';
      } else if (finalBalanceDue <= 0.01) {
        derivedStatus = 'paid';
      } else if (totalAmount - finalBalanceDue > 0.01) {
        derivedStatus = 'partial';
      }

      // Link to its sales order when made for one (only sales documents, only this tenant's live orders)
      let linkedOrderId: string | undefined;
      let projectId = await checkProjectId(tx, tenantId, dto.projectId);
      if (dto.orderId && ['tax_invoice', 'sez_invoice', 'bill_of_supply', 'delivery_challan', 'proforma_invoice'].includes(docType)) {
        const ord = await tx.order.findFirst({ where: { id: dto.orderId, tenantId, deletedAt: null }, select: { id: true, projectId: true } });
        if (!ord) throw new BadRequestException('The order this document is for was not found.');
        linkedOrderId = ord.id;
        if (projectId === undefined) projectId = ord.projectId;
      }
      // Made straight from a quotation: once only, and not when an order already bills it
      let linkedQuotationId: string | undefined;
      if (dto.quotationId && !linkedOrderId && isTaxInvoice) {
        await tx.$queryRaw`SELECT 1 FROM "Quotation" WHERE "id" = ${dto.quotationId} AND "tenantId" = ${tenantId} FOR UPDATE`; // two people at the same time
        const quote = await tx.quotation.findFirst({
          where: { id: dto.quotationId, tenantId, deletedAt: null },
          select: { id: true, quoteNumber: true, status: true, projectId: true, leadId: true, order: { select: { orderNumber: true } } },
        });
        if (!quote) throw new BadRequestException('The quotation this invoice is for was not found.');
        if (quote.order) throw new BadRequestException(`Quotation ${quote.quoteNumber} already became order ${quote.order.orderNumber}. Make the invoice from the order.`);
        if (!['approved', 'accepted'].includes(quote.status)) throw new BadRequestException(`Quotation ${quote.quoteNumber} must be approved first.`);
        const made = await tx.invoice.findFirst({ where: { tenantId, quotationId: quote.id, isVoided: false, docType: { in: ['tax_invoice', 'sez_invoice'] } }, select: { invoiceNumber: true } });
        if (made) throw new BadRequestException(`Quotation ${quote.quoteNumber} already has invoice ${made.invoiceNumber}.`);
        linkedQuotationId = quote.id;
        boughtBy = quote.leadId;
        boughtWith = quote.quoteNumber;
        if (projectId === undefined) projectId = quote.projectId;
      }

      let invoice;
      try {
        invoice = await tx.invoice.create({
          data: {
            tenantId,
            orderId: linkedOrderId,
            quotationId: linkedQuotationId,
            convertedFromId: convert?.source.id,
            projectId,
            companyId: resolvedCompanyId || undefined,
            customerId: resolvedCompanyId || undefined,
            invoiceNumber,
            docType,
            createdById: user.id,
            invoiceDate: dto.invoiceDate ? new Date(dto.invoiceDate) : new Date(),
            dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
            poDate: dto.poDate ? new Date(dto.poDate) : undefined,
            buyerOrderNo: dto.buyerOrderNo,
            referenceNo: dto.referenceNo,
            deliverySchedule: docType === 'purchase_order' ? (dto.deliverySchedule?.trim() || null) : null,
            paymentTerms: dto.paymentTerms?.trim() || (docType === 'delivery_challan' ? 'Immediately' : (docType === 'purchase_order' ? 'Net 30' : 'Immediate')),
            customerName: dto.customerName.trim(),
            customerPhone: resolvedPhone,
            customerEmail: dto.customerEmail,
            customerGstin: dto.customerGstin,
            customerState,
            billingAddress: dto.billingAddress,
            deliveryAddress: dto.deliveryAddress || dto.billingAddress,
            lutBondNo: isSez ? (dto.lutBondNo || tenant.lutBondNo || null) : null,
            lutValidity: isSez ? (dto.lutValidity || tenant.lutValidity || null) : null,
            isSez,
            advancePercent,
            advanceAmount,
            advanceAdjusted: effectiveAdvanceAdjusted,
            balanceDue: finalBalanceDue,
            paymentStatus: totalAmount <= 0 ? 'unpaid' : derivedStatus,
            paymentMethod: payNow?.paymentMethod || (dto as any).paymentMethod,
            transactionRef: payNow?.reference || (dto as any).transactionRef,
            subtotal: Number(subtotal.toFixed(2)),
            cgstAmount: Number(totalCgst.toFixed(2)),
            sgstAmount: Number(totalSgst.toFixed(2)),
            igstAmount: Number(totalIgst.toFixed(2)),
            totalAmount: Number(totalAmount.toFixed(2)),
            notes: sanitizeHtml(dto.notes),
            lines: {
              create: lineItemsData,
            },
          },
          include: {
            lines: { include: { sku: true } },
            order: true,
            payments: true,
            createdBy: { select: { id: true, name: true, employeeCode: true } },
          },
        });
      } catch (err: any) {
        if (err.code === 'P2002') {
          throw new BadRequestException({
            message: `Document number "${invoiceNumber}" already exists in the system.`,
            fieldErrors: { invoiceNumber: `Document number "${invoiceNumber}" already exists` },
          });
        }
        if (err.code === 'P2003') {
          throw new BadRequestException({
            message: `Referenced record does not exist for this document.`,
            fieldErrors: { general: 'Foreign key reference violation' },
          });
        }
        throw new BadRequestException({
          message: `Failed to create document: ${err.message || 'Database constraint violation'}`,
          fieldErrors: { general: err.message },
        });
      }

      // Goods on an invoice made without an order leave stock here; with an order, dispatching the order does it
      if ((dto as any).moveStock && !linkedOrderId && !convert?.stockDone) {
        await this.moveDocumentStock(tx, tenantId, invoice, user, Boolean((dto as any).allowNegativeStock));
      }

      // If advance was applied, create PaymentAllocation from existing advance payments (No double posting to ledger)
      if (carried > 0) await this.carryPayments(tx, tenantId, convert!.source, invoice.id, carried);
      if (availableAdvancePayments.length > 0 && advanceFromPool > 0) {
        let remAdvance = advanceFromPool;
        for (const adv of availableAdvancePayments) {
          if (remAdvance <= 0.01) break;
          const allocAmt = Math.min(remAdvance, adv.unallocated);
          await tx.paymentAllocation.create({
            data: {
              tenantId,
              paymentType: 'customer_receipt',
              paymentRecordId: adv.payment.id,
              invoiceId: invoice.id,
              amount: new Prisma.Decimal(allocAmt.toFixed(2)),
            },
          });
          remAdvance = Number((remAdvance - allocAmt).toFixed(2));
        }
      }

      // A credit note reduces what the customer owes on the invoice it references. Without this the
      // invoice kept its full "due", the dashboard receivable ignored the credit, and the credit note
      // itself sat "unpaid" where receipts could be allocated to it.
      if (docType === 'credit_note' && referencedInvoice && totalAmount > 0) {
        const refNow = await tx.invoice.findFirst({ where: { id: referencedInvoice.id, tenantId } });
        if (refNow && !refNow.isVoided) {
          const refDue = refNow.balanceDue != null && refNow.balanceDue >= 0 ? Number(refNow.balanceDue) : Number(refNow.totalAmount);
          const applied = Math.max(0, Math.min(Number(totalAmount.toFixed(2)), refDue));
          if (applied > 0) {
            const refNewDue = Math.max(0, Number((refDue - applied).toFixed(2)));
            await tx.invoice.update({
              where: { id: refNow.id },
              data: {
                balanceDue: refNewDue,
                paymentStatus: refNewDue <= 0.01
                  ? 'paid'
                  : (refNow.dueDate && new Date(refNow.dueDate) < new Date() ? 'overdue' : 'partial'),
              },
            });
          }
          // what is left of the credit (when the invoice was already paid) stays on the credit note as a refund due
          const cnLeft = Math.max(0, Number((totalAmount - applied).toFixed(2)));
          invoice = await tx.invoice.update({
            where: { id: invoice.id },
            data: { balanceDue: cnLeft, paymentStatus: cnLeft <= 0.01 ? 'paid' : 'unpaid' },
            include: {
              lines: { include: { sku: true } },
              order: true,
              payments: true,
              createdBy: { select: { id: true, name: true, employeeCode: true } },
            },
          });
        }
      }

      // Record Audit Log within tx
      await this.auditService.log({
        actorId: user.id,
        actorName: user.employeeCode,
        action: 'CREATE',
        entityName: 'Invoice',
        entityId: invoice.id,
        afterState: { invoiceNumber, docType, totalAmount, balanceDue: invoice.balanceDue, paymentStatus: invoice.paymentStatus },
      }, tx);

      if (isHighAmount && isConfirmedHigh) {
        await this.auditService.log({
          tenantId,
          actorId: user.id,
          actorName: user.employeeCode || user.id,
          action: 'APPROVE_HIGH_VALUE_DOCUMENT',
          entityName: 'Invoice',
          entityId: invoice.id,
          afterState: {
            who: (user as any).email || user.employeeCode || user.id,
            amount: totalAmount,
            threshold: highValueThreshold,
            document: invoice.invoiceNumber,
          },
        }, tx);
      }

      // Automated LUT Validity Verification for SEZ Invoices
      if (isSez) {
        const lutStatus = validateLutStatus(invoice.lutBondNo || '', invoice.lutValidity || '', invoice.invoiceDate);
        if (lutStatus.isExpired && !(dto as any).lutAcknowledged && !(dto as any).confirmExpiredLut) {
          throw new BadRequestException({
            message: `SEZ invoice blocked: LUT validity has expired (${lutStatus.warningMessage}). Confirmation required to proceed.`,
            fieldErrors: { lutValidity: 'LUT validity has expired. Confirmation required.' },
          });
        }
        if (lutStatus.isExpired || lutStatus.isExpiringSoon) {
          await this.auditService.log({
            actorId: user.id,
            actorName: user.employeeCode,
            action: 'SEZ_LUT_WARNING',
            entityName: 'Invoice',
            entityId: invoice.id,
            afterState: {
              invoiceNumber: invoice.invoiceNumber,
              docType: invoice.docType,
              customerName: invoice.customerName,
              totalAmount: invoice.totalAmount,
              lutBondNo: invoice.lutBondNo,
              lutValidity: invoice.lutValidity,
              severity: lutStatus.severity,
              warningMessage: lutStatus.warningMessage,
              daysRemaining: lutStatus.daysRemaining,
              acknowledgedByUser: !!(dto as any).lutAcknowledged,
            },
          }, tx);
        }
      }

      // Post to ledger within the same interactive transaction (Debit party totalAmount)
      await this.postingService?.postInvoice(invoice, user, tx);

      // If Record Payment Now was requested, create Receipt & post Ledger Credit in the SAME transaction
      if (payNowAmount > 0) {
        const receiptSeries = await this.documentSeriesService.getNextDocumentNumber(
          tenantId,
          'receipt',
          invoiceDateObj,
          tx
        );

        const payRecord = await tx.paymentRecord.create({
          data: {
            tenantId,
            invoiceId: invoice.id,
            customerId: resolvedCompanyId || null,
            amount: payNowAmount,
            paymentType: finalBalanceDue <= 0.01 ? 'full_payment' : 'partial',
            paymentMethod: payNow.paymentMethod || 'Cash',
            transactionRef: (payNow.reference || payNow.transactionRef)?.trim() || receiptSeries.formattedNumber,
            paymentDate: invoiceDateObj,
            notes: 'Payment recorded at invoice creation',
            bankAccountId: payNow.bankAccountId?.trim() || null,
            recordedById: user.id,
          },
        });

        await tx.paymentAllocation.create({
          data: {
            tenantId,
            paymentType: 'customer_receipt',
            paymentRecordId: payRecord.id,
            invoiceId: invoice.id,
            amount: new Prisma.Decimal(payNowAmount.toFixed(2)),
          },
        });

        if (resolvedCompanyId) {
          await tx.ledgerEntry.create({
            data: {
              tenantId,
              partyType: 'customer',
              partyId: resolvedCompanyId,
              entryDate: invoiceDateObj,
              financialYear: receiptSeries.financialYear,
              voucherType: 'receipt',
              voucherNo: receiptSeries.formattedNumber,
              particulars: `Receipt #${receiptSeries.formattedNumber} - ${payNow.paymentMethod || 'Cash'} [${payNow.reference || 'Creation'}]`,
              debit: new Prisma.Decimal('0.00'),
              credit: new Prisma.Decimal(payNowAmount.toFixed(2)),
              sourceType: 'payment',
              sourceId: payRecord.id,
              createdById: user.id,
            },
          });
        }

        await this.auditService.log({
          tenantId,
          actorId: user.id,
          actorName: user.employeeCode,
          action: 'PAYMENT_RECORDED',
          entityName: 'PaymentRecord',
          entityId: payRecord.id,
          afterState: {
            receiptNumber: receiptSeries.formattedNumber,
            amount: payNowAmount,
            invoiceId: invoice.id,
          },
        }, tx);
      }

      const freshInvoice = await tx.invoice.findFirst({
        where: { id: invoice.id, tenantId },
        include: {
          lines: { include: { sku: true } },
          order: true,
          payments: true,
          createdBy: { select: { id: true, name: true, employeeCode: true } },
        },
      });

      if (boughtBy && !(await moveLeadToWon(tx, tenantId, boughtBy, user.id, `Invoice ${invoiceNumber} made from quotation ${boughtWith}`))) boughtBy = null;
      return freshInvoice || invoice;
    });
    if (boughtBy) void this.flows?.stageChanged(boughtBy, 'won');
    return saved;
  }

  /**
   * Update an existing Invoice / Document.
   *
   * - Items can be replaced: totals are recalculated, what was already paid is kept, and the ledger
   *   entry and stock follow. The new total can never be lower than what was paid.
   * - Items stay locked on a credit note, and on an invoice that already has one.
   * - Payments are never taken here; they go through Record Payment so a receipt is always created.
   */
  async updateDocument(id: string, user: ScopedUser, dto: UpdateInvoiceDto) {
    const tenantId = requireTenantId(user);
    const existing = await this.prisma.invoice.findFirst({
      where: { id, tenantId },
      include: { lines: true },
    });
    if (!existing) {
      throw new NotFoundException(`Invoice ${id} not found`);
    }
    if (existing.isVoided) {
      throw new BadRequestException('This document is voided and can no longer be edited.');
    }

    const docType = existing.docType || 'tax_invoice';
    const isIssued = ['tax_invoice', 'sez_invoice', 'credit_note', 'debit_note', 'bill_of_supply'].includes(docType);
    const isSez = docType === 'sez_invoice' || !!existing.isSez;
    const isDC = docType === 'delivery_challan';

    if (dto.docType && dto.docType !== docType) {
      throw new BadRequestException('The document type cannot be changed after saving. Please create a new document instead.');
    }
    if (dto.applyAdvance || Number(dto.recordPaymentNow?.amount) > 0) {
      throw new BadRequestException('Payments cannot be added while editing a document. Save your changes, then use "Record Payment" on the document.');
    }
    if (dto.advanceAdjusted !== undefined && Math.abs(Number(dto.advanceAdjusted) - Number(existing.advanceAdjusted || 0)) > 0.01) {
      throw new BadRequestException('The advance cannot be changed while editing a document. Please use "Record Payment" instead.');
    }

    // ── Header checks ──
    const customerName = dto.customerName !== undefined ? dto.customerName.trim() : existing.customerName;
    if (dto.customerName !== undefined && customerName !== existing.customerName && (!customerName || isPlaceholderCustomerName(customerName))) {
      throw new BadRequestException({
        message: 'Please enter a real customer name.',
        fieldErrors: { customerName: 'A real customer name is required.' },
      });
    }

    const parseDate = (value: string | undefined, current: Date | null, field: string, label: string): Date | null => {
      if (value === undefined) return current;
      if (!value) return null;
      const d = new Date(value);
      if (isNaN(d.getTime())) {
        throw new BadRequestException({ message: `Please enter a valid ${label}.`, fieldErrors: { [field]: `Please enter a valid ${label}.` } });
      }
      return d;
    };
    const toIstDay = (d: Date) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
    const parsedInvoiceDate = parseDate(dto.invoiceDate, existing.invoiceDate, 'invoiceDate', 'document date') || existing.invoiceDate;
    // Same calendar day: keep the stored time, so an unrelated edit never moves the ledger entry
    const dateChanged = toIstDay(parsedInvoiceDate) !== toIstDay(existing.invoiceDate);
    const invoiceDate = dateChanged ? parsedInvoiceDate : existing.invoiceDate;
    const dueDate = parseDate(dto.dueDate, existing.dueDate, 'dueDate', 'due date');
    const poDate = parseDate(dto.poDate, existing.poDate, 'poDate', 'PO date');
    if ((dto.dueDate || dateChanged) && dueDate && toIstDay(dueDate) < toIstDay(invoiceDate)) {
      throw new BadRequestException({
        message: 'Due date cannot be earlier than the document date.',
        fieldErrors: { dueDate: 'Due date cannot be earlier than the document date.' },
      });
    }
    if (dateChanged && isIssued && getIndianFinancialYear(invoiceDate) !== getIndianFinancialYear(existing.invoiceDate)) {
      throw new BadRequestException({
        message: 'The document date must stay in the same financial year as its number.',
        fieldErrors: { invoiceDate: 'The date must stay in the same financial year.' },
      });
    }

    const invoiceNumber = dto.invoiceNumber?.trim() || existing.invoiceNumber;
    const numberChanged = invoiceNumber !== existing.invoiceNumber;
    if (numberChanged && !isTenantAdminRole(user.role)) {
      throw new ForbiddenException('Only administrators can change a document number.');
    }
    if (docType === 'credit_note' && dto.referenceNo !== undefined && dto.referenceNo.trim() !== (existing.referenceNo || '')) {
      throw new BadRequestException('The original invoice of a credit note cannot be changed. Void this credit note and create a new one.');
    }

    // ── Customer link ──
    const currentPartyId = existing.customerId || existing.companyId || null;
    const requestedPartyId = dto.customerId || dto.companyId || currentPartyId;
    const partyChanged = requestedPartyId !== currentPartyId;

    if (partyChanged) {
      const company = await this.prisma.company.findFirst({
        where: { id: requestedPartyId as string, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!company) {
        throw new BadRequestException({
          message: 'The selected customer was not found.',
          fieldErrors: { customerName: 'The selected customer was not found.' },
        });
      }
    }

    const creditNoteCount = (partyChanged || numberChanged) && isIssued && docType !== 'credit_note'
      ? await this.prisma.invoice.count({
          where: { tenantId, docType: 'credit_note', isVoided: false, referenceNo: { in: [existing.invoiceNumber, existing.id] } },
        })
      : 0;
    if (creditNoteCount > 0) {
      throw new BadRequestException(`The ${partyChanged ? 'customer' : 'number'} cannot be changed because a credit note already refers to this invoice.`);
    }
    if (partyChanged) {
      const paymentCount =
        (await this.prisma.paymentRecord.count({ where: { tenantId, invoiceId: id } })) +
        (await this.prisma.paymentAllocation.count({ where: { tenantId, invoiceId: id } }));
      if (paymentCount > 0 || docType === 'credit_note') {
        throw new BadRequestException(
          docType === 'credit_note'
            ? 'The customer of a credit note cannot be changed.'
            : 'The customer cannot be changed because a payment is already recorded on this document.',
        );
      }
    }

    // ── Items ──
    const sentLines = dto.lines && dto.lines.length > 0 ? dto.lines : dto.items && dto.items.length > 0 ? dto.items : undefined;
    const customerState = dto.customerState || existing.customerState || 'Karnataka';

    const lineKey = (l: any) =>
      JSON.stringify([(l.description || '').trim(), Number(l.quantity), Number(l.unitPrice), Number(l.taxRate ?? 18), (l.hsnCode || '').trim(), l.unit || "No's", l.skuId || null]);
    const itemsChanged = !!sentLines && JSON.stringify(existing.lines.map(lineKey).sort()) !== JSON.stringify(sentLines.map(lineKey).sort());
    if (isIssued && itemsChanged) {
      if (docType === 'credit_note') {
        throw new BadRequestException('The items of a credit note cannot be changed. Void this credit note and make a new one.');
      }
      const credited = await this.prisma.invoice.findFirst({
        where: { tenantId, docType: 'credit_note', isVoided: false, referenceNo: { in: [existing.invoiceNumber, existing.id] } },
        select: { invoiceNumber: true },
      });
      if (credited) {
        throw new BadRequestException(`The items cannot be changed because credit note ${credited.invoiceNumber} was made for this invoice. Void that credit note first.`);
      }
    }

    const replaceLines = isIssued ? itemsChanged : !!sentLines;
    const splitChanged = isIssued && !replaceLines && !isSez && customerState !== existing.customerState;
    const recalc = replaceLines || (!isIssued && customerState !== existing.customerState);

    if (replaceLines) {
      const badQty = sentLines!.findIndex((l) => !Number.isInteger(Number(l.quantity)));
      if (badQty >= 0) {
        throw new BadRequestException({
          message: `Line ${badQty + 1}: quantity must be a whole number.`,
          fieldErrors: { [`line_${badQty}_qty`]: 'Quantity must be a whole number' },
        });
      }
      const badRate = isDC ? -1 : sentLines!.findIndex((l) => !(Number(l.unitPrice) > 0));
      if (badRate >= 0) {
        throw new BadRequestException({
          message: `Line ${badRate + 1}: unit rate must be greater than 0.`,
          fieldErrors: { [`line_${badRate}_rate`]: 'Unit rate must be greater than 0' },
        });
      }
    }

    let validSkuIds = new Set<string>();
    if (replaceLines) {
      const skuIds = sentLines!.map((l) => l.skuId).filter((s): s is string => !!s);
      if (skuIds.length > 0) {
        const skus = await this.prisma.sku.findMany({ where: { id: { in: skuIds }, tenantId }, select: { id: true } });
        validSkuIds = new Set(skus.map((s) => s.id));
      }
    }

    let subtotal = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    const sourceLines: any[] = replaceLines ? sentLines! : existing.lines;
    const taxedLines = sourceLines.map((line) => {
      const lineTaxable = Number((Number(line.quantity) * Number(line.unitPrice)).toFixed(2));
      const taxRate = isDC ? 0 : (line.taxRate ?? 18.0);
      const taxCalc = calculateGst(lineTaxable, customerState, taxRate, isSez);
      subtotal += lineTaxable;
      totalCgst += taxCalc.cgstAmount;
      totalSgst += taxCalc.sgstAmount;
      totalIgst += taxCalc.igstAmount;
      return {
        line,
        taxRate,
        tax: {
          cgstRate: taxCalc.cgstRate,
          cgstAmount: taxCalc.cgstAmount,
          sgstRate: taxCalc.sgstRate,
          sgstAmount: taxCalc.sgstAmount,
          igstRate: taxCalc.igstRate,
          igstAmount: taxCalc.igstAmount,
        },
        lineTotal: isDC ? lineTaxable : taxCalc.grandTotal,
      };
    });

    const advancePercent = dto.advancePercent !== undefined ? dto.advancePercent : existing.advancePercent;
    const amounts: Prisma.InvoiceUncheckedUpdateInput = {};
    if (splitChanged) {
      // Same items and same total: only the CGST+SGST / IGST split follows the customer's state
      amounts.cgstAmount = Number(totalCgst.toFixed(2));
      amounts.sgstAmount = Number(totalSgst.toFixed(2));
      amounts.igstAmount = Number(totalIgst.toFixed(2));
    }
    let finalTotal = Number(existing.totalAmount);
    if (recalc) {
      finalTotal = Number(
        (isDC ? subtotal : roundInvoiceTotal(isSez ? subtotal : subtotal + totalCgst + totalSgst + totalIgst)).toFixed(2),
      );

      let highValueThreshold = 10_000_000;
      const hvSetting = await this.prisma.systemSetting
        .findUnique({ where: { key: `tenant:${tenantId}:highValueThreshold` } })
        .catch(() => null);
      if (Number(hvSetting?.value) > 0) highValueThreshold = Number(hvSetting!.value);
      const limitCheck = validateDocumentAmountLimits({
        totalAmount: finalTotal,
        lines: sourceLines,
        warningDocumentAmount: highValueThreshold,
        confirmedHighAmount: Boolean(dto.confirmedHighAmount || dto.confirmHighAmount),
      });
      if (!limitCheck.valid) throw new BadRequestException(limitCheck.error);
      if (limitCheck.needsConfirmation) throw new BadRequestException(limitCheck.warning);

      // Keep what has already been paid on this document
      const settled = existing.paymentStatus === 'unpaid'
        ? 0
        : Math.max(0, Number((Number(existing.totalAmount) - Number(existing.balanceDue || 0)).toFixed(2)));
      if (settled > finalTotal + 0.01) {
        throw new BadRequestException(
          `₹${settled.toFixed(2)} is already paid on this document, so the new total (₹${finalTotal.toFixed(2)}) cannot be lower than that.`,
        );
      }
      const balanceDue = Math.max(0, Number((finalTotal - settled).toFixed(2)));
      Object.assign(amounts, {
        subtotal: Number(subtotal.toFixed(2)),
        cgstAmount: Number(totalCgst.toFixed(2)),
        sgstAmount: Number(totalSgst.toFixed(2)),
        igstAmount: Number(totalIgst.toFixed(2)),
        totalAmount: finalTotal,
        balanceDue,
        paymentStatus:
          balanceDue > 0.01 && existing.paymentStatus === 'overdue'
            ? 'overdue'
            : finalTotal <= 0 || settled <= 0.01 ? 'unpaid' : balanceDue <= 0.01 ? 'paid' : 'partial',
      });
    }
    if (!isIssued) {
      amounts.advancePercent = advancePercent;
      amounts.advanceAmount = advancePercent ? Number(((finalTotal * advancePercent) / 100).toFixed(2)) : null;
    }

    const text = (value: string | undefined, current: string | null) => (value !== undefined ? value : current);

    return this.prisma.$transaction(async (tx) => {
      // A locked accounting period may not lose or gain a document
      if (isIssued) {
        const lock = await tx.ledgerLock.findUnique({ where: { tenantId } });
        if (lock?.lockedUntil && existing.invoiceDate <= new Date(lock.lockedUntil)) {
          throw new BadRequestException(
            `Accounting period locked up to ${new Date(lock.lockedUntil).toISOString().slice(0, 10)}. This document can no longer be edited.`,
          );
        }
      }

      if (recalc) {
        // A payment saved in this same moment must not be overwritten by the new balance
        await tx.$queryRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${id} FOR UPDATE`;
        const now = await tx.invoice.findUnique({ where: { id }, select: { balanceDue: true, totalAmount: true, paymentStatus: true, isVoided: true } });
        if (!now || now.isVoided || now.balanceDue !== existing.balanceDue || now.totalAmount !== existing.totalAmount || now.paymentStatus !== existing.paymentStatus) {
          throw new BadRequestException('This document was changed by someone else just now. Open it again and repeat your change.');
        }
      }

      if (replaceLines) {
        await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
        const linked = keepSource(existing.lines, sourceLines);
        await tx.invoiceLine.createMany({
          data: taxedLines.map(({ line, taxRate, tax, lineTotal }, n) => ({
            sourceKey: linked[n].sourceKey,
            invoiceId: id,
            skuId: line.skuId && validSkuIds.has(line.skuId) ? line.skuId : null,
            hsnCode: line.hsnCode?.trim() || (isDC ? '-' : null),
            description: line.description,
            unit: line.unit || "No's",
            quantity: Number(line.quantity),
            unitPrice: Number(line.unitPrice) || 0,
            taxRate,
            ...tax,
            lineTotal,
          })),
        });
      } else if (splitChanged || recalc) {
        for (const { line, tax, lineTotal } of taxedLines) {
          await tx.invoiceLine.update({ where: { id: line.id }, data: { ...tax, lineTotal } });
        }
      }

      let updated: any;
      try {
        updated = await tx.invoice.update({
          where: { id },
          data: {
            invoiceNumber,
            invoiceDate,
            dueDate,
            poDate,
            buyerOrderNo: text(dto.buyerOrderNo, existing.buyerOrderNo),
            referenceNo: text(dto.referenceNo, existing.referenceNo),
            deliverySchedule: docType === 'purchase_order' ? text(dto.deliverySchedule, existing.deliverySchedule) : existing.deliverySchedule,
            paymentTerms: dto.paymentTerms || existing.paymentTerms,
            projectId: await checkProjectId(tx, tenantId, dto.projectId),
            ...(partyChanged ? { customerId: requestedPartyId, companyId: requestedPartyId } : {}),
            customerName,
            customerPhone: dto.customerPhone || existing.customerPhone,
            customerEmail: text(dto.customerEmail, existing.customerEmail),
            customerGstin: text(dto.customerGstin, existing.customerGstin),
            customerState,
            billingAddress: text(dto.billingAddress, existing.billingAddress),
            deliveryAddress: text(dto.deliveryAddress, existing.deliveryAddress),
            lutBondNo: isSez ? dto.lutBondNo || existing.lutBondNo : existing.lutBondNo,
            lutValidity: isSez ? dto.lutValidity || existing.lutValidity : existing.lutValidity,
            notes: dto.notes !== undefined ? sanitizeHtml(dto.notes) : existing.notes,
            ...amounts,
          },
          include: {
            lines: { include: { sku: true } },
            order: true,
            payments: true,
            createdBy: { select: { id: true, name: true, employeeCode: true } },
          },
        });
      } catch (err: any) {
        if (err?.code === 'P2002') {
          throw new BadRequestException({
            message: `Document number "${invoiceNumber}" already exists in the system.`,
            fieldErrors: { invoiceNumber: `Document number "${invoiceNumber}" already exists` },
          });
        }
        throw err;
      }

      // The document moved stock: take the old lines back and move the new ones
      if (replaceLines && existing.stockApplied) {
        await this.undoDocumentStock(tx, tenantId, existing, user, 'changed');
        await this.moveDocumentStock(tx, tenantId, updated, user, Boolean(dto.allowNegativeStock));
      }

      // Record Audit Log within tx
      const auditView = (inv: any) => ({
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        customerId: inv.customerId,
        customerName: inv.customerName,
        customerGstin: inv.customerGstin,
        customerState: inv.customerState,
        totalAmount: inv.totalAmount,
        balanceDue: inv.balanceDue,
        paymentStatus: inv.paymentStatus,
        ...(replaceLines
          ? { items: inv.lines.map((l: any) => ({ description: l.description, hsnCode: l.hsnCode, unit: l.unit, quantity: l.quantity, unitPrice: l.unitPrice, taxRate: l.taxRate })) }
          : {}),
      });
      await this.auditService.log({
        tenantId,
        actorId: user.id,
        actorName: user.employeeCode,
        action: 'UPDATE',
        entityName: 'Invoice',
        entityId: updated.id,
        beforeState: auditView(existing),
        afterState: auditView(updated),
      }, tx);

      // Automated LUT Validity Verification for SEZ Invoices
      if (isSez) {
        const lutStatus = validateLutStatus(updated.lutBondNo || '', updated.lutValidity || '', updated.invoiceDate);
        if (lutStatus.isExpired || lutStatus.isExpiringSoon) {
          await this.auditService.log({
            tenantId,
            actorId: user.id,
            actorName: user.employeeCode,
            action: 'SEZ_LUT_WARNING',
            entityName: 'Invoice',
            entityId: updated.id,
            afterState: {
              invoiceNumber: updated.invoiceNumber,
              docType: updated.docType,
              customerName: updated.customerName,
              totalAmount: updated.totalAmount,
              lutBondNo: updated.lutBondNo,
              lutValidity: updated.lutValidity,
              severity: lutStatus.severity,
              warningMessage: lutStatus.warningMessage,
              daysRemaining: lutStatus.daysRemaining,
              acknowledgedByUser: !!dto.lutAcknowledged,
            },
          }, tx);
        }
      }

      // Ledger: make sure the entry exists, then keep its date, number, customer and amount in step.
      const entry = await this.postingService?.postInvoice(updated, user, tx);
      if (entry && (partyChanged || numberChanged || dateChanged || replaceLines)) {
        await tx.ledgerEntry.update({
          where: { id: entry.id },
          data: {
            ...(partyChanged ? { partyId: requestedPartyId as string } : {}),
            voucherNo: updated.invoiceNumber,
            entryDate: updated.invoiceDate,
            // credit notes never get here with changed items, so the amount is always a debit
            ...(replaceLines ? { debit: new Prisma.Decimal(Number(updated.totalAmount).toFixed(2)) } : {}),
          },
        });
      }

      return updated;
    });
  }

  // ─── Convert: one saved document becomes another ─────────────────────────

  private async convertFamily(db: any, tenantId: string, source: any) {
    const papers = { id: true, invoiceNumber: true, docType: true, isVoided: true, stockApplied: true, totalAmount: true, subtotal: true, invoiceDate: true, lines: true, convertedFromId: true } as const;
    const children: any[] = await db.invoice.findMany({ where: { tenantId, convertedFromId: source.id }, select: papers, orderBy: { createdAt: 'asc' } });
    const grand: any[] = children.length ? await db.invoice.findMany({ where: { tenantId, convertedFromId: { in: children.map((c) => c.id) } }, select: papers, orderBy: { createdAt: 'asc' } }) : [];
    const parent = source.convertedFromId ? await db.invoice.findFirst({ where: { id: source.convertedFromId, tenantId }, select: papers }) : null;
    const siblings: any[] = parent ? await db.invoice.findMany({ where: { tenantId, convertedFromId: parent.id, id: { not: source.id } }, select: papers }) : [];
    // Documents of the same order may have billed or sent the goods as well
    const ofOrder: any[] = source.orderId
      ? await db.invoice.findMany({ where: { tenantId, orderId: source.orderId, id: { not: source.id }, isVoided: false, docType: { in: ['tax_invoice', 'sez_invoice'] } }, select: papers })
      : [];
    const used = usedOf(source, children, grand.map((g) => ({ ...g, parentId: g.convertedFromId })));
    return { children, grand, parent, siblings, ofOrder, used };
  }

  /** Receipts that still count on a document, oldest first */
  private async receiptsOn(db: any, tenantId: string, invoiceId: string): Promise<any[]> {
    return db.paymentAllocation.findMany({
      where: { tenantId, invoiceId, amount: { gt: 0 }, paymentRecord: { reversalOfId: null, reversals: { none: {} } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Everything the Convert page shows */
  async convertView(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const source: any = await this.prisma.invoice.findFirst({
      where: { AND: [{ id }, this.scopingService.getInvoiceScope(user)] },
      include: { lines: { include: { sku: { select: { hsnCode: true, taxRate: true, unitPrice: true, deletedAt: true } } } }, order: { select: { orderNumber: true } } },
    });
    if (!source) throw new NotFoundException('Document not found.');
    const family = await this.convertFamily(this.prisma, tenantId, source);
    const from = family.parent;
    const billsAlready = source.docType === 'delivery_challan' && from && !from.isVoided && groupOf(from.docType) === 'billed';
    const targets = source.isVoided || billsAlready ? [] : TARGETS[source.docType] || [];
    const parentRate = new Map<string, any>(((from?.lines as any[]) || []).map((l) => [keyOf(l), l]));
    const short = (d: any) => ({ id: d.id, number: d.invoiceNumber, docType: d.docType, isVoided: d.isVoided, total: d.docType === 'delivery_challan' ? d.subtotal : d.totalAmount, date: d.invoiceDate });
    const live = [...family.children, ...family.grand].filter((d) => !d.isVoided);
    const tookStock = [source, from, ...family.siblings, ...live].find((d) => d && !d.isVoided && d.stockApplied && d.docType !== 'credit_note');
    const left = (g: Group) => leftOf(source.lines, family.used[g]);
    const paid = source.docType === 'proforma_invoice' ? (await this.receiptsOn(this.prisma, tenantId, source.id)).reduce((s, a) => s + Number(a.amount), 0) : 0;
    const [billed, sent, credited] = [left('billed'), left('sent'), left('credited')];
    return {
      source: {
        ...short(source), customerId: source.customerId || source.companyId, customerName: source.customerName, customerPhone: source.customerPhone, customerEmail: source.customerEmail,
        customerGstin: source.customerGstin, customerState: source.customerState, billingAddress: source.billingAddress, deliveryAddress: source.deliveryAddress,
        buyerOrderNo: source.buyerOrderNo, poDate: source.poDate, paymentTerms: source.paymentTerms, notes: source.notes, projectId: source.projectId, orderId: source.orderId,
        lutBondNo: source.lutBondNo, lutValidity: source.lutValidity, advancePercent: source.advancePercent, deliverySchedule: source.deliverySchedule,
      },
      targets,
      why: source.isVoided ? 'This document is void, so only a copy can be made.' : billsAlready ? `This challan belongs to invoice ${from.invoiceNumber}, so its goods are billed already.` : null,
      from: from ? short(from) : null,
      made: [...family.children, ...family.grand].map(short),
      // A proforma billed through its invoice and again through its challan would be a double bill
      alsoBilledBy: [
        ...(source.docType === 'delivery_challan' && from?.docType === 'proforma_invoice' ? family.siblings.filter((d) => !d.isVoided && groupOf(d.docType) === 'billed') : []),
        ...(source.docType === 'delivery_challan' || source.docType === 'proforma_invoice' ? family.ofOrder : []),
      ]
        .filter((d, i, all) => all.findIndex((x) => x.id === d.id) === i && d.convertedFromId !== source.id)
        .map(short),
      paid: Number(paid.toFixed(2)),
      stock: tookStock ? { by: tookStock.invoiceNumber, direct: tookStock.id === source.id } : null,
      lines: source.lines.map((l: any, n: number) => {
        // A challan is saved without GST and often without a price: take them from where the goods came from
        const before = parentRate.get(l.sourceKey || '');
        const challan = source.docType === 'delivery_challan';
        const sku = l.sku?.deletedAt ? null : l.sku;
        return {
          key: keyOf(l), skuId: sku ? l.skuId : null, description: l.description, hsnCode: l.hsnCode && l.hsnCode !== '-' ? l.hsnCode : before?.hsnCode || sku?.hsnCode || '', unit: l.unit,
          unitPrice: l.unitPrice || (challan ? before?.unitPrice || sku?.unitPrice || 0 : 0), taxRate: challan ? before?.taxRate ?? sku?.taxRate ?? 18 : l.taxRate,
          quantity: l.quantity, left: { billed: billed[n], sent: sent[n], credited: credited[n] },
        };
      }),
    };
  }

  /** Runs inside the transaction that makes the new document. The source is held, so two people cannot convert it at the same moment. */
  private async checkConvert(tx: any, tenantId: string, user: ScopedUser, docType: string, dto: { convertFromId: string; convertAgain?: boolean; lines?: any[]; items?: any[] }) {
    await tx.$queryRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${dto.convertFromId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const source = await tx.invoice.findFirst({ where: { AND: [{ id: dto.convertFromId }, this.scopingService.getInvoiceScope(user)] }, include: { lines: true } });
    if (!source) throw new BadRequestException('The document to convert was not found.');
    if (source.isVoided) throw new BadRequestException(`${source.invoiceNumber} is void and cannot be converted.`);
    const group = groupOf(docType);
    if (!group || !TARGETS[source.docType]?.includes(docType as Target)) throw new BadRequestException(`${source.invoiceNumber} cannot be converted to this kind of document.`);
    const family = await this.convertFamily(tx, tenantId, source);
    if (source.docType === 'delivery_challan' && family.parent && !family.parent.isVoided && groupOf(family.parent.docType) === 'billed') {
      throw new BadRequestException(`This challan belongs to invoice ${family.parent.invoiceNumber}, so its goods are billed already.`);
    }
    const keys = new Set<string>(source.lines.map(keyOf));
    const keyFor = (l: any): string | null => (l.sourceKey && keys.has(l.sourceKey) ? l.sourceKey : keys.has(keyOf(l)) ? keyOf(l) : null);
    const wanted = (dto.lines?.length ? dto.lines : dto.items || []).map((l: any) => ({ skuId: l.skuId, description: l.description || '', quantity: Number(l.quantity) || 0, sourceKey: keyFor(l) }));
    const over = tooMuch(source.lines, family.used[group], wanted);
    if (over.length && !dto.convertAgain) {
      const made = [...family.children, ...family.grand].filter((d) => !d.isVoided && groupOf(d.docType) === group).map((d) => d.invoiceNumber);
      throw new BadRequestException({
        code: 'ALREADY_CONVERTED',
        message: `More than is left on ${source.invoiceNumber}: ${over.slice(0, 5).join(', ')}${over.length > 5 ? ` and ${over.length - 5} more` : ''}.${made.length ? ` Already made: ${made.join(', ')}.` : ''}`,
      });
    }
    const paid = source.docType === 'proforma_invoice' ? (await this.receiptsOn(tx, tenantId, source.id)).reduce((s, a) => s + Number(a.amount), 0) : 0;
    // The goods left stock with the document this one is made from. A credit note is about goods coming back.
    return { source, keyFor, paid, stockDone: group !== 'credited' && Boolean(source.stockApplied) };
  }

  /** The receipts stay as they are; they now count on the new invoice and no longer on the proforma. */
  private async carryPayments(tx: any, tenantId: string, source: any, invoiceId: string, amount: number) {
    let rest = amount;
    for (const a of await this.receiptsOn(tx, tenantId, source.id)) {
      if (rest <= 0.001) break;
      const take = Number(Math.min(rest, Number(a.amount)).toFixed(2));
      if (take >= Number(a.amount) - 0.001) await tx.paymentAllocation.update({ where: { id: a.id }, data: { invoiceId } });
      else {
        await tx.paymentAllocation.update({ where: { id: a.id }, data: { amount: new Prisma.Decimal((Number(a.amount) - take).toFixed(2)) } });
        await tx.paymentAllocation.create({ data: { tenantId, paymentType: a.paymentType, paymentRecordId: a.paymentRecordId, invoiceId, amount: new Prisma.Decimal(take.toFixed(2)) } });
      }
      rest = Number((rest - take).toFixed(2));
    }
    const due = Math.min(Number(source.totalAmount), Number((Number(source.balanceDue || 0) + amount).toFixed(2)));
    await tx.invoice.update({ where: { id: source.id }, data: { balanceDue: due, paymentStatus: due >= Number(source.totalAmount) - 0.01 ? 'unpaid' : 'partial' } });
  }

  /**
   * Retrieve Invoices with RBAC Scoping and docType filter
   */
  async findAll(
    user: ScopedUser,
    query?: { page?: number; limit?: number; search?: string; status?: string; docType?: string },
  ) {
    const scope = this.scopingService.getInvoiceScope(user);
    const where: any = { ...scope };

    if (query?.docType && query.docType !== 'all') {
      where.docType = query.docType;
    }

    if (query?.search) {
      const searchOR = [
        { invoiceNumber: { contains: query.search, mode: 'insensitive' as const } },
        { customerName: { contains: query.search, mode: 'insensitive' as const } },
        { customerPhone: { contains: query.search, mode: 'insensitive' as const } },
        { customerEmail: { contains: query.search, mode: 'insensitive' as const } },
        { customerGstin: { contains: query.search, mode: 'insensitive' as const } },
        { buyerOrderNo: { contains: query.search, mode: 'insensitive' as const } },
      ];
      if (scope.OR) {
        where.AND = [{ OR: scope.OR }, { OR: searchOR }];
        delete where.OR;
      } else {
        where.AND = [{ OR: searchOR }];
      }
    }

    if (query?.status && query.status !== 'all') {
      where.paymentStatus = query.status;
    }

    const { page, limit, skip, take } = parsePagination(query, 50, 100);

    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          lines: true,
          order: true,
          convertedFrom: { select: { id: true, invoiceNumber: true, docType: true } },
          convertedTo: { where: { isVoided: false }, select: { id: true, invoiceNumber: true, docType: true }, orderBy: { createdAt: 'asc' } },
          payments: {
            include: { recordedBy: { select: { id: true, name: true, employeeCode: true } } },
            orderBy: { createdAt: 'desc' },
          },
          createdBy: { select: { id: true, name: true, employeeCode: true } },
        },
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      companyProfile: await this.getCompanyProfile(user),
    };
  }

  /**
   * Retrieve Single Source of Truth Company Invoice Profile
   */
  async getCompanyProfile(userOrTenantId?: ScopedUser | string) {
    const tenantId =
      typeof userOrTenantId === 'string'
        ? userOrTenantId
        : userOrTenantId?.tenantId;

    if (tenantId) {
      const profile = await getUnifiedCompanyProfile(this.prisma, tenantId);
      if (profile) return profile;
    }

    const defaultName = process.env.PRODUCT_NAME || 'CRM';
    return {
      companyName: defaultName,
      tradeName: defaultName,
      address: '',
      city: '',
      state: '',
      pincode: '',
      gstin: '',
      pan: '',
      phone: '',
      email: '',
      website: '',
      bankName: '',
      bankAccountNumber: '',
      bankIfsc: '',
      bankBranch: '',
      bankAccountHolder: defaultName,
      bankUpi: '',
      bankDetails: {
        bankName: '',
        accountNumber: '',
        ifscCode: '',
        branch: '',
        accountHolderName: defaultName,
        upiId: '',
      },
      lutBondNo: '',
      logoUrl: null,
      invoicePrefix: 'INV',
      isOnboarded: false,
      completeness: {
        complete: false,
        missing: ['Company profile not found'],
      },
    };
  }

  /**
   * Evaluates company profile completeness for tenant.
   */
  async getCompleteness(tenantId: string, options?: { isSez?: boolean; dtoLutBondNo?: string }) {
    return getCompanyProfileCompleteness(this.prisma, tenantId, options);
  }

  /**
   * Retrieve Signatory Settings (Signature & Stamp)
   */
  async getSignatorySettings(userOrTenantId?: ScopedUser | string) {
    const tenantId =
      typeof userOrTenantId === 'string'
        ? userOrTenantId
        : userOrTenantId?.tenantId;

    if (tenantId) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
      });

      if (tenant) {
        return {
          companyName: tenant.name || process.env.PRODUCT_NAME || 'CRM',
          signatoryName: tenant.signatoryName || `${tenant.name} Authorized Signatory`,
          signatoryDesignation: tenant.signatoryDesignation || 'Authorized Signatory',
          signatureImage: tenant.signatureUrl || null,
          stampImage: tenant.stampUrl || null,
        };
      }
    }

    const settingKey = tenantId ? `tenant:${tenantId}:invoice_signatory_config` : 'invoice_signatory_config';
    const setting = await this.prisma.systemSetting.findUnique({
      where: { key: settingKey },
    });

    const defaultCompanyName = (process.env.PRODUCT_NAME || '').trim() || 'Company';

    if (!setting) {
      return {
        companyName: defaultCompanyName,
        signatoryName: '',
        signatoryDesignation: '',
        signatureImage: null,
        stampImage: null,
      };
    }

    try {
      const parsed = JSON.parse(setting.value);
      return {
        companyName: parsed.companyName || defaultCompanyName,
        signatoryName: parsed.signatoryName || '',
        signatoryDesignation: parsed.signatoryDesignation || '',
        signatureImage: parsed.signatureImage || null,
        stampImage: parsed.stampImage || null,
      };
    } catch {
      return {
        companyName: defaultCompanyName,
        signatoryName: '',
        signatoryDesignation: '',
        signatureImage: null,
        stampImage: null,
      };
    }
  }

  /**
   * Update Signatory Settings (Admin & Super Admin only)
   */
  async updateSignatorySettings(
    user: ScopedUser,
    dto: {
      companyName?: string;
      signatoryName?: string;
      signatoryDesignation?: string;
      signatureImage?: string | null;
      stampImage?: string | null;
    },
  ) {
    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'branding', 'create_edit')) {
      throw new ForbiddenException('Only Administrators can modify Invoice Signatory and Stamp settings.');
    }

    const tenantId = requireTenantId(user);

    const defaultCompanyName = (process.env.PRODUCT_NAME || '').trim() || 'Company';
    let resolvedCompanyName = dto.companyName?.trim() || defaultCompanyName;

    if (tenantId) {
      const updateData: any = {
        signatoryName: dto.signatoryName,
        signatoryDesignation: dto.signatoryDesignation,
        signatureUrl: dto.signatureImage,
        stampUrl: dto.stampImage,
      };

      if (dto.companyName?.trim()) {
        updateData.name = dto.companyName.trim();
        resolvedCompanyName = dto.companyName.trim();
      }

      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: updateData,
      });
    }

    const payload = {
      companyName: resolvedCompanyName,
      signatoryName: dto.signatoryName || '',
      signatoryDesignation: dto.signatoryDesignation || '',
      signatureImage: dto.signatureImage || null,
      stampImage: dto.stampImage || null,
    };

    const settingKey = `tenant:${tenantId}:invoice_signatory_config`;
    await this.prisma.systemSetting.upsert({
      where: { key: settingKey },
      update: { value: JSON.stringify(payload) },
      create: { key: settingKey, value: JSON.stringify(payload) },
    });

    return payload;
  }

  /**
   * Update Tenant Legal Company Invoicing Profile & Bank Details
   */
  async updateCompanyProfile(user: ScopedUser, dto: any) {
    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'branding', 'create_edit')) {
      throw new ForbiddenException('Only Administrators can modify Company Profile and Invoicing settings.');
    }

    const tenantId = requireTenantId(user);
    return updateUnifiedCompanyProfile(this.prisma, tenantId, dto);
  }

  /**
   * Get single invoice by ID with items, company header profile, and signatory config
   */
  async findOne(id: string, user: ScopedUser) {
    const scope = this.scopingService.getInvoiceScope(user);
    const invoice = await this.prisma.invoice.findFirst({
      // AND: a scope can have its own OR, which must not replace the id that was asked for
      where: { AND: [{ OR: [{ id }, { invoiceNumber: id }] }, scope] },
      include: {
        lines: { include: { sku: true } },
        // shipments this document went with (courier + AWB)
        shipments: {
          select: { id: true, shipmentNumber: true, courierName: true, trackingNumber: true, dispatchedAt: true, status: true },
          orderBy: { dispatchedAt: 'asc' },
        },
        company: {
          include: {
            contacts: {
              where: { deletedAt: null, tenantId: scope.tenantId },
              orderBy: { isPrimary: 'desc' },
            },
          },
        },
        order: {
          include: {
            contact: {
              include: { company: true },
            },
            createdBy: { select: { id: true, name: true, employeeCode: true } },
          },
        },
        payments: {
          include: {
            recordedBy: { select: { id: true, name: true, employeeCode: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        createdBy: { select: { id: true, name: true, employeeCode: true } },
      },
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }

    // Determine default billing email candidate:
    const defaultBillingEmail =
      invoice.company?.billingEmail ||
      invoice.order?.contact?.email ||
      invoice.company?.contacts?.[0]?.email ||
      invoice.customerEmail ||
      null;

    const targetTenantId = invoice.tenantId || user.tenantId;
    const signatorySettings = await this.getSignatorySettings(targetTenantId);
    const companyProfile = await this.getCompanyProfile(targetTenantId);

    return {
      ...invoice,
      defaultBillingEmail,
      signatorySettings,
      companyProfile,
    };
  }

  /**
   * Record a payment (Advance, Milestone, Final Settlement) against an Invoice
   */
  async recordPayment(
    invoiceId: string,
    dto: {
      amount: number;
      paymentType?: string; // advance | milestone | final_settlement | full_payment
      paymentMethod?: string; // NEFT | RTGS | IMPS | Cheque | UPI | Cash
      transactionRef?: string;
      paymentDate?: string;
      notes?: string;
      allocations?: Array<{ invoiceId: string; amount: number }>;
      confirmDuplicate?: boolean;
    },
    user: ScopedUser,
  ) {
    await this.paymentsService.record({ invoiceId, ...dto }, user);
    return this.findOne(invoiceId, user);
  }

  /**
   * One-click Link an unlinked invoice to a customer master record
   */
  async linkCustomer(
    id: string,
    customerId: string | undefined,
    user: ScopedUser,
  ) {
    const tenantId = requireTenantId(user);
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, tenantId },
    });
    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }

    let targetCompany: any = null;
    if (customerId) {
      targetCompany = await this.prisma.company.findFirst({
        where: { id: customerId, tenantId, deletedAt: null },
      });
      if (!targetCompany) {
        throw new NotFoundException(`Customer company ${customerId} not found`);
      }
    } else {
      // Auto-match by invoice.customerName or invoice.customerGstin
      const matches = await this.prisma.company.findMany({
        where: {
          tenantId,
          deletedAt: null,
          OR: [
            ...(invoice.customerGstin ? [{ gstin: invoice.customerGstin }] : []),
            { name: { equals: invoice.customerName, mode: 'insensitive' as const } },
          ],
        },
      });
      if (matches.length === 1) {
        targetCompany = matches[0];
      } else if (matches.length > 1) {
        throw new BadRequestException(`Multiple companies match "${invoice.customerName}". Please choose a specific customer.`);
      } else {
        throw new NotFoundException(`No matching customer found for "${invoice.customerName}".`);
      }
    }

    const updated = await this.prisma.invoice.update({
      where: { id },
      data: {
        customerId: targetCompany.id,
        companyId: targetCompany.id,
        customerName: targetCompany.name,
        customerGstin: targetCompany.gstin || invoice.customerGstin,
      },
    });

    // Update any existing ledger entries for this invoice to point to targetCompany.id
    await this.prisma.ledgerEntry.updateMany({
      where: { tenantId, sourceType: 'invoice', sourceId: id },
      data: { partyId: targetCompany.id },
    }).catch(() => {});

    // Ensure invoice is posted to ledger
    await this.postingService?.postInvoice(updated, user);

    // Audit log customer linking
    await this.auditService.log({
      tenantId,
      actorId: user.id,
      actorName: user.employeeCode || 'User',
      action: 'LINK_CUSTOMER',
      entityName: 'Invoice',
      entityId: id,
      afterState: {
        invoiceNumber: invoice.invoiceNumber,
        targetCompanyId: targetCompany.id,
        targetCompanyName: targetCompany.name,
        targetCompanyGstin: targetCompany.gstin,
      },
    });

    return {
      success: true,
      invoice: updated,
      linkedCustomer: { id: targetCompany.id, name: targetCompany.name },
    };
  }

  /**
   * Bulk link multiple unlinked invoices to a designated customer
   */
  async bulkLinkCustomer(invoiceIds: string[], customerId: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) {
      throw new BadRequestException('At least one invoice ID is required for bulk linking.');
    }
    if (!customerId) {
      throw new BadRequestException('Target customer ID is required.');
    }
    const targetCompany = await this.prisma.company.findFirst({
      where: { id: customerId, tenantId, deletedAt: null },
    });
    if (!targetCompany) {
      throw new NotFoundException(`Customer company ${customerId} not found`);
    }

    const linkedInvoices = [];
    for (const id of invoiceIds) {
      try {
        const res = await this.linkCustomer(id, customerId, user);
        linkedInvoices.push(res.invoice);
      } catch (err: any) {
        this.logger.warn(`Failed to link invoice ${id} in bulk: ${err?.message}`);
      }
    }

    return {
      success: true,
      count: linkedInvoices.length,
      linkedCustomer: { id: targetCompany.id, name: targetCompany.name },
    };
  }

  /**
   * Void an invoice (Admin & Super Admin only)
   */
  private static readonly STOCK_DOCS: Record<string, 1 | -1> = {
    tax_invoice: -1,
    sez_invoice: -1,
    bill_of_supply: -1,
    delivery_challan: -1,
    credit_note: 1,
  };

  private async moveDocumentStock(tx: any, tenantId: string, doc: any, user: ScopedUser, allowNegative: boolean) {
    const sign = InvoicingService.STOCK_DOCS[doc.docType];
    if (!sign || !this.stock) return;
    const want = new Map<string, number>();
    for (const l of doc.lines) if (l.skuId) want.set(l.skuId, (want.get(l.skuId) || 0) + l.quantity);
    const effects: StockEffect[] = [];
    for (const [skuId, qty] of want) {
      effects.push(
        ...(await this.stock.move(tx, {
          tenantId,
          skuId,
          change: sign * qty,
          reason: sign > 0 ? 'Goods returned by customer' : doc.docType === 'delivery_challan' ? 'Sent with delivery challan' : 'Sold on invoice',
          note: doc.invoiceNumber,
          referenceType: 'invoice',
          referenceId: doc.id,
          user,
          allowNegative: allowNegative && isTenantAdminRole(user.role),
        })),
      );
    }
    if (effects.length) await tx.invoice.update({ where: { id: doc.id }, data: { stockApplied: effects as any } });
  }

  private async undoDocumentStock(tx: any, tenantId: string, doc: any, user: ScopedUser, why: 'changed' | 'voided') {
    if (!this.stock) return;
    await this.stock.undo(tx, doc.stockApplied as StockEffect[], {
      tenantId,
      user,
      reason: why === 'voided' ? 'Document voided: stock corrected' : 'Document changed: stock corrected',
      note: doc.invoiceNumber,
      referenceType: 'invoice',
      referenceId: doc.id,
    });
    await tx.invoice.update({ where: { id: doc.id }, data: { stockApplied: Prisma.DbNull } });
  }

  async voidInvoice(id: string, reason: string, user: ScopedUser, reversePayments = false) {
    const allowedNorm = ['platform_super_admin', 'platform_admin', 'administrator', 'sub_administrator', 'finance_specialist', 'accountant'];
    if (!allowedNorm.includes(normalizeRole(user.role))) {
      throw new ForbiddenException('Only Administrators, Finance, and Accountants can void invoices.');
    }

    const tenantId = requireTenantId(user);
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, tenantId },
      include: {
        allocations: {
          include: { paymentRecord: true },
        },
      },
    });
    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }

    if (invoice.isVoided) {
      throw new BadRequestException('Invoice is already voided');
    }

    // Check active allocations against this invoice
    const activeAllocations = (invoice.allocations || []).filter((a) => {
      const amt = Number(a.amount || 0);
      if (amt <= 0) return false;
      const pr = a.paymentRecord;
      if (!pr) return false;
      if (pr.reversalOfId) return false; // already a reversal
      return true;
    });

    const totalActiveAllocated = activeAllocations.reduce((sum, a) => sum + Number(a.amount || 0), 0);

    if (totalActiveAllocated > 0.01 && !reversePayments) {
      throw new BadRequestException(
        `Reverse the payments first. This invoice has active payment allocations totaling ₹${totalActiveAllocated.toLocaleString('en-IN')}. Reverse the payments first, or choose "Reverse payments and void".`
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // If reversePayments requested and there are active allocations, reverse each payment atomically
      if (reversePayments && activeAllocations.length > 0) {
        const paymentIds = Array.from(new Set(activeAllocations.map((a) => a.paymentRecordId || a.paymentRecord?.id).filter(Boolean))) as string[];
        for (const pid of paymentIds) {
          try {
            await this.paymentsService.reverse(pid, `Voiding invoice ${invoice.invoiceNumber}: ${reason || 'Reversal on invoice void'}`, user);
          } catch (revErr: any) {
            this.logger.warn(`Payment auto-reversal note for ${pid}: ${revErr.message}`);
          }
        }
      }

      // Voiding a credit note gives its applied credit back to the invoice it reduced.
      // Applied = total − what is still left on the note − any receipts wrongly allocated to it (older data).
      if (invoice.docType === 'credit_note' && invoice.referenceNo) {
        const cnTotal = Number(invoice.totalAmount || 0);
        const cnLeft = invoice.balanceDue != null && invoice.balanceDue >= 0 ? Number(invoice.balanceDue) : cnTotal;
        const applied = Math.max(0, Number((cnTotal - cnLeft - totalActiveAllocated).toFixed(2)));
        if (applied > 0.01) {
          const ref = await tx.invoice.findFirst({
            where: {
              tenantId,
              OR: [{ id: invoice.referenceNo }, { invoiceNumber: invoice.referenceNo }],
              docType: { in: ['tax_invoice', 'sez_invoice'] },
              isVoided: false,
            },
          });
          if (ref) {
            const refDue = ref.balanceDue != null && ref.balanceDue >= 0 ? Number(ref.balanceDue) : Number(ref.totalAmount);
            const restored = Math.min(Number(ref.totalAmount), Number((refDue + applied).toFixed(2)));
            await tx.invoice.update({
              where: { id: ref.id },
              data: {
                balanceDue: restored,
                paymentStatus: restored >= Number(ref.totalAmount) - 0.01
                  ? (ref.dueDate && new Date(ref.dueDate) < new Date() ? 'overdue' : 'unpaid')
                  : 'partial',
              },
            });
          }
        }
      }

      if (invoice.stockApplied) await this.undoDocumentStock(tx, tenantId, invoice, user, 'voided');

      await tx.invoice.updateMany({
        where: { id, tenantId },
        data: {
          isVoided: true,
          voidedAt: new Date(),
          voidReason: reason || 'Voided by Administrator',
          paymentStatus: 'void',
          balanceDue: 0,
        },
      });

      const updated = await tx.invoice.findFirst({
        where: { id, tenantId },
        include: {
          lines: { include: { sku: true } },
          order: true,
          payments: true,
          allocations: true,
          createdBy: { select: { id: true, name: true, employeeCode: true } },
        },
      });

      // Record in Audit Log within tx
      await this.auditService.log({
        actorId: user.id,
        actorName: user.employeeCode,
        action: 'STATUS_CHANGE',
        entityName: 'Invoice',
        entityId: invoice.id,
        beforeState: { isVoided: false, paymentStatus: invoice.paymentStatus },
        afterState: { isVoided: true, voidReason: reason, paymentStatus: 'void' },
      }, tx);

      // Post void reversal to ledger within tx if applicable
      await this.postingService?.postInvoiceVoid(updated, reason, user, tx);

      return updated;
    });
  }

  /**
   * Helper to get company logo base64.
   * Strictly returns empty string if tenant has no custom logo (never falls back to product logo).
   */
   private getLogoBase64(): string {
     return '';
   }

  /**
   * Generate Binary PDF Buffer for direct download or printing
   */
  async getPdf(
    id: string,
    user: ScopedUser,
    templateType?: string,
    options?: { copyLabel?: string; paperSize?: 'A4' | 'A5'; letterhead?: boolean; monochrome?: boolean },
  ) {
    const invoice = await this.findOne(id, user);
    // A document is always printed in its own format; a requested template only switches
    // between the two forms of a tax invoice (regular / SEZ), never into another document type.
    const ownType = invoice.docType || 'tax_invoice';
    const activeDocType =
      ownType === 'tax_invoice' && templateType === 'sez_invoice' && (invoice as any).isSez ? 'sez_invoice' : ownType;

    const documentTitle = fileTitle(activeDocType === 'tax_invoice' && invoice.isSez ? 'sez_invoice' : activeDocType);

    const buffer = await generateInvoicePdfBuffer(invoice, {
      templateType: activeDocType,
      copyLabel: options?.copyLabel,
      paperSize: options?.paperSize,
      letterhead: options?.letterhead,
      monochrome: options?.monochrome,
      companyProfile: invoice.companyProfile,
      signatorySettings: invoice.signatorySettings,
    });

    const cleanNum = (invoice.invoiceNumber || 'INV').replace(/[\/\\]/g, '_');
    const filename = `${documentTitle}_${cleanNum}.pdf`;

    return { buffer, filename };
  }

  /**
   * Generate Binary PDF Buffer for preview of unsaved / draft invoices
   */
  async generatePreviewPdf(
    invoiceData: any,
    user: ScopedUser,
    options?: { templateType?: string; copyLabel?: string; paperSize?: 'A4' | 'A5' },
  ) {
    const companyProfile = await this.getCompanyProfile(user);
    const activeDocType = options?.templateType || invoiceData.docType || 'tax_invoice';

    const buffer = await generateInvoicePdfBuffer(
      {
        ...invoiceData,
        companyProfile,
      },
      {
        templateType: activeDocType,
        copyLabel: options?.copyLabel,
        paperSize: options?.paperSize,
        companyProfile,
      },
    );

    const cleanNum = (invoiceData.invoiceNumber || 'PREVIEW').replace(/[\/\\]/g, '_');
    const filename = `Preview_${cleanNum}.pdf`;

    return { buffer, filename };
  }

  /**
   * Send Invoice via Email with clean notification text and attached official PDF document
   */
  async emailInvoice(
    id: string,
    user: ScopedUser,
    options?: { recipientEmail?: string; customNote?: string; templateType?: string },
  ) {
    const invoice = await this.findOne(id, user);

    const targetRecipient =
      options?.recipientEmail?.trim() ||
      invoice.company?.billingEmail?.trim() ||
      invoice.order?.contact?.email?.trim() ||
      invoice.company?.contacts?.[0]?.email?.trim() ||
      invoice.customerEmail?.trim();

    if (!targetRecipient) {
      throw new BadRequestException('No recipient email address available for this document');
    }

    const activeDocType = options?.templateType || invoice.docType || 'tax_invoice';
    const isDC = activeDocType === 'delivery_challan';
    const namedType = activeDocType === 'tax_invoice' && invoice.isSez ? 'sez_invoice' : activeDocType;
    const documentTitle = DOCUMENT_TITLES[namedType] || 'Document';

    const effectiveTotal = isDC ? invoice.subtotal : invoice.totalAmount;

    const formatDateDMY = (d: Date | string) => {
      if (!d) return '-';
      const date = new Date(d);
      const day = String(date.getDate()).padStart(2, '0');
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const year = date.getFullYear();
      return `${day}/${month}/${year}`;
    };

    // Generate authentic Vector PDF buffer
    const pdfBuffer = await generateInvoicePdfBuffer(invoice, {
      templateType: activeDocType,
      companyProfile: invoice.companyProfile,
      signatorySettings: invoice.signatorySettings,
    });

    const cleanDocTitle = fileTitle(namedType);
    const pdfFileName = `${cleanDocTitle}_${invoice.invoiceNumber.replace(/[\/\\]/g, '_')}.pdf`;

    // Dynamic Company Branding
    const rawBranding: any = invoice.companyProfile || (await this.notificationsService.getBranding(invoice.tenantId));
    const companyDisplayName = rawBranding?.companyName || rawBranding?.companyDisplayName || process.env.PRODUCT_NAME || 'CRM';
    const companyPhone = rawBranding?.phone || rawBranding?.companyPhone || '';

    // Clean, elegant, professional email body (NO raw code, NO huge duplicate copies)
    const emailHtml = `
      <div style="font-family: Arial, Helvetica, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff; color: #1e293b;">
        <h2 style="color: #1e40af; margin-top: 0; margin-bottom: 6px;">${companyDisplayName}</h2>
        <p style="font-size: 14px; margin-bottom: 12px;">Dear <strong>${invoice.customerName}</strong>,</p>
        <p style="font-size: 13px; color: #334155; line-height: 1.5; margin-bottom: 16px;">
          Please find attached your official <strong>${documentTitle} (${invoice.invoiceNumber})</strong> from ${companyDisplayName}.
        </p>

        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px 16px; margin-bottom: 16px; font-size: 12.5px;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 4px 0; color: #64748b; width: 40%;"><strong>Document Type:</strong></td>
              <td style="padding: 4px 0; font-weight: bold; color: #0f172a;">${documentTitle}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748b;"><strong>Document No:</strong></td>
              <td style="padding: 4px 0; font-family: monospace; font-weight: bold; color: #0f172a;">${invoice.invoiceNumber}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748b;"><strong>Dated:</strong></td>
              <td style="padding: 4px 0; color: #0f172a;">${formatDateDMY(invoice.invoiceDate)}</td>
            </tr>
            ${invoice.buyerOrderNo ? `
            <tr>
              <td style="padding: 4px 0; color: #64748b;"><strong>${isDC ? 'PO Order No' : 'Buyer Order No'}:</strong></td>
              <td style="padding: 4px 0; font-family: monospace; color: #0f172a;">${invoice.buyerOrderNo}</td>
            </tr>
            ` : ''}
            ${!isDC ? `
            <tr>
              <td style="padding: 4px 0; color: #64748b;"><strong>Total Amount:</strong></td>
              <td style="padding: 4px 0; font-weight: bold; color: #059669; font-size: 14px;">₹${effectiveTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding: 4px 0; color: #64748b;"><strong>Payment Terms:</strong></td>
              <td style="padding: 4px 0; color: #0f172a;">${invoice.paymentTerms || (isDC ? 'Immediately' : 'Advance')}</td>
            </tr>
          </table>
        </div>

        ${options?.customNote ? `<div style="padding: 12px; background-color: #f0fdf4; border-left: 4px solid #22c55e; border-radius: 4px; margin-bottom: 16px; font-size: 13px; color: #166534;"><em>${options.customNote}</em></div>` : ''}

        <p style="font-size: 13px; color: #475569; margin-bottom: 20px;">
          The official document has been attached to this email as a PDF file: <strong>${pdfFileName}</strong>.
        </p>

        <p style="font-size: 13px; font-weight: 600; color: #0f172a; margin-bottom: 4px;">
          Warm regards,<br />
          <strong>${companyDisplayName}</strong>
        </p>
        <p style="font-size: 11px; color: #94a3b8; margin-top: 2px;">
          ${companyPhone ? `Phone: ${companyPhone} • ` : ''}Official Commercial Billing
        </p>
      </div>
    `;

    // Send email with attached binary PDF
    await this.notificationsService.sendEmail({
      tenantId: invoice.tenantId || requireTenantId(user),
      to: targetRecipient,
      subject: `${documentTitle} ${invoice.invoiceNumber} from ${companyDisplayName}`,
      html: emailHtml,
      attachments: [
        {
          filename: pdfFileName,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
      relatedEntityType: 'invoice',
      relatedEntityId: invoice.id,
    });

    return {
      success: true,
      message: `${documentTitle} ${invoice.invoiceNumber} successfully emailed as PDF to ${targetRecipient}`,
      recipient: targetRecipient,
      filename: pdfFileName,
    };
  }

  /**
   * List installed Windows/system printers for direct 1-click printing
   */
  async getInstalledPrinters() {
    try {
      const printers = await ptp.getPrinters();
      const defaultPrinter = await ptp.getDefaultPrinter().catch(() => null);
      return {
        printers: printers || [],
        defaultPrinter: defaultPrinter || null,
      };
    } catch {
      // A server in a data centre has no printer, and cannot see the one in the office
      return { printers: [], defaultPrinter: null };
    }
  }

  /**
   * Direct Print straight to physical Windows printer
   * Completely bypasses browser preview dialogs and sends job directly to Windows Print Spooler.
   */
  async directPrintInvoice(
    invoiceId: string,
    user: ScopedUser,
    dto: {
      printerName?: string;
      copies?: number;
      copyType?: string;
      templateType?: string;
      paperSize?: string;
    },
  ) {
    const invoice = await this.findOne(invoiceId, user);
    const activeDocType = dto.templateType || invoice.docType || 'tax_invoice';
    const copiesCount = Math.max(1, Math.min(20, dto.copies || 1));

    // Resolve target printer: user selected -> default printer -> 'Brother DCP-T520W Printer'
    let targetPrinter = dto.printerName?.trim();
    if (targetPrinter && !/^[\w\s\-.()\\\/]{1,128}$/.test(targetPrinter)) {
      throw new BadRequestException('Invalid printer name characters.');
    }
    if (!targetPrinter) {
      try {
        const def = await ptp.getDefaultPrinter();
        targetPrinter = def?.name;
      } catch (e) {}
    }
    if (!targetPrinter) {
      throw new BadRequestException('No printer is connected to the server. Use Print in the CRM instead.');
    }

    const copyType = dto.copyType || 'original';
    const copiesToPrint: Array<{ label: string }> = [];

    if (copyType === 'all_three') {
      copiesToPrint.push({ label: 'Original for Recipient' });
      copiesToPrint.push({ label: 'Duplicate for Transporter' });
      copiesToPrint.push({ label: 'Triplicate for Supplier' });
    } else if (copyType === 'duplicate') {
      copiesToPrint.push({ label: 'Duplicate for Transporter' });
    } else if (copyType === 'triplicate') {
      copiesToPrint.push({ label: 'Triplicate for Supplier' });
    } else if (copyType === 'extra') {
      copiesToPrint.push({ label: 'Extra / Office Copy' });
    } else {
      copiesToPrint.push({ label: 'Original for Recipient' });
    }

    const tempFiles: string[] = [];
    try {
      for (const item of copiesToPrint) {
        const buffer = await generateInvoicePdfBuffer(invoice, {
          templateType: activeDocType,
          copyLabel: item.label,
          companyProfile: invoice.companyProfile,
          signatorySettings: invoice.signatorySettings,
        });

        const tempFileName = `print_${crypto.randomUUID()}.pdf`;
        const tempPath = path.join(os.tmpdir(), tempFileName);
        fs.writeFileSync(tempPath, buffer);
        tempFiles.push(tempPath);

        const printOptions: any = {
          printer: targetPrinter,
          copies: copiesCount,
          scale: 'fit',
          paperSize: dto.paperSize === 'A5' ? 'A5' : 'A4',
          orientation: 'portrait',
        };

        await ptp.print(tempPath, printOptions);
      }

      await this.auditService.log({
        tenantId: requireTenantId(user),
        actorId: user.id,
        actorName: user.employeeCode || 'User',
        action: 'INVOICE_DIRECT_PRINTED',
        entityName: 'Invoice',
        entityId: invoice.id,
        afterState: {
          invoiceNumber: invoice.invoiceNumber,
          printer: targetPrinter,
          copies: copiesCount,
          copyType,
        },
      });

      return {
        success: true,
        message: `Print job sent directly to ${targetPrinter}!`,
        printer: targetPrinter,
        copies: copiesCount * copiesToPrint.length,
      };
    } catch (err: any) {
      throw new BadRequestException(`Direct print to ${targetPrinter} failed: ${err.message || err}`);
    } finally {
      // Clean up temporary files with safe delay to let spooler release file handle
      setTimeout(() => {
        tempFiles.forEach((file) => {
          try {
            if (fs.existsSync(file)) fs.unlinkSync(file);
          } catch (e) {}
        });
      }, 8000);
    }
  }

  async getInvoiceSeriesAudit(user: ScopedUser) {
    const tenantId = requireTenantId(user);

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { invoicePrefix: true },
    });
    const officialPrefix = tenant?.invoicePrefix?.trim().toUpperCase() || 'INV';

    const invoices = await this.prisma.invoice.findMany({
      where: { tenantId },
      select: {
        id: true,
        invoiceNumber: true,
        docType: true,
        invoiceDate: true,
        totalAmount: true,
        isVoided: true,
        voidedAt: true,
        voidReason: true,
        createdAt: true,
      },
      orderBy: { invoiceDate: 'asc' },
    });

    const seriesCounters = await this.prisma.documentSeries.findMany({
      where: { tenantId },
    });

    const standardSlashRegex = /^([A-Z0-9_\-]+)\/(\d+)\/(\d{2}-\d{2})$/i;
    const hyphenRegex = /^([A-Z0-9_\-]+)-(\d+)$/i;

    const parsedInvoices = invoices.map((inv) => {
      const num = inv.invoiceNumber.trim();
      let prefix = '';
      let sequenceNum: number | null = null;
      let fy = '';
      let isManualFormat = false;

      const slashMatch = num.match(standardSlashRegex);
      if (slashMatch) {
        prefix = slashMatch[1].toUpperCase();
        sequenceNum = parseInt(slashMatch[2], 10);
        fy = slashMatch[3];
        if (prefix !== officialPrefix && prefix !== 'INV' && prefix !== 'SEZ') {
          isManualFormat = true;
        }
      } else {
        const hypMatch = num.match(hyphenRegex);
        if (hypMatch) {
          prefix = hypMatch[1].toUpperCase();
          sequenceNum = parseInt(hypMatch[2], 10);
          isManualFormat = true;
        } else {
          isManualFormat = true;
          prefix = 'MANUAL';
        }
      }

      return {
        ...inv,
        parsedPrefix: prefix,
        sequenceNum,
        fy,
        isManualFormat,
      };
    });

    const groupsMap = new Map<string, typeof parsedInvoices>();
    for (const inv of parsedInvoices) {
      const groupKey = inv.fy ? `${inv.parsedPrefix}/${inv.fy}` : inv.parsedPrefix;
      if (!groupsMap.has(groupKey)) groupsMap.set(groupKey, []);
      groupsMap.get(groupKey)!.push(inv);
    }

    const seriesGroups: Array<{
      seriesKey: string;
      prefix: string;
      financialYear: string;
      totalDocuments: number;
      activeCount: number;
      voidedCount: number;
      minNumber: number | null;
      maxNumber: number | null;
      gaps: Array<{ sequenceNumber: number; reason: string }>;
      isManualSeries: boolean;
      documents: Array<{ id: string; invoiceNumber: string; isVoided: boolean; isManualFormat: boolean; date: string }>;
    }> = [];

    for (const [seriesKey, items] of groupsMap.entries()) {
      const numbersWithSeq = items.filter((i) => i.sequenceNum !== null);
      const isManualSeries = items.some((i) => i.isManualFormat);
      const voidedCount = items.filter((i) => i.isVoided).length;
      const activeCount = items.length - voidedCount;

      let minNumber: number | null = null;
      let maxNumber: number | null = null;
      const gaps: Array<{ sequenceNumber: number; reason: string }> = [];

      if (numbersWithSeq.length > 0) {
        const seqs = numbersWithSeq.map((i) => i.sequenceNum!);
        minNumber = Math.min(...seqs);
        maxNumber = Math.max(...seqs);
        const presentSet = new Map<number, typeof items[0]>();
        numbersWithSeq.forEach((i) => presentSet.set(i.sequenceNum!, i));

        for (let n = minNumber; n <= maxNumber; n++) {
          if (!presentSet.has(n)) {
            gaps.push({ sequenceNumber: n, reason: 'DELETED_OR_MISSING' });
          } else {
            const entry = presentSet.get(n)!;
            if (entry.isVoided) {
              gaps.push({ sequenceNumber: n, reason: `VOIDED (${entry.voidReason || 'No reason provided'})` });
            }
          }
        }
      }

      seriesGroups.push({
        seriesKey,
        prefix: items[0]?.parsedPrefix || '',
        financialYear: items[0]?.fy || '',
        totalDocuments: items.length,
        activeCount,
        voidedCount,
        minNumber,
        maxNumber,
        gaps,
        isManualSeries,
        documents: items.map((i) => ({
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          isVoided: i.isVoided,
          isManualFormat: i.isManualFormat,
          date: i.invoiceDate.toISOString().slice(0, 10),
        })),
      });
    }

    const manualInvoices = parsedInvoices.filter((i) => i.isManualFormat);

    return {
      officialPrefix,
      totalInvoices: invoices.length,
      manualCount: manualInvoices.length,
      seriesGroups,
      manualInvoices: manualInvoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        date: i.invoiceDate.toISOString().slice(0, 10),
        totalAmount: i.totalAmount,
        isVoided: i.isVoided,
        reason: i.parsedPrefix === 'MANUAL' ? 'Unstructured manual number' : `Manual format override (${i.parsedPrefix})`,
      })),
      counters: seriesCounters,
    };
  }
}


