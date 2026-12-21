/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards, Res, UseInterceptors, UploadedFile, BadRequestException, NotFoundException } from '@nestjs/common';
import { makeDocumentLink } from './document-link';
import { PageAccess } from '../auth/page-access.decorator';
import { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { InvoicingService } from './invoicing.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { validateUploadedFile } from '../common/file-validator';
import { requireTenantId } from '../common/tenant.util';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  CreateDirectInvoiceDto,
  UpdateInvoiceDto,
  CompanyProfileDto,
  SignatorySettingsDto,
  GenerateFromOrderDto,
  VoidInvoiceDto,
  RecordInvoicePaymentDto,
  EmailInvoiceDto,
  DirectPrintDto,
} from './dto/invoicing.dto';


@Controller('invoices')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('invoices')
export class InvoicingController {
  constructor(private invoicingService: InvoicingService) {}

  @Get()
  async getInvoices(
    @CurrentUser() user: ScopedUser,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('docType') docType?: string,
  ) {
    return this.invoicingService.findAll(user, { page, limit, search, status, docType });
  }

  @Get('series-audit')
  @PageAccess('invoices', 'system_errors', 'audit_logs')
  async getSeriesAudit(@CurrentUser() user: ScopedUser) {
    return this.invoicingService.getInvoiceSeriesAudit(user);
  }

  @Get('generate-number')
  async getNextNumber(
    @CurrentUser() user: ScopedUser,
    @Query('docType') docType?: string,
    @Query('prefix') prefix?: string,
  ) {
    // BUG-12: preview only — does not consume a number (consuming here caused gaps in the invoice series)
    const number = await this.invoicingService.previewNextDocumentNumber(docType || 'tax_invoice', prefix, user);
    return { number, isPreview: true };
  }

  @Post('create-direct')
  async createDirect(
    @Body() body: CreateDirectInvoiceDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.createDirectDocument(user, body as any);
  }

  @Get('company-profile/completeness')
  @PageAccess('invoices', 'ledger', 'orders', 'quotations', 'branding')
  async getCompanyProfileCompleteness(
    @CurrentUser() user: ScopedUser,
    @Query('isSez') isSezQuery?: string,
    @Query('docType') docType?: string,
  ) {
    const tenantId = requireTenantId(user);
    const isSez = isSezQuery === 'true' || docType === 'sez_invoice';
    return this.invoicingService.getCompleteness(tenantId, { isSez });
  }

  @Get('company-profile')
  @PageAccess('invoices', 'ledger', 'orders', 'quotations', 'branding')
  async getCompanyProfile(@CurrentUser() user: ScopedUser) {
    return this.invoicingService.getCompanyProfile(user);
  }

  @Post('company-profile')
  @PageAccess('branding')
  async updateCompanyProfile(
    @Body() body: CompanyProfileDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.updateCompanyProfile(user, body);
  }

  @Get('settings/company-profile')
  @PageAccess('invoices', 'ledger', 'orders', 'quotations', 'branding')
  async getSettingsCompanyProfile(@CurrentUser() user: ScopedUser) {
    return this.invoicingService.getCompanyProfile(user);
  }

  @Post('settings/company-profile')
  @PageAccess('branding')
  async updateSettingsCompanyProfile(
    @Body() body: CompanyProfileDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.updateCompanyProfile(user, body);
  }

  @Get('settings/signatory')
  @PageAccess('invoices', 'ledger', 'orders', 'quotations', 'branding')
  async getSignatorySettings(@CurrentUser() user: ScopedUser) {
    return this.invoicingService.getSignatorySettings(user);
  }

  @Post('settings/signatory')
  @PageAccess('branding')
  async updateSignatorySettings(
    @Body() body: SignatorySettingsDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.updateSignatorySettings(user, body);
  }

  @Get('printers')
  async getInstalledPrinters() {
    return this.invoicingService.getInstalledPrinters();
  }

  @Get(':id')
  async getInvoice(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.invoicingService.findOne(id, user);
  }

  /** What this document can become, and what is left of it */
  @Get(':id/convert')
  convertView(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.invoicingService.convertView(id, user);
  }

  @Get(':id/pdf')
  async downloadPdf(
    @Param('id') id: string,
    @Query('templateType') templateType: string,
    @Query('copyLabel') copyLabel: string,
    @Query('paperSize') paperSize: string,
    @Query('disposition') disposition: string,
    @Query('letterhead') letterhead: string,
    @Query('mono') mono: string,
    @CurrentUser() user: ScopedUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.invoicingService.getPdf(id, user, templateType, {
      copyLabel,
      paperSize: paperSize as 'A4' | 'A5',
      letterhead: letterhead !== '0',
      monochrome: mono === '1',
    });
    const isInline = disposition === 'inline';
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${isInline ? 'inline' : 'attachment'}; filename="${filename}"`,
      'Content-Length': buffer.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.end(buffer);
  }

  @Post('preview-pdf')
  async previewPdf(
    @Body() invoiceData: any,
    @Query('templateType') templateType: string,
    @Query('copyLabel') copyLabel: string,
    @Query('paperSize') paperSize: string,
    @CurrentUser() user: ScopedUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.invoicingService.generatePreviewPdf(invoiceData, user, {
      templateType,
      copyLabel,
      paperSize: paperSize as 'A4' | 'A5',
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': buffer.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.end(buffer);
  }

  @Post(':id/print-direct')
  async printDirect(
    @Param('id') id: string,
    @Body() body: DirectPrintDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.directPrintInvoice(id, user, body);
  }

  @Post('order/:orderId/generate')
  async generateFromOrder(
    @Param('orderId') orderId: string,
    @Body() body: GenerateFromOrderDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.generateInvoiceForOrder(orderId, user, body);
  }

  @Patch(':id')
  async updateInvoice(
    @Param('id') id: string,
    @Body() body: UpdateInvoiceDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.updateDocument(id, user, body);
  }

  @Patch(':id/void')
  @Roles('platform_super_admin', 'tenant_admin', 'admin', 'sub_admin', 'finance', 'accountant')
  async voidInvoice(
    @Param('id') id: string,
    @Body() body: VoidInvoiceDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.voidInvoice(id, body?.reason || '', user, Boolean(body?.reversePayments));
  }

  @Post(':id/payments')
  async recordPayment(
    @Param('id') id: string,
    @Body() body: RecordInvoicePaymentDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.recordPayment(id, body, user);
  }

  @Post('bulk-link-customer')
  async bulkLinkCustomer(
    @Body('invoiceIds') invoiceIds: string[],
    @Body('customerId') customerId: string,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.bulkLinkCustomer(invoiceIds, customerId, user);
  }

  @Patch(':id/link-customer')
  async linkCustomer(
    @Param('id') id: string,
    @Body('customerId') customerId: string,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.linkCustomer(id, customerId, user);
  }

  /** A link to a purchase order's PDF that the supplier can open for 30 days (sent on WhatsApp) */
  @Post(':id/share-link')
  async shareLink(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    const doc = await this.invoicingService.findOne(id, user);
    if (doc.docType !== 'purchase_order') throw new BadRequestException('Only a purchase order can be sent as a link.');
    const { token, expiresAt } = makeDocumentLink(doc.id, doc.tenantId);
    return { path: `/api/v1/public/documents/${token}`, expiresAt, number: doc.invoiceNumber, phone: doc.customerPhone || '' };
  }

  @Post(':id/email')
  async emailInvoice(
    @Param('id') id: string,
    @Body() body: EmailInvoiceDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.invoicingService.emailInvoice(id, user, body);
  }

  @Post('documents')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
    }),
  )
  async uploadInvoiceDocument(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: ScopedUser,
  ) {
    if (!file) throw new BadRequestException('File is required');
    validateUploadedFile(file, 'document_or_image', 10 * 1024 * 1024);

    const tenantId = requireTenantId(user);
    const tenantDir = path.resolve(process.cwd(), '../../invoices-documents', tenantId);
    if (!fs.existsSync(tenantDir)) fs.mkdirSync(tenantDir, { recursive: true });

    const ext = path.extname(file.originalname).toLowerCase();
    const docId = crypto.randomUUID();
    const randomName = `${docId}${ext}`;
    const destinationPath = path.resolve(tenantDir, randomName);
    fs.writeFileSync(destinationPath, file.buffer);

    return {
      success: true,
      id: docId,
      filename: randomName,
      originalName: file.originalname,
      downloadUrl: `/api/v1/invoices/documents/${docId}/download`,
    };
  }

  @Get('documents/:id/download')
  async downloadInvoiceDocument(
    @Param('id') id: string,
    @CurrentUser() user: ScopedUser,
    @Res() res: Response,
  ) {
    const tenantId = requireTenantId(user);
    const sanitizedId = path.basename(id);
    const possibleDirs = [
      path.resolve(process.cwd(), '../../invoices-documents', tenantId),
      path.resolve(process.cwd(), '../invoices-documents', tenantId),
      path.resolve(process.cwd(), 'invoices-documents', tenantId),
    ];

    let foundPath = '';
    for (const dir of possibleDirs) {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        const match = files.find((f) => f.startsWith(sanitizedId));
        if (match) {
          foundPath = path.resolve(dir, match);
          break;
        }
      }
    }

    if (!foundPath || !fs.existsSync(foundPath)) {
      throw new NotFoundException('Document not found');
    }

    const cleanFilename = path.basename(foundPath);
    res.setHeader('Content-Disposition', `attachment; filename="${cleanFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(foundPath);
  }
}

