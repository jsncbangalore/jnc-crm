/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { PageAccess } from '../auth/page-access.decorator';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { QuotationsService, CreateQuotationDto, UpdateQuotationStatusDto } from './quotations.service';

@Controller('quotations')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('quotations')
export class QuotationsController {
  constructor(private quotationsService: QuotationsService) {}

  @Post()
  create(@Body() dto: CreateQuotationDto, @CurrentUser() user: ScopedUser) {
    return this.quotationsService.create(dto, user);
  }

  @Get()
  findAll(
    @CurrentUser() user: ScopedUser,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('leadId') leadId?: string,
  ) {
    return this.quotationsService.findAll(user, { status, search, page, limit, leadId: typeof leadId === 'string' ? leadId : undefined });
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.quotationsService.findOne(id, user);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() body: UpdateQuotationStatusDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.quotationsService.updateStatus(id, body.status, user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.quotationsService.removeQuotation(id, user);
  }

  @Post(':id/convert-to-order')
  convertToOrder(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.quotationsService.convertToOrder(id, user);
  }
}
