import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../auth/page-access.decorator';
import { InvoicingService } from './invoicing.service';
import { readDocumentLink } from './document-link';

/** The PDF of a purchase order, for the supplier who got the link (WhatsApp). No sign-in; the link is signed. */
@Controller('public/documents')
@Public()
export class PublicDocumentsController {
  constructor(private readonly invoicing: InvoicingService) {}

  @Get(':token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async pdf(@Param('token') token: string, @Res() res: Response) {
    const link = readDocumentLink(token);
    if (!link) throw new NotFoundException('This link is not valid, or its 30 days are over. Ask for a new one.');
    // read as the company itself: the signed link already says which company and which document
    const asCompany: any = { id: 'public-document-link', tenantId: link.tenantId, role: 'administrator', employeeCode: 'LINK' };
    const doc = await this.invoicing.findOne(link.invoiceId, asCompany).catch(() => null);
    if (!doc || doc.docType !== 'purchase_order' || (doc as any).isVoided) throw new NotFoundException('This purchase order is not available any more.');
    const { buffer, filename } = await this.invoicing.getPdf(link.invoiceId, asCompany);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' });
    res.send(buffer);
  }
}
