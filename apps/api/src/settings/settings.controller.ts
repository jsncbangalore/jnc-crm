/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  Res,
  Query,
  Req,
  Headers,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { validateUploadedFile } from '../common/file-validator';
import * as jwt from 'jsonwebtoken';
import * as path from 'path';

import { SettingsService } from './settings.service';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { Public, PageAccess } from '../auth/page-access.decorator';
import {
  UpdateBrandingDto,
  UpdateCompanyProfileDto,
  CreateMailAccountDto,
  UpdateMailAccountDto,
  DetectMailProviderDto,
  TestMailAccountDto,
  UpdateWebFormSettingsDto,
  BusinessSettingsDto,
  InventoryModeDto,
} from './dto/settings.dto';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  /**
   * GET /settings/branding
   * Tenant-aware endpoint to fetch company branding on app boot / pages.
   */
  @Get('branding')
  @Public()
  async getBranding(
    @Query('tenantId') queryTenantId?: string,
    @Headers('x-tenant-id') headerTenantId?: string,
    @Req() req?: any,
  ) {
    let tenantId = queryTenantId || headerTenantId;
    if (!tenantId && req?.headers?.authorization) {
      try {
        const token = req.headers.authorization.replace(/^Bearer\s+/i, '');
        const decoded: any = jwt.decode(token);
        if (decoded?.tenantId) {
          tenantId = decoded.tenantId;
        }
      } catch {}
    }
    return this.settingsService.getBranding(tenantId);
  }

  /**
   * GET /settings/branding/logo
   * Document Logo route with Cross-Origin-Resource-Policy: cross-origin.
   * STRICT NOTE: Returns ONLY the Document logo (used for invoices, quotations, challans, PDFs).
   * Must NOT be used for pre-login pages or portal header.
   */
  @Get('branding/logo')
  @Public()
  async getBrandingLogoDefault(@Res() res: Response) {
    return this.settingsService.servePublicBrandingImage('logo', undefined, res);
  }

  @Get('branding/logo/:tenantKey')
  @Public()
  async getBrandingLogo(@Param('tenantKey') tenantKey: string, @Res() res: Response) {
    return this.settingsService.servePublicBrandingImage('logo', tenantKey, res);
  }

  /**
   * POST /settings/branding/logo
   * Upload Document logo (invoices, quotations, challans, PDFs).
   */
  @Post('branding/logo')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    }),
  )
  async uploadBrandingLogo(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: ScopedUser,
  ) {
    if (!file) throw new BadRequestException('Logo image file is required');
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext === '.svg' || file.mimetype === 'image/svg+xml') {
      throw new BadRequestException('The logo must be a PNG, JPEG or WebP image.');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new BadRequestException('The logo is too large. Maximum 2 MB.');
    }
    return this.settingsService.uploadLogo(file, user);
  }


  /** What the company does, and which menu pages it does not need */
  @Put('business')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  async saveBusiness(@Body() body: BusinessSettingsDto, @CurrentUser() user: ScopedUser) {
    return this.settingsService.saveBusiness(body, user);
  }

  /** How much the Inventory page shows: everything, or only names and numbers */
  @Get('inventory-mode')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  getInventoryMode(@CurrentUser() user: ScopedUser) {
    return this.settingsService.inventoryMode(user);
  }

  @Put('inventory-mode')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  saveInventoryMode(@Body() body: InventoryModeDto, @CurrentUser() user: ScopedUser) {
    return this.settingsService.inventoryMode(user, body.mode);
  }

  @Post('branding/favicon')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 }, // 2MB limit
    }),
  )
  async uploadBrandingFavicon(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: ScopedUser,
  ) {
    if (!file) throw new BadRequestException('Favicon file is required');
    validateUploadedFile(file, 'document_or_image', 2 * 1024 * 1024);

    return this.settingsService.uploadFavicon(file, user);
  }


  /**
   * GET /settings/branding/stamp
   * Public tenant branding stamp with Cross-Origin-Resource-Policy: cross-origin
   */
  @Get('branding/stamp')
  @Public()
  async getBrandingStampDefault(@Res() res: Response) {
    return this.settingsService.servePublicBrandingImage('stamp', undefined, res);
  }

  @Get('branding/stamp/:tenantKey')
  @Public()
  async getBrandingStamp(@Param('tenantKey') tenantKey: string, @Res() res: Response) {
    return this.settingsService.servePublicBrandingImage('stamp', tenantKey, res);
  }

  /**
   * POST /settings/branding/stamp
   * Upload Official Company Stamp (used in signatory section of invoices & tax documents).
   */
  @Post('branding/stamp')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async uploadBrandingStamp(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: ScopedUser,
  ) {
    if (!file) throw new BadRequestException('Stamp image file is required');
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext === '.svg' || file.mimetype === 'image/svg+xml') {
      throw new BadRequestException('The stamp must be a PNG, JPEG or WebP image.');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new BadRequestException('The stamp is too large. Maximum 2 MB.');
    }
    return this.settingsService.uploadStamp(file, user);
  }

  /**
   * DELETE /settings/branding/stamp
   * Remove Official Company Stamp.
   */
  @Delete('branding/stamp')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  async deleteBrandingStamp(@CurrentUser() user: ScopedUser) {
    return this.settingsService.deleteStamp(user);
  }

  /**
   * POST /settings/branding
   * Admin / Super Admin only endpoint to update company branding.
   */
  @Post('branding')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  @HttpCode(HttpStatus.OK)
  async updateBranding(
    @Body() body: UpdateBrandingDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.settingsService.updateBranding(user, body);
  }

  /**
   * GET /settings/company-profile/completeness
   * Evaluate profile completeness for web banners and document guards
   */
  @Get('company-profile/completeness')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async getCompanyProfileCompleteness(
    @CurrentUser() user: ScopedUser,
    @Query('isSez') isSezQuery?: string,
  ) {
    const isSez = isSezQuery === 'true';
    return this.settingsService.getCompleteness(user, { isSez });
  }

  /**
   * GET /settings/company-profile
   * Fetch company invoicing, address, tax & bank details
   */
  @Get('company-profile')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding', 'invoices', 'quotations')
  async getCompanyProfile(@CurrentUser() user: ScopedUser) {
    return this.settingsService.getCompanyProfile(user);
  }

  /**
   * POST /settings/company-profile
   * Save complete company invoicing, address, tax, bank & signatory details
   */
  @Post('company-profile')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('branding')
  @HttpCode(HttpStatus.OK)
  async updateCompanyProfile(
    @Body() body: UpdateCompanyProfileDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.settingsService.updateCompanyProfile(user, body);
  }

  // --- SUPER ADMIN DYNAMIC MAIL ACCOUNTS ENDPOINTS ---

  @Get('mail-accounts')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('mail_settings')
  async getMailAccounts(@CurrentUser() user: ScopedUser) {
    return this.settingsService.getMailAccounts(user);
  }

  @Post('mail-accounts')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('mail_settings')
  async createMailAccount(
    @Body() body: CreateMailAccountDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.settingsService.createMailAccount(user, body);
  }

  @Put('mail-accounts/:id')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('mail_settings')
  async updateMailAccount(
    @Param('id') id: string,
    @Body() body: UpdateMailAccountDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.settingsService.updateMailAccount(user, id, body);
  }

  @Delete('mail-accounts/:id')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('mail_settings')
  async deleteMailAccount(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.settingsService.deleteMailAccount(user, id);
  }

  @Post('mail-accounts/detect')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('mail_settings')
  @HttpCode(HttpStatus.OK)
  async detectMailProvider(@Body() body: DetectMailProviderDto) {
    return this.settingsService.detectMailProvider(body.email);
  }

  @Post('mail-accounts/test')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('mail_settings')
  @HttpCode(HttpStatus.OK)
  async testMailAccount(
    @CurrentUser() user: ScopedUser,
    @Body() body: TestMailAccountDto,
  ) {
    return this.settingsService.testMailAccount(user, body);
  }

  @Get('mail-accounts/:id/domain-health')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('mail_settings')
  async getDomainHealth(
    @Param('id') id: string,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.settingsService.getDomainHealth(user, id);
  }

  /**
   * GET /settings/web-form
   * Retrieve tenant-specific web form settings
   */
  @Get('web-form')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('lead_setup', 'leads')
  async getWebFormSettings(@CurrentUser() user: ScopedUser) {
    const tenantId = requireTenantId(user);
    return this.settingsService.getWebFormSettings(tenantId);
  }

  /**
   * PUT /settings/web-form
   * Update tenant-specific web form settings
   */
  @Put('web-form')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @PageAccess('lead_setup')
  async updateWebFormSettings(
    @CurrentUser() user: ScopedUser,
    @Body() body: UpdateWebFormSettingsDto,
  ) {
    return this.settingsService.updateWebFormSettings(user, body);
  }

  /**
   * GET /settings/form-presets?module=quotation|invoice|order|lead|purchase_bill
   * Retrieve saved one-click autofill form presets for the tenant.
   */
  @Get('form-presets')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async getFormPresets(
    @CurrentUser() user: ScopedUser,
    @Query('module') moduleName?: string,
  ) {
    return this.settingsService.getFormPresets(user, moduleName);
  }

  /**
   * POST /settings/form-presets
   * Save reusable autofill preset for a form module.
   */
  @Post('form-presets')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @HttpCode(HttpStatus.OK)
  async saveFormPreset(
    @CurrentUser() user: ScopedUser,
    @Body() body: { module: string; name: string; payload: Record<string, any> },
  ) {
    return this.settingsService.saveFormPreset(user, body);
  }

  /**
   * DELETE /settings/form-presets/:id
   */
  @Delete('form-presets/:id')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async deleteFormPreset(
    @CurrentUser() user: ScopedUser,
    @Param('id') id: string,
  ) {
    return this.settingsService.deleteFormPreset(user, id);
  }
}
