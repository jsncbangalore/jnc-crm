/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Injectable, ForbiddenException, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { encryptAtRest, decryptAtRest } from '../common/encryption.util';
import { getCompanyProfileCompleteness, getUnifiedCompanyProfile } from '../common/company-profile.util';
import { canAccessPage, isAdminOrSubAdminRole } from '../common/roles-permissions';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { BRAND_CONFIG, PRODUCT_NAME } from '../common/brand';
import * as fs from 'fs';
import * as path from 'path';
import * as dns from 'dns';
import * as nodemailer from 'nodemailer';
import { isPrivateOrBlockedIp, isInternalHostname } from '../common/ssrf.util';
import { isCertificateError } from '../notifications/notifications.service';
import {
  WebFormSettingsData,
  validateAndSanitizeWebFormInput,
  getFallbackWebFormSettings,
  saveFallbackWebFormSettings,
  createDefaultWebFormSettings,
} from './web-form-settings.util';
import { BusinessSettingsDto, UpdateWebFormSettingsDto, TestMailAccountDto } from './dto/settings.dto';
import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';
import { validateLogoField, hasValidImageMagicSignature, normalizeHttpsUrl } from '../common/shared-validation';

/** GST state codes by state name (lower case). Kept in step with apps/web/src/utils/taxValidation.ts */
const GST_STATE_CODE_BY_NAME: Record<string, string> = {
  'jammu and kashmir': '01', 'himachal pradesh': '02', 'punjab': '03', 'chandigarh': '04',
  'uttarakhand': '05', 'haryana': '06', 'delhi': '07', 'rajasthan': '08', 'uttar pradesh': '09',
  'bihar': '10', 'sikkim': '11', 'arunachal pradesh': '12', 'nagaland': '13', 'manipur': '14',
  'mizoram': '15', 'tripura': '16', 'meghalaya': '17', 'assam': '18', 'west bengal': '19',
  'jharkhand': '20', 'odisha': '21', 'chhattisgarh': '22', 'madhya pradesh': '23', 'gujarat': '24',
  'dadra and nagar haveli and daman and diu': '26', 'daman and diu': '26', 'dadra and nagar haveli': '26',
  'maharashtra': '27', 'karnataka': '29', 'goa': '30', 'lakshadweep': '31', 'kerala': '32',
  'tamil nadu': '33', 'puducherry': '34', 'andaman and nicobar islands': '35', 'telangana': '36',
  'andhra pradesh': '37', 'ladakh': '38',
};

/** Error text when the GSTIN's state code does not belong to the State, else null. */
function gstinStateMismatch(gstin: string, stateName: string): string | null {
  const expected = GST_STATE_CODE_BY_NAME[stateName.trim().toLowerCase()];
  if (!expected || !/^\d{2}/.test(gstin)) return null;
  const actual = gstin.slice(0, 2);
  if (actual === expected || (expected === '26' && actual === '25')) return null;
  return `GSTIN starts with ${actual}, but State ${stateName} has GST state code ${expected}. Correct the GSTIN or the State.`;
}

export interface CompanyBrandingConfig {
  companyDisplayName: string;
  companyPhone: string;
  companyLogoUrl: string | null; // Document logo (invoices, quotations, PDFs, challans, etc.)
}

export const DEFAULT_BRANDING: CompanyBrandingConfig = {
  companyDisplayName: BRAND_CONFIG.displayName,
  companyPhone: (process.env.DEFAULT_COMPANY_PHONE || '').trim(),
  companyLogoUrl: null, // Strictly null. Never product logo or default logo URL for documents!
};

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Helper to retrieve cached branding asset from disk (private cache outside web root)
   */
  private getDiskAssetCache(tenantId: string, assetType: string): { filePath: string; mime: string } | null {
    const baseDir = path.resolve(process.cwd(), 'uploads/branding');
    const extensions = ['png', 'jpg', 'jpeg', 'webp'];
    for (const ext of extensions) {
      const p = path.join(baseDir, `${tenantId}_${assetType}.${ext}`);
      if (fs.existsSync(p)) {
        const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        return { filePath: p, mime };
      }
    }
    return null;
  }

  /**
   * Helper to persist branding asset bytes to disk cache (private cache outside web root)
   */
  private saveDiskAssetCache(tenantId: string, assetType: string, mime: string, buffer: Buffer): void {
    try {
      const baseDir = path.resolve(process.cwd(), 'uploads/branding');
      if (!fs.existsSync(baseDir)) {
        fs.mkdirSync(baseDir, { recursive: true });
      }
      const ext = mime.includes('webp') ? 'webp' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : 'png';
      const p = path.join(baseDir, `${tenantId}_${assetType}.${ext}`);
      fs.writeFileSync(p, buffer);
    } catch (e: any) {
      this.logger.warn(`Could not cache branding asset to disk: ${e.message}`);
    }
  }

  /**
   * Helper to delete cached branding assets from disk
   */
  private deleteDiskAssetCache(tenantId: string, assetType: string): void {
    try {
      const baseDirs = [
        path.resolve(process.cwd(), 'uploads/branding'),
        path.resolve(process.cwd(), 'apps/api/uploads/branding'),
      ];
      const extensions = ['png', 'jpg', 'jpeg', 'webp'];
      for (const baseDir of baseDirs) {
        for (const ext of extensions) {
          const p = path.join(baseDir, `${tenantId}_${assetType}.${ext}`);
          if (fs.existsSync(p)) {
            try {
              fs.unlinkSync(p);
            } catch {}
          }
        }
      }
    } catch {}
  }

  /**
   * Retrieve company branding for a specific tenant or user context
   * Ensures short internal addresses are always returned, never raw image text!
   */
  async getBranding(tenantId?: string): Promise<CompanyBrandingConfig> {
    try {
      if (tenantId && tenantId.trim()) {
        const cleanId = tenantId.trim();
        const tenant = await this.prisma.tenant.findFirst({
          where: {
            deletedAt: null,
            OR: [
              { id: cleanId },
              { code: { equals: cleanId.toUpperCase(), mode: 'insensitive' } },
              { slug: { equals: cleanId.toLowerCase(), mode: 'insensitive' } },
            ],
          },
          select: { id: true, name: true, phone: true, logoUrl: true },
        });

        if (tenant) {
          // Check if custom logo exists (either in BrandingAsset table, disk cache, or tenant.logoUrl)
          let customLogoExists = false;
          if (
            tenant.logoUrl &&
            tenant.logoUrl.trim() !== '' &&
            tenant.logoUrl !== '/logo.png' &&
            !tenant.logoUrl.endsWith('/logo.png')
          ) {
            customLogoExists = true;
          } else {
            try {
              const count = await (this.prisma as any).brandingAsset.count({
                where: { tenantId: tenant.id, assetType: 'logo' },
              });
              if (count > 0) customLogoExists = true;
            } catch {}
          }

          let resolvedLogoUrl: string | null = null;
          if (customLogoExists) {
            resolvedLogoUrl = `/api/v1/settings/branding/logo/${tenant.id}`;
          }

          return {
            companyDisplayName: tenant.name || DEFAULT_BRANDING.companyDisplayName,
            companyPhone: tenant.phone || DEFAULT_BRANDING.companyPhone,
            companyLogoUrl: resolvedLogoUrl,
          };
        }
      }
    } catch (err: any) {
      this.logger.error(`Error reading company branding config: ${err.message}`);
    }
    return DEFAULT_BRANDING;
  }

  /**
   * Update company branding for the logged-in Tenant Admin's company
   * Only updates fields explicitly passed; saving only name/phone leaves logo untouched.
   */
  async updateBranding(
    user: ScopedUser,
    dto: {
      companyDisplayName?: string;
      companyPhone?: string;
      companyLogoUrl?: string | null;
    },
  ): Promise<CompanyBrandingConfig> {
    if (!user.tenantId) {
      throw new ForbiddenException('Platform administrator cannot modify company branding from the platform console.');
    }
    const tenantId = user.tenantId;

    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'branding', 'create_edit')) {
      throw new ForbiddenException('Only Administrators are authorized to modify Company Branding settings.');
    }

    const updateData: any = {};

    if (dto.companyDisplayName !== undefined) {
      updateData.name = dto.companyDisplayName.trim();
    }

    if (dto.companyPhone !== undefined) {
      updateData.phone = dto.companyPhone.trim();
    }

    if (dto.companyLogoUrl !== undefined) {
      if (
        dto.companyLogoUrl &&
        dto.companyLogoUrl.trim() !== '' &&
        dto.companyLogoUrl !== '/logo.png' &&
        !dto.companyLogoUrl.endsWith('/logo.png')
      ) {
        const v = validateLogoField(dto.companyLogoUrl);
        if (!v.valid) {
          throw new BadRequestException(v.error || 'Invalid document logo.');
        }

        if (dto.companyLogoUrl.startsWith('data:image/')) {
          const match = dto.companyLogoUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
          if (match) {
            const mime = match[1].toLowerCase();
            const buf = Buffer.from(match[2], 'base64');
            const hash = crypto.createHash('sha256').update(buf).digest('hex');

            try {
              await (this.prisma as any).brandingAsset.upsert({
                where: { tenantId_assetType: { tenantId, assetType: 'logo' } },
                create: { tenantId, assetType: 'logo', contentHash: hash, mimeType: mime, byteSize: buf.length, data: buf },
                update: { contentHash: hash, mimeType: mime, byteSize: buf.length, data: buf },
              });
            } catch (e: any) {
              this.logger.warn(`Could not persist BrandingAsset to DB: ${e.message}`);
            }

            this.saveDiskAssetCache(tenantId, 'logo', mime, buf);
            updateData.logoUrl = '/api/v1/settings/branding/logo';
          } else {
            updateData.logoUrl = dto.companyLogoUrl;
          }
        } else {
          updateData.logoUrl = dto.companyLogoUrl;
        }
      } else {
        updateData.logoUrl = null;
        this.deleteDiskAssetCache(tenantId, 'logo');
        try {
          await (this.prisma as any).brandingAsset.deleteMany({
            where: { tenantId, assetType: 'logo' },
          });
        } catch {}
      }
    }


    const updatedTenant = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: updateData,
    });

    const brandingChangedFields = Object.keys(updateData);
    if (brandingChangedFields.length > 0) {
      await this.prisma.auditLog.create({
        data: {
          tenantId,
          actorId: user.id,
          actorName: (user as any).name || (user as any).email || user.employeeCode,
          action: 'COMPANY_BRANDING_UPDATED',
          entityName: 'Tenant',
          entityId: tenantId,
          afterState: JSON.stringify({ changedFields: brandingChangedFields }),
        },
      }).catch(() => {});
    }

    this.logger.log(
      `Tenant branding updated for ${updatedTenant.code} by ${user.employeeCode}: ${updatedTenant.name}`,
    );

    let finalLogoUrl: string | null = null;
    if (
      updatedTenant.logoUrl &&
      updatedTenant.logoUrl !== '/logo.png' &&
      !updatedTenant.logoUrl.endsWith('/logo.png')
    ) {
      finalLogoUrl = updatedTenant.logoUrl.startsWith('data:image/')
        ? (user.tenantId ? `/api/v1/settings/branding/logo/${user.tenantId}` : '/api/v1/settings/branding/logo')
        : updatedTenant.logoUrl;
    }


    return {
      companyDisplayName: updatedTenant.name,
      companyPhone: updatedTenant.phone || DEFAULT_BRANDING.companyPhone,
      companyLogoUrl: finalLogoUrl,
    };
  }

  private async persistBrandingImageAsset(
    assetType: 'logo' | 'stamp',
    file: Express.Multer.File,
    user: ScopedUser,
  ): Promise<{ mime: string; shortUrl: string }> {
    const label = assetType === 'stamp' ? 'stamp' : 'logo';
    if (!file || !file.buffer) {
      throw new BadRequestException('Invalid file upload. Image buffer is missing.');
    }

    const ALLOWED_MIMES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    const mime = (file.mimetype || '').toLowerCase();
    if (!ALLOWED_MIMES.includes(mime)) {
      throw new BadRequestException(`The ${label} must be a PNG, JPEG or WebP image.`);
    }

    const MAX_SIZE = 2 * 1024 * 1024; // 2 MB
    if (file.size > MAX_SIZE || (file.buffer && file.buffer.length > MAX_SIZE)) {
      throw new BadRequestException(`The ${label} is too large. Maximum 2 MB.`);
    }

    if (!hasValidImageMagicSignature(file.buffer)) {
      throw new BadRequestException(`The ${label} must be a PNG, JPEG or WebP image.`);
    }

    const hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const shortUrl = user?.tenantId
      ? `/api/v1/settings/branding/${assetType}/${user.tenantId}`
      : `/api/v1/settings/branding/${assetType}`;

    if (user?.tenantId) {
      try {
        await (this.prisma as any).brandingAsset.upsert({
          where: { tenantId_assetType: { tenantId: user.tenantId, assetType } },
          create: {
            tenantId: user.tenantId,
            assetType,
            contentHash: hash,
            mimeType: mime,
            byteSize: file.buffer.length,
            data: file.buffer,
          },
          update: {
            contentHash: hash,
            mimeType: mime,
            byteSize: file.buffer.length,
            data: file.buffer,
          },
        });
      } catch (e: any) {
        this.logger.warn(`Could not persist BrandingAsset (${assetType}) to DB: ${e.message}`);
      }

      this.saveDiskAssetCache(user.tenantId, assetType, mime, file.buffer);
    }

    return { mime, shortUrl };
  }

  /**
   * Upload Document logo file and persist across web, api, and database.
   * Used for invoices, quotations, delivery challans, credit notes, and PDFs.
   */
  async uploadLogo(file: Express.Multer.File, user: ScopedUser) {
    const { shortUrl } = await this.persistBrandingImageAsset('logo', file, user);

    if (user?.tenantId) {
      await this.prisma.tenant.update({
        where: { id: user.tenantId },
        data: { logoUrl: shortUrl },
      });
    }

    this.logger.log(`Document logo updated by ${user.employeeCode || user.id}`);

    return {
      success: true,
      message: 'Document logo uploaded successfully. Used for invoices, quotations, and documents.',
      logoUrl: shortUrl,
      timestamp: Date.now(),
    };
  }

  /**
   * Upload Official Company Stamp image and persist across DB, disk cache, and Tenant profile.
   */
  async uploadStamp(file: Express.Multer.File, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const { shortUrl } = await this.persistBrandingImageAsset('stamp', file, user);

    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { stampUrl: shortUrl },
    });

    this.logger.log(`Company official stamp updated by ${user.employeeCode || user.id}`);

    return {
      success: true,
      message: 'Official company stamp uploaded successfully.',
      stampUrl: shortUrl,
      timestamp: Date.now(),
    };
  }

  /**
   * Remove Official Company Stamp for tenant.
   */
  async deleteStamp(user: ScopedUser) {
    const tenantId = requireTenantId(user);

    try {
      await (this.prisma as any).brandingAsset.deleteMany({
        where: { tenantId, assetType: 'stamp' },
      });
    } catch {}

    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { stampUrl: null },
    });

    this.logger.log(`Company official stamp removed by ${user.employeeCode || user.id}`);

    return {
      success: true,
      message: 'Company official stamp removed successfully.',
    };
  }



  /**
   * Upload company favicon file
   */
  async uploadFavicon(file: Express.Multer.File, user: ScopedUser) {
    if (!file || !file.buffer) {
      throw new BadRequestException('Invalid file upload. Buffer is missing.');
    }
    const tenantId = requireTenantId(user);
    const MAX_SIZE = 2 * 1024 * 1024; // 2 MB
    if (file.size > MAX_SIZE || (file.buffer && file.buffer.length > MAX_SIZE)) {
      throw new BadRequestException('The logo is too large. Maximum 2 MB.');
    }

    const hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
    await (this.prisma as any).brandingAsset.upsert({
      where: { tenantId_assetType: { tenantId, assetType: 'favicon' } },
      create: {
        tenantId,
        assetType: 'favicon',
        contentHash: hash,
        mimeType: file.mimetype || 'image/png',
        byteSize: file.buffer.length,
        data: file.buffer,
      },
      update: {
        contentHash: hash,
        mimeType: file.mimetype || 'image/png',
        byteSize: file.buffer.length,
        data: file.buffer,
      },
    });

    return {
      success: true,
      message: 'Favicon uploaded successfully',
      faviconUrl: `/api/v1/settings/branding/favicon/${tenantId}`,
    };
  }

  /**
   * Get full company invoicing & tax profile for tenant (unified structure)
   */
  async getCompanyProfile(user: ScopedUser) {
    if (!user.tenantId) {
      throw new ForbiddenException('Platform administrator cannot access tenant invoicing, banking, or tax profiles from the platform console.');
    }
    const tenantId = user.tenantId;
    const profile = await getUnifiedCompanyProfile(this.prisma, tenantId);

    if (!profile) {
      throw new NotFoundException('Company tenant not found');
    }

    return profile;
  }

  /**
   * Evaluates company profile completeness for tenant.
   */
  async getCompleteness(user: ScopedUser, options?: { isSez?: boolean }) {
    if (!user.tenantId) {
      throw new ForbiddenException('Platform administrator cannot access tenant profile completeness.');
    }
    return getCompanyProfileCompleteness(this.prisma, user.tenantId, options);
  }

  /**
   * Update full company invoicing & tax profile for tenant
   */
  async updateCompanyProfile(user: ScopedUser, dto: any) {
    if (!user.tenantId) {
      throw new ForbiddenException('Platform administrator cannot update tenant invoicing, banking, or tax profiles from the platform console.');
    }
    const tenantId = user.tenantId;

    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'branding', 'create_edit')) {
      throw new ForbiddenException('Only Administrators can update Company Invoicing & Tax Profile.');
    }

    // Fix 2026-12-03: the GSTIN's first two digits are its GST state code and must match the State,
    // otherwise invoices print the wrong state and split CGST+SGST / IGST wrongly.
    const gstinToSave = dto.gstin !== undefined ? String(dto.gstin || '').trim().toUpperCase() : undefined;
    const stateToSave = dto.state !== undefined ? String(dto.state || '').trim() : undefined;
    if (gstinToSave && stateToSave) {
      const mismatch = gstinStateMismatch(gstinToSave, stateToSave);
      if (mismatch) throw new BadRequestException({ message: [mismatch], fieldErrors: { gstin: mismatch } });
    }

    const updateData: any = {
      isOnboarded: true,
    };
    if (dto.name !== undefined) updateData.name = dto.name?.trim();
    if (dto.phone !== undefined) updateData.phone = dto.phone?.trim();
    if (dto.email !== undefined) updateData.email = dto.email?.trim();
    if (dto.address !== undefined) updateData.address = dto.address?.trim();
    if (dto.city !== undefined) updateData.city = dto.city?.trim();
    if (dto.state !== undefined) updateData.state = dto.state?.trim();
    if (dto.pincode !== undefined) updateData.pincode = dto.pincode?.trim();
    if (dto.website !== undefined) updateData.website = dto.website ? normalizeHttpsUrl(dto.website) : null;
    if (dto.gstin !== undefined) updateData.gstin = dto.gstin?.trim()?.toUpperCase();
    if (dto.pan !== undefined) updateData.pan = dto.pan?.trim()?.toUpperCase();
    if (dto.lutBondNo !== undefined) updateData.lutBondNo = dto.lutBondNo?.trim();
    if (dto.lutValidity !== undefined) updateData.lutValidity = dto.lutValidity?.trim();
    if (dto.invoicePrefix !== undefined) updateData.invoicePrefix = dto.invoicePrefix?.trim()?.toUpperCase();
    if (dto.invoiceTerms !== undefined) updateData.invoiceTerms = dto.invoiceTerms?.trim();
    if (dto.bankName !== undefined) updateData.bankName = dto.bankName?.trim();
    if (dto.bankAccountNumber !== undefined) updateData.bankAccountNumber = dto.bankAccountNumber?.trim();
    if (dto.bankIfsc !== undefined) updateData.bankIfsc = dto.bankIfsc?.trim()?.toUpperCase();
    if (dto.bankBranch !== undefined) updateData.bankBranch = dto.bankBranch?.trim();
    if (dto.bankUpi !== undefined) updateData.bankUpi = dto.bankUpi?.trim();
    if (dto.signatoryName !== undefined) updateData.signatoryName = dto.signatoryName?.trim();
    if (dto.signatoryDesignation !== undefined) updateData.signatoryDesignation = dto.signatoryDesignation?.trim();
    if (dto.requireTwoFactor !== undefined) updateData.requireTwoFactor = Boolean(dto.requireTwoFactor);
    if (dto.autoAllocateAdvance !== undefined) updateData.autoAllocateAdvance = Boolean(dto.autoAllocateAdvance);

    if (dto.signatureUrl !== undefined) {
      if (dto.signatureUrl && dto.signatureUrl.startsWith('data:image/')) {
        const match = dto.signatureUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (match) {
          const buf = Buffer.from(match[2], 'base64');
          const hash = crypto.createHash('sha256').update(buf).digest('hex');
          try {
            await (this.prisma as any).brandingAsset.upsert({
              where: { tenantId_assetType: { tenantId, assetType: 'signature' } },
              create: { tenantId, assetType: 'signature', contentHash: hash, mimeType: match[1], byteSize: buf.length, data: buf },
              update: { contentHash: hash, mimeType: match[1], byteSize: buf.length, data: buf },
            });
          } catch (e) {}
          this.saveDiskAssetCache(tenantId, 'signature', match[1], buf);
          updateData.signatureUrl = '/api/v1/settings/branding/signature';
        } else {
          updateData.signatureUrl = dto.signatureUrl;
        }
      } else {
        updateData.signatureUrl = dto.signatureUrl;
      }
    }

    if (dto.stampUrl !== undefined) {
      if (dto.stampUrl && dto.stampUrl.startsWith('data:image/')) {
        const match = dto.stampUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (match) {
          const buf = Buffer.from(match[2], 'base64');
          const hash = crypto.createHash('sha256').update(buf).digest('hex');
          try {
            await (this.prisma as any).brandingAsset.upsert({
              where: { tenantId_assetType: { tenantId, assetType: 'stamp' } },
              create: { tenantId, assetType: 'stamp', contentHash: hash, mimeType: match[1], byteSize: buf.length, data: buf },
              update: { contentHash: hash, mimeType: match[1], byteSize: buf.length, data: buf },
            });
          } catch (e) {}
          this.saveDiskAssetCache(tenantId, 'stamp', match[1], buf);
          updateData.stampUrl = '/api/v1/settings/branding/stamp';
        } else {
          updateData.stampUrl = dto.stampUrl;
        }
      } else {
        updateData.stampUrl = dto.stampUrl;
      }
    }

    if (dto.logoUrl !== undefined) {
      if (
        dto.logoUrl &&
        dto.logoUrl.trim() !== '' &&
        dto.logoUrl !== '/logo.png' &&
        !dto.logoUrl.endsWith('/logo.png')
      ) {
        const v = validateLogoField(dto.logoUrl);
        if (!v.valid) throw new BadRequestException(v.error || 'Invalid document logo.');
        if (dto.logoUrl.startsWith('data:image/')) {
          const match = dto.logoUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
          if (match) {
            const buf = Buffer.from(match[2], 'base64');
            const hash = crypto.createHash('sha256').update(buf).digest('hex');
            try {
              await (this.prisma as any).brandingAsset.upsert({
                where: { tenantId_assetType: { tenantId, assetType: 'logo' } },
                create: { tenantId, assetType: 'logo', contentHash: hash, mimeType: match[1], byteSize: buf.length, data: buf },
                update: { contentHash: hash, mimeType: match[1], byteSize: buf.length, data: buf },
              });
            } catch (e) {}
            this.saveDiskAssetCache(tenantId, 'logo', match[1], buf);
            updateData.logoUrl = '/api/v1/settings/branding/logo';
          } else {
            updateData.logoUrl = dto.logoUrl;
          }
        } else {
          updateData.logoUrl = dto.logoUrl;
        }
      } else {
        updateData.logoUrl = null;
        this.deleteDiskAssetCache(tenantId, 'logo');
        try {
          await (this.prisma as any).brandingAsset.deleteMany({
            where: { tenantId, assetType: 'logo' },
          });
        } catch {}
      }
    }


    return this.prisma.$transaction(async (tx) => {
      const companyName = dto.name || dto.companyName;
      if (dto.bankName && dto.bankAccountNumber) {
        const cleanAcc = String(dto.bankAccountNumber).replace(/\s+/g, '');
        const last4 = cleanAcc.length >= 4 ? cleanAcc.slice(-4) : cleanAcc;
        const cleanIfsc = (dto.bankIfsc || '').trim().toUpperCase();
        const cleanBranch = dto.bankBranch !== undefined ? dto.bankBranch?.trim() : null;
        const cleanUpi = dto.bankUpi !== undefined ? dto.bankUpi?.trim() : null;
        const holder = companyName?.trim() || 'Company Account';

        updateData.bankName = dto.bankName.trim();
        updateData.bankAccountNumber = cleanAcc;
        updateData.bankIfsc = cleanIfsc;
        if (cleanBranch !== null) updateData.bankBranch = cleanBranch;
        if (cleanUpi !== null) updateData.bankUpi = cleanUpi;

        const existingBank = await tx.companyBankAccount.findFirst({
          where: {
            tenantId,
            isActive: true,
            OR: [{ isDefault: true }, { isDocumentDefault: true }],
          },
        });

        if (existingBank) {
          await tx.companyBankAccount.update({
            where: { id: existingBank.id },
            data: {
              bankName: dto.bankName.trim(),
              holderName: holder,
              accountNumber: encryptAtRest(cleanAcc)!,
              accountNumberLast4: last4,
              ifsc: cleanIfsc || existingBank.ifsc,
              branch: cleanBranch !== null ? cleanBranch : existingBank.branch,
              upiId: cleanUpi !== null ? cleanUpi : existingBank.upiId,
              isDefault: true,
              isDocumentDefault: true,
              isActive: true,
            },
          });
        } else {
          await tx.companyBankAccount.create({
            data: {
              tenantId,
              label: 'Primary Settlement Account',
              bankName: dto.bankName.trim(),
              holderName: holder,
              accountNumber: encryptAtRest(cleanAcc)!,
              accountNumberLast4: last4,
              ifsc: cleanIfsc,
              branch: cleanBranch || '',
              upiId: cleanUpi || '',
              isDefault: true,
              isDocumentDefault: true,
              isActive: true,
            },
          });
        }
      } else {
        // If bank details not provided in DTO, sync from active default CompanyBankAccount
        const defaultBank = await tx.companyBankAccount.findFirst({
          where: {
            tenantId,
            isActive: true,
            OR: [{ isDocumentDefault: true }, { isDefault: true }],
          },
        });

        if (defaultBank && (updateData.bankName === undefined || updateData.bankAccountNumber === undefined)) {
          const rawNum = decryptAtRest(defaultBank.accountNumber) || defaultBank.accountNumberLast4;
          updateData.bankName = defaultBank.bankName;
          updateData.bankAccountNumber = rawNum;
          updateData.bankIfsc = defaultBank.ifsc;
          updateData.bankBranch = defaultBank.branch;
          updateData.bankUpi = defaultBank.upiId;
        }
      }

      const currentTenant = await tx.tenant.findUnique({ where: { id: tenantId } });

      const changedFields = Object.keys(updateData).filter(
        (key) => key !== 'isOnboarded' && (currentTenant as any)?.[key] !== updateData[key]
      );

      if (changedFields.length > 0) {
        // Redact bank account numbers (no values for bank account numbers)
        const sanitizedBefore: Record<string, any> = {};
        const sanitizedAfter: Record<string, any> = {};
        for (const k of changedFields) {
          if (k === 'bankAccountNumber') {
            sanitizedBefore[k] = '[REDACTED]';
            sanitizedAfter[k] = '[REDACTED]';
          } else {
            sanitizedBefore[k] = (currentTenant as any)?.[k] ?? null;
            sanitizedAfter[k] = updateData[k] ?? null;
          }
        }

        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: user.id,
            actorName: (user as any).name || (user as any).email || user.employeeCode,
            action: 'COMPANY_PROFILE_UPDATED',
            entityName: 'Tenant',
            entityId: tenantId,
            beforeState: JSON.stringify({ changedFields, values: sanitizedBefore }),
            afterState: JSON.stringify({ changedFields, values: sanitizedAfter }),
          },
        }).catch((err: any) => {
          this.logger.warn(`Failed to create audit log for company profile update: ${err.message}`);
        });
      }

      await tx.tenant.update({
        where: { id: tenantId },
        data: updateData,
      });

      return getUnifiedCompanyProfile(tx, tenantId);
    });
  }

  async inventoryMode(user: ScopedUser, mode?: string) {
    const tenantId = requireTenantId(user);
    const old = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { inventoryMode: true } });
    if (!mode || mode === old?.inventoryMode) return { mode: old?.inventoryMode || 'full' };
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { inventoryMode: mode } });
    await this.prisma.auditLog.create({
      data: {
        tenantId, actorId: user.id, actorName: user.employeeCode, action: 'INVENTORY_MODE_UPDATED', entityName: 'Tenant', entityId: tenantId,
        beforeState: JSON.stringify({ mode: old?.inventoryMode }), afterState: JSON.stringify({ mode }),
      },
    });
    return { mode };
  }

  async saveBusiness(dto: BusinessSettingsDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const old = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { businessTypes: true, hiddenPages: true } });
    const saved = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { businessTypes: dto.businessTypes, hiddenPages: dto.hiddenPages },
      select: { businessTypes: true, hiddenPages: true },
    });
    await this.prisma.auditLog.create({
      data: {
        tenantId, actorId: user.id, actorName: user.employeeCode, action: 'BUSINESS_TYPE_UPDATED', entityName: 'Tenant', entityId: tenantId,
        beforeState: JSON.stringify(old), afterState: JSON.stringify(saved),
      },
    });
    return saved;
  }

  // --- TENANT-SCOPED ISOLATED MAIL ACCOUNTS ---

  /**
   * SSRF and Port Verification Guard
   * Enforces allowed ports (465, 587, 2525) and blocks loopback, private, link-local, and cloud metadata.
   * Returns the verified resolved IP for DNS pinning.
   */
  async validateMailHostAndPort(host: string, port: number): Promise<string> {
    if (![465, 587, 2525].includes(port)) {
      throw new BadRequestException(
        `Port ${port} is not allowed. Only secure ports 465 (SSL), 587 (STARTTLS), or 2525 (Alternative TLS) are permitted.`,
      );
    }

    if (isInternalHostname(host)) {
      throw new BadRequestException('Security restriction: loopback, private, and internal hosts are prohibited.');
    }

    let resolvedIps: string[] = [];
    try {
      const lookups = await dns.promises.lookup(host, { all: true });
      resolvedIps = lookups.map((l) => l.address);
    } catch {
      throw new BadRequestException(`Host "${host}" could not be resolved in DNS.`);
    }

    if (resolvedIps.length === 0) {
      throw new BadRequestException(`Host "${host}" could not be resolved in DNS.`);
    }

    for (const ip of resolvedIps) {
      if (isPrivateOrBlockedIp(ip)) {
        throw new BadRequestException(
          'Security restriction: host resolves to loopback, private, link-local, or cloud metadata address.',
        );
      }
    }

    return resolvedIps[0];
  }

  /**
   * Database-backed rate limiter for mail account tests (5 tests per 10 minutes per user)
   */
  private async checkTestRateLimit(userId: string) {
    const identityKey = `mail_test:${userId}`;
    const now = new Date();
    const windowMs = 10 * 60 * 1000; // 10 minutes
    const maxTests = 5;

    const record = await this.prisma.accountLockout.findUnique({
      where: { identityKey },
    });

    if (record) {
      const elapsed = now.getTime() - new Date(record.lastAttemptAt).getTime();
      if (elapsed > windowMs) {
        await this.prisma.accountLockout.update({
          where: { identityKey },
          data: { failedAttempts: 1, lastAttemptAt: now, lockedUntil: null },
        });
      } else {
        if (record.failedAttempts >= maxTests) {
          throw new BadRequestException('Rate limit exceeded: maximum 5 mail tests per 10 minutes per user.');
        }
        await this.prisma.accountLockout.update({
          where: { identityKey },
          data: { failedAttempts: { increment: 1 }, lastAttemptAt: now },
        });
      }
    } else {
      await this.prisma.accountLockout.create({
        data: {
          identityKey,
          failedAttempts: 1,
          lastAttemptAt: now,
        },
      });
    }
  }

  async getMailAccounts(user: ScopedUser) {
    const tenantId = requireTenantId(user);

    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'mail_settings', 'view')) {
      throw new ForbiddenException('Only Company Administrators can access Mail Account settings.');
    }

    const accounts = await this.prisma.mailAccount.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        tenantId: true,
        name: true,
        email: true,
        senderName: true,
        smtpHost: true,
        smtpPort: true,
        smtpUser: true,
        encryption: true,
        isSecure: true,
        purpose: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return accounts.map(acc => ({
      ...acc,
      encryption: acc.encryption || (acc.isSecure || acc.smtpPort === 465 ? 'ssl' : 'starttls'),
    }));
  }

  async createMailAccount(
    user: ScopedUser,
    dto: {
      name: string;
      email: string;
      senderName?: string;
      smtpHost: string;
      smtpPort?: number;
      smtpUser: string;
      smtpPass: string;
      encryption?: 'starttls' | 'ssl';
      isSecure?: boolean;
      purpose?: string;
      useForAllPurposes?: boolean;
    },
  ) {
    const tenantId = requireTenantId(user);

    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'mail_settings', 'create_edit')) {
      throw new ForbiddenException('Only Company Administrators can configure Mail Accounts.');
    }

    const port = dto.smtpPort ? Number(dto.smtpPort) : 587;
    // SSRF and allowed ports (465, 587, 2525) validation
    await this.validateMailHostAndPort(dto.smtpHost, port);

    const resolvedEncryption: 'starttls' | 'ssl' =
      dto.encryption || (dto.isSecure || port === 465 ? 'ssl' : 'starttls');
    const isSecure = resolvedEncryption === 'ssl' || Boolean(dto.isSecure) || port === 465;
    const purpose = dto.useForAllPurposes ? 'ALL' : (dto.purpose || 'PRIMARY_ALERTS');

    const encryptedPass = encryptAtRest(dto.smtpPass) || dto.smtpPass;
    const created = await this.prisma.mailAccount.create({
      data: {
        tenantId,
        name: dto.name,
        email: dto.email,
        senderName: dto.senderName,
        smtpHost: dto.smtpHost,
        smtpPort: port,
        smtpUser: dto.smtpUser,
        smtpPass: encryptedPass,
        encryption: resolvedEncryption,
        isSecure,
        purpose,
        createdById: user.id,
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        email: true,
        senderName: true,
        smtpHost: true,
        smtpPort: true,
        smtpUser: true,
        encryption: true,
        isSecure: true,
        purpose: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return {
      ...created,
      encryption: created.encryption || resolvedEncryption,
    };
  }

  async updateMailAccount(
    user: ScopedUser,
    id: string,
    dto: {
      name?: string;
      email?: string;
      senderName?: string;
      smtpHost?: string;
      smtpPort?: number;
      smtpUser?: string;
      smtpPass?: string;
      encryption?: 'starttls' | 'ssl';
      isSecure?: boolean;
      purpose?: string;
      isActive?: boolean;
      useForAllPurposes?: boolean;
    },
  ) {
    const tenantId = requireTenantId(user);

    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'mail_settings', 'create_edit')) {
      throw new ForbiddenException('Only Company Administrators can modify Mail Accounts.');
    }

    const account = await this.prisma.mailAccount.findFirst({ where: { id, tenantId } });
    if (!account) {
      throw new NotFoundException('Mail account not found');
    }

    // When editing an account, an empty password field means keep the old one
    const encryptedPass = dto.smtpPass !== undefined && dto.smtpPass.trim() !== ''
      ? (encryptAtRest(dto.smtpPass) || dto.smtpPass)
      : undefined;

    const port = dto.smtpPort !== undefined ? Number(dto.smtpPort) : account.smtpPort;
    const host = dto.smtpHost !== undefined ? dto.smtpHost : account.smtpHost;
    if (dto.smtpHost !== undefined || dto.smtpPort !== undefined) {
      await this.validateMailHostAndPort(host, port);
    }

    const resolvedEncryption: 'starttls' | 'ssl' | undefined = dto.encryption
      ? dto.encryption
      : (dto.isSecure !== undefined ? (dto.isSecure ? 'ssl' : 'starttls') : (port === 465 ? 'ssl' : undefined));

    const isSecure = resolvedEncryption !== undefined
      ? (resolvedEncryption === 'ssl' || port === 465)
      : (dto.isSecure !== undefined ? Boolean(dto.isSecure) : undefined);

    const purpose = dto.useForAllPurposes ? 'ALL' : dto.purpose;

    await this.prisma.mailAccount.updateMany({
      where: { id, tenantId },
      data: {
        name: dto.name,
        email: dto.email,
        senderName: dto.senderName,
        smtpHost: dto.smtpHost,
        smtpPort: dto.smtpPort !== undefined ? Number(dto.smtpPort) : undefined,
        smtpUser: dto.smtpUser,
        smtpPass: encryptedPass,
        encryption: resolvedEncryption,
        isSecure,
        purpose,
        isActive: dto.isActive !== undefined ? Boolean(dto.isActive) : undefined,
      },
    });

    const updated = await this.prisma.mailAccount.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        tenantId: true,
        name: true,
        email: true,
        senderName: true,
        smtpHost: true,
        smtpPort: true,
        smtpUser: true,
        encryption: true,
        isSecure: true,
        purpose: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!updated) {
      throw new NotFoundException('Mail account not found after update');
    }

    return {
      ...updated,
      encryption: updated.encryption || (updated.isSecure || updated.smtpPort === 465 ? 'ssl' : 'starttls'),
    };
  }

  async deleteMailAccount(user: ScopedUser, id: string) {
    const tenantId = requireTenantId(user);

    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'mail_settings', 'delete')) {
      throw new ForbiddenException('Only Company Administrators can delete Mail Accounts.');
    }

    const account = await this.prisma.mailAccount.findFirst({ where: { id, tenantId } });
    if (!account) {
      throw new NotFoundException('Mail account not found');
    }

    await this.prisma.mailAccount.deleteMany({
      where: { id, tenantId },
    });
    return { success: true };
  }

  /**
   * Auto-detect SMTP Provider configuration from email domain & DNS MX records
   */
  async detectMailProvider(email: string) {
    if (!email || !email.includes('@')) {
      return {
        provider: 'custom',
        providerName: 'Custom SMTP',
        smtpHost: '',
        smtpPort: 587,
        encryption: 'starttls',
        notes: 'Please enter a valid email address.',
      };
    }

    const domain = email.split('@')[1]?.toLowerCase().trim();
    if (!domain) {
      return {
        provider: 'custom',
        providerName: 'Custom SMTP',
        smtpHost: '',
        smtpPort: 587,
        encryption: 'starttls',
        notes: 'Please enter a valid email address.',
      };
    }

    // 1. Direct Webmail Domain Matches
    if (domain === 'gmail.com' || domain === 'googlemail.com') {
      return {
        provider: 'google',
        providerName: 'Google Workspace / Gmail',
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
        encryption: 'ssl',
        notes: 'Google requires an App Password with 2-Step Verification enabled on your Google Account.',
      };
    }

    if (['outlook.com', 'hotmail.com', 'live.com', 'msn.com'].includes(domain)) {
      return {
        provider: 'microsoft365',
        providerName: 'Microsoft 365 / Outlook',
        smtpHost: 'smtp.office365.com',
        smtpPort: 587,
        encryption: 'starttls',
        notes: 'Microsoft 365 requires an App Password or SMTP AUTH enabled on the mailbox.',
      };
    }

    if (['zoho.com', 'zoho.in', 'zohomail.com'].includes(domain)) {
      return {
        provider: 'zoho',
        providerName: 'Zoho Mail',
        smtpHost: 'smtppro.zoho.com',
        smtpPort: 465,
        encryption: 'ssl',
        notes: 'Zoho Mail requires an Application-Specific Password with Two-Factor Authentication.',
      };
    }

    if (domain === 'secureserver.net') {
      return {
        provider: 'godaddy',
        providerName: 'GoDaddy',
        smtpHost: 'smtpout.secureserver.net',
        smtpPort: 465,
        encryption: 'ssl',
        notes: 'GoDaddy uses your full email address as username and port 465 (SSL) or 587 (STARTTLS).',
      };
    }

    // 2. DNS MX Records Auto-Detection for Custom Domains
    try {
      const mxRecords = await dns.promises.resolveMx(domain);
      if (mxRecords && mxRecords.length > 0) {
        mxRecords.sort((a, b) => a.priority - b.priority);
        const exchanges = mxRecords.map(r => r.exchange.toLowerCase());
        const hasMatch = (sub: string) => exchanges.some(ex => ex.includes(sub));

        if (hasMatch('google.com') || hasMatch('googlemail.com') || hasMatch('aspmx.l.google.com')) {
          return {
            provider: 'google',
            providerName: 'Google Workspace',
            smtpHost: 'smtp.gmail.com',
            smtpPort: 465,
            encryption: 'ssl',
            notes: 'Google Workspace requires an App Password with 2-Step Verification enabled on your Google Account.',
          };
        }

        if (hasMatch('outlook.com') || hasMatch('protection.outlook.com') || hasMatch('office365.com')) {
          return {
            provider: 'microsoft365',
            providerName: 'Microsoft 365',
            smtpHost: 'smtp.office365.com',
            smtpPort: 587,
            encryption: 'starttls',
            notes: 'Microsoft 365 requires an App Password or SMTP AUTH enabled on the mailbox.',
          };
        }

        if (hasMatch('secureserver.net')) {
          return {
            provider: 'godaddy',
            providerName: 'GoDaddy',
            smtpHost: 'smtpout.secureserver.net',
            smtpPort: 465,
            encryption: 'ssl',
            notes: 'GoDaddy uses your full email address as username and port 465 (SSL) or 587 (STARTTLS).',
          };
        }

        if (hasMatch('hostinger.com') || hasMatch('titan.email')) {
          return {
            provider: 'hostinger',
            providerName: 'Hostinger',
            smtpHost: 'smtp.hostinger.com',
            smtpPort: 465,
            encryption: 'ssl',
            notes: 'Hostinger uses your full email address and mailbox password with port 465 (SSL).',
          };
        }

        if (hasMatch('zoho.com') || hasMatch('zoho.in') || hasMatch('zoho.eu')) {
          return {
            provider: 'zoho',
            providerName: 'Zoho Mail',
            smtpHost: 'smtppro.zoho.com',
            smtpPort: 465,
            encryption: 'ssl',
            notes: 'Zoho Mail requires an Application-Specific Password with Two-Factor Authentication.',
          };
        }

        if (hasMatch('brevo.com') || hasMatch('sendinblue.com')) {
          return {
            provider: 'brevo',
            providerName: 'Brevo',
            smtpHost: 'smtp-relay.brevo.com',
            smtpPort: 587,
            encryption: 'starttls',
            notes: 'Brevo requires your SMTP key from the Brevo SMTP & API settings page.',
          };
        }
      }
    } catch (_) {
      // DNS MX lookup failed or timed out
    }

    // 3. Fallback for Unknown Provider
    return {
      provider: 'custom',
      providerName: 'Custom SMTP',
      smtpHost: '',
      smtpPort: 587,
      encryption: 'starttls',
      notes: 'Please enter your mail server host, port, and credentials manually.',
    };
  }

  /**
   * Test SMTP Mail Account Connection & Credentials
   */
  async testMailAccount(user: ScopedUser, dto: TestMailAccountDto) {
    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'mail_settings', 'create_edit')) {
      throw new ForbiddenException('Only Company Administrators can test Mail Accounts.');
    }

    // Enforce rate limit: 5 tests per 10 minutes per user
    await this.checkTestRateLimit(user.id);

    let smtpHost = dto.smtpHost;
    let smtpPort = dto.smtpPort;
    let encryption = dto.encryption;
    let smtpUser = dto.smtpUser;
    let smtpPass = dto.smtpPass;
    let email = dto.email;

    // If an existing account id is provided, fetch stored credentials as defaults
    if (dto.id) {
      const tenantId = requireTenantId(user);
      const existing = await this.prisma.mailAccount.findFirst({
        where: { id: dto.id, tenantId },
      });
      if (!existing) {
        throw new NotFoundException('Mail account not found');
      }

      smtpHost = smtpHost || existing.smtpHost;
      smtpPort = smtpPort || existing.smtpPort;
      encryption = encryption || (existing.encryption as any) || (existing.isSecure || existing.smtpPort === 465 ? 'ssl' : 'starttls');
      smtpUser = smtpUser || existing.smtpUser;
      smtpPass = (smtpPass && smtpPass.trim() !== '')
        ? smtpPass
        : (decryptAtRest(existing.smtpPass) || existing.smtpPass);
      email = email || existing.email;
    }

    if (!smtpHost || !smtpPort || !smtpUser || !smtpPass) {
      throw new BadRequestException('smtpHost, smtpPort, smtpUser, and smtpPass are required to test connection.');
    }

    const port = Number(smtpPort);

    // 1. Allowed Ports Guard (Strict TLS Only)
    if (![465, 587, 2525].includes(port)) {
      return {
        result: 'port_blocked' as const,
        message: `Port ${port} is not allowed. Only secure ports 465 (SSL), 587 (STARTTLS), or 2525 (Alternative TLS) are permitted.`,
      };
    }

    // 2. SSRF Protection: Block internal and cloud metadata hostnames directly
    if (isInternalHostname(smtpHost)) {
      return {
        result: 'port_blocked' as const,
        message: 'Security restriction: loopback, private, and internal hosts are prohibited.',
      };
    }

    // 3. DNS Lookup & IP Range Verification
    let resolvedIps: string[] = [];
    try {
      const lookups = await dns.promises.lookup(smtpHost, { all: true });
      resolvedIps = lookups.map(l => l.address);
    } catch (err: any) {
      return {
        result: 'host_not_found' as const,
        message: `Host "${smtpHost}" could not be resolved in DNS.`,
      };
    }

    if (resolvedIps.length === 0) {
      return {
        result: 'host_not_found' as const,
        message: `Host "${smtpHost}" could not be resolved in DNS.`,
      };
    }

    for (const ip of resolvedIps) {
      if (isPrivateOrBlockedIp(ip)) {
        return {
          result: 'port_blocked' as const,
          message: 'Security restriction: loopback, private, link-local, and cloud metadata addresses are prohibited.',
        };
      }
    }

    // 4. Connect, TLS negotiation, and authentication check
    // Connect to already checked IP address with TLS servername (DNS Pinning)
    const checkedIp = resolvedIps[0];
    const isSsl = encryption === 'ssl' || port === 465;
    const transporter = nodemailer.createTransport({
      host: checkedIp,
      port,
      secure: isSsl,
      requireTLS: !isSsl,
      tls: {
        servername: smtpHost,
      },
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    } as any);

    try {
      await transporter.verify();

      // Optionally send one test email to the logged in admin's verified address
      if (dto.sendTestEmail) {
        let recipientEmail: string | null = null;
        const dbUser = await this.prisma.user.findUnique({
          where: { id: user.id },
          select: { email: true },
        });
        if (dbUser?.email) {
          recipientEmail = dbUser.email;
        } else {
          const platformAdmin = await (this.prisma as any).platformAdmin?.findUnique({
            where: { id: user.id },
            select: { email: true },
          });
          if (platformAdmin?.email) {
            recipientEmail = platformAdmin.email;
          }
        }

        if (recipientEmail) {
          const prodName = PRODUCT_NAME;
          await transporter.sendMail({
            from: `"${prodName} Mail Test" <${email || smtpUser}>`,
            to: recipientEmail,
            subject: `[${prodName}] SMTP Mail Connection Test Successful`,
            html: `<div style="font-family:sans-serif;padding:20px;border:1px solid #e2e8f0;border-radius:8px;">
              <h2 style="color:#059669;margin-top:0;">SMTP Connection Verified</h2>
              <p>Your mail account <strong>${email || smtpUser}</strong> connected to <strong>${smtpHost}:${port}</strong> with strict TLS encryption.</p>
              <p style="font-size:12px;color:#64748b;margin-top:16px;">Verified at: ${new Date().toISOString()}</p>
            </div>`,
            text: `SMTP Connection Verified for ${email || smtpUser} on ${smtpHost}:${port}`,
          });
        }
      }

      return {
        result: 'ok' as const,
        message: 'SMTP connection, TLS negotiation, and authentication succeeded.',
      };
    } catch (err: any) {
      if (isCertificateError(err)) {
        return {
          result: 'certificate_error' as const,
          message: 'The mail server certificate is not trusted.',
        };
      }

      const msg = (err.message || '').toLowerCase();
      const code = (err.code || '').toUpperCase();

      if (
        code === 'EAUTH' ||
        err.responseCode === 535 ||
        msg.includes('auth') ||
        msg.includes('535') ||
        msg.includes('invalid login') ||
        msg.includes('credentials') ||
        msg.includes('username and password not accepted')
      ) {
        return {
          result: 'auth_failed' as const,
          message: 'Authentication failed: invalid SMTP username or password.',
        };
      }

      if (code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || msg.includes('refused')) {
        return {
          result: 'port_blocked' as const,
          message: `Connection refused on port ${port}. Check firewall or verify the port is open.`,
        };
      }

      if (code === 'ETIMEDOUT' || code === 'ESOCKET' || msg.includes('timeout') || msg.includes('timed out')) {
        return {
          result: 'timeout' as const,
          message: 'Connection timed out after 10 seconds. Check server responsiveness or network routing.',
        };
      }

      if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
        return {
          result: 'host_not_found' as const,
          message: `Host "${smtpHost}" could not be resolved in DNS.`,
        };
      }

      return {
        result: 'port_blocked' as const,
        message: err.message || 'SMTP connection verification failed.',
      };
    }
  }

  /**
   * Check SPF, DKIM, and DMARC DNS health records for a mail account domain
   */
  async getDomainHealth(user: ScopedUser, id: string) {
    const tenantId = requireTenantId(user);
    const account = await this.prisma.mailAccount.findFirst({
      where: { id, tenantId },
    });
    if (!account) {
      throw new NotFoundException('Mail account not found');
    }

    const domain = account.email.split('@')[1]?.toLowerCase().trim();
    if (!domain) {
      throw new BadRequestException('Invalid email address on mail account');
    }

    // 1. SPF Check
    let spfResult: { status: 'found' | 'missing' | 'invalid'; record?: string; fix: string } = {
      status: 'missing',
      fix: `Add a TXT record for @ with value "v=spf1 include:_spf.${account.smtpHost.includes('google') ? 'google.com' : 'secureserver.net'} ~all"`,
    };

    try {
      const txtRecords = await dns.promises.resolveTxt(domain);
      const spfRecord = txtRecords
        .map(chunks => chunks.join(''))
        .find(txt => txt.trim().toLowerCase().startsWith('v=spf1'));

      if (spfRecord) {
        if (spfRecord.includes('~all') || spfRecord.includes('-all') || spfRecord.includes('?all') || spfRecord.includes('+all')) {
          spfResult = {
            status: 'found',
            record: spfRecord,
            fix: 'SPF record is present and properly configured.',
          };
        } else {
          spfResult = {
            status: 'invalid',
            record: spfRecord,
            fix: 'Add "~all" or "-all" to the end of your SPF TXT record.',
          };
        }
      }
    } catch (_) {
      // DNS lookup failure
    }

    // 2. DKIM Check across common and provider selectors
    const candidateSelectors = ['google', 'default', 'k1', 's1', 's2', 'mail', 'godaddy', 'zoho'];
    let dkimResult: { status: 'found' | 'not_found_common' | 'invalid'; selector?: string; record?: string; fix: string } = {
      status: 'not_found_common',
      fix: `DKIM record not found for common selector names (${candidateSelectors.join(', ')}). Check your email provider DNS settings for the exact selector name configured for your domain.`,
    };

    for (const selector of candidateSelectors) {
      try {
        const dkimDomain = `${selector}._domainkey.${domain}`;
        const dkimTxtRecords = await dns.promises.resolveTxt(dkimDomain);
        const dkimRecord = dkimTxtRecords
          .map(chunks => chunks.join(''))
          .find(txt => txt.includes('v=DKIM1') || txt.includes('k=rsa') || txt.includes('p='));

        if (dkimRecord) {
          dkimResult = {
            status: 'found',
            selector,
            record: dkimRecord,
            fix: `DKIM record verified at ${selector}._domainkey.${domain}.`,
          };
          break;
        }
      } catch (_) {
        // Continue searching next selector
      }
    }

    // 3. DMARC Check
    let dmarcResult: { status: 'found' | 'missing' | 'invalid'; record?: string; fix: string } = {
      status: 'missing',
      fix: `Add a TXT record for _dmarc with value "v=DMARC1; p=none; rua=mailto:dmarc-reports@${domain}".`,
    };

    try {
      const dmarcDomain = `_dmarc.${domain}`;
      const dmarcTxtRecords = await dns.promises.resolveTxt(dmarcDomain);
      const dmarcRecord = dmarcTxtRecords
        .map(chunks => chunks.join(''))
        .find(txt => txt.trim().toLowerCase().startsWith('v=dmarc1'));

      if (dmarcRecord) {
        if (dmarcRecord.includes('p=')) {
          dmarcResult = {
            status: 'found',
            record: dmarcRecord,
            fix: 'DMARC record is verified and active.',
          };
        } else {
          dmarcResult = {
            status: 'invalid',
            record: dmarcRecord,
            fix: 'Specify a policy (e.g. p=none, p=quarantine, or p=reject) in your DMARC record.',
          };
        }
      }
    } catch (_) {
      // DNS lookup failure
    }

    return {
      domain,
      spf: spfResult,
      dkim: dkimResult,
      dmarc: dmarcResult,
    };
  }

  /**
   * Serve public tenant-keyed branding image (Document logo or stamp).
   * Note: The public logo route returns ONLY the Document logo (used by documents, PDFs, and emails).
   * It must NOT be used by any pre-login or portal page.
   * Public route with Cross-Origin-Resource-Policy: cross-origin and long cache
   */
  async servePublicBrandingImage(type: 'logo' | 'stamp', tenantKey: string | undefined, res: any) {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    let tenant: any = null;
    try {
      let resolvedKey = tenantKey;
      if (!resolvedKey && res.req) {
        const req = res.req;
        resolvedKey =
          (req.query?.tenantId as string) ||
          (req.query?.tenantKey as string) ||
          (req.headers?.['x-tenant-id'] as string) ||
          (req.headers?.['x-tenant-key'] as string);
        if (!resolvedKey && req.headers?.authorization) {
          try {
            const authHeader = req.headers.authorization;
            if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
              const token = authHeader.slice(7);
              const decoded = jwt.decode(token) as any;
              if (decoded && decoded.tenantId) {
                resolvedKey = decoded.tenantId;
              }
            }
          } catch {}
        }
      }

      if (resolvedKey) {
        tenant = await this.prisma.tenant.findFirst({
          where: {
            OR: [{ id: resolvedKey }, { code: resolvedKey }, { slug: resolvedKey }],
            deletedAt: null,
          },
        });
      } else {
        tenant = await this.prisma.tenant.findFirst({
          where: { deletedAt: null },
        });
      }
    } catch (e) {
      // ignore
    }

    const tenantId = tenant?.id;
    const assetType = type === 'stamp' ? 'stamp' : 'logo';

    // 1. Try to read from BrandingAsset table
    if (tenantId) {
      try {
        const asset = await (this.prisma as any).brandingAsset.findUnique({
          where: { tenantId_assetType: { tenantId, assetType } },
        });

        if (asset && asset.data) {
          const etag = `"${asset.contentHash}"`;
          res.setHeader('ETag', etag);

          if (res.req?.headers?.['if-none-match'] === etag) {
            return res.status(304).end();
          }

          res.setHeader('Content-Type', asset.mimeType || 'image/png');
          res.setHeader('Content-Length', asset.byteSize || asset.data.length);
          return res.send(Buffer.from(asset.data));
        }
      } catch (e) {}
    }

    // 2. Check disk asset cache
    if (tenantId) {
      const diskFile = this.getDiskAssetCache(tenantId, assetType);
      if (diskFile && fs.existsSync(diskFile.filePath)) {
        const fileBuf = fs.readFileSync(diskFile.filePath);
        const hash = crypto.createHash('sha256').update(fileBuf).digest('hex');
        const etag = `"${hash}"`;
        res.setHeader('ETag', etag);
        if (res.req?.headers?.['if-none-match'] === etag) {
          return res.status(304).end();
        }
        res.setHeader('Content-Type', diskFile.mime);
        return res.sendFile(path.resolve(diskFile.filePath));
      }
    }

    // 3. Fallback: Check if tenant has legacy data URL in logoUrl / stampUrl ("Keep reading old data URLs until helper has run")
    const imgVal = type === 'stamp' ? tenant?.stampUrl : tenant?.logoUrl;
    if (imgVal && typeof imgVal === 'string' && imgVal.startsWith('data:image/')) {
      const matches = imgVal.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches && matches.length === 3) {
        const contentType = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        const hash = crypto.createHash('sha256').update(buffer).digest('hex');
        const etag = `"${hash}"`;
        res.setHeader('ETag', etag);
        if (res.req?.headers?.['if-none-match'] === etag) {
          return res.status(304).end();
        }
        res.setHeader('Content-Type', contentType);
        return res.send(buffer);
      }
    }

    // For document logo or stamp: NEVER fall back to product logo!
    // Company documents must show ONLY the company's own logo, or plain text with none.
    if (type === 'logo' || type === 'stamp') {
      return res.status(404).json({
        statusCode: 404,
        message: `No custom ${type} configured for this company`,
      });
    }

    // 4. Default logo fallback (only for non-document system assets)
    const logoCandidates = [process.env.PRODUCT_LOGO_PATH, 'logo.png', 'logo.jpg', 'logo-icon.png', 'logo-full.png'].filter(Boolean);
    const candidateDirs = [
      path.resolve(process.cwd(), 'apps/api/assets'),
      path.resolve(process.cwd(), 'apps/web/public'),
      path.resolve(process.cwd(), 'assets'),
      path.resolve(__dirname, '../../assets'),
      path.resolve(__dirname, '../../../assets'),
      path.resolve(__dirname, '../../../../assets'),
    ];

    for (const dir of candidateDirs) {
      for (const file of logoCandidates) {
        const fullPath = path.resolve(dir, file as string);
        if (fs.existsSync(fullPath)) {
          const ext = path.extname(fullPath).toLowerCase();
          const mime = ext === '.png' ? 'image/png' : ext === '.svg' ? 'image/svg+xml' : 'image/jpeg';
          const fileBuf = fs.readFileSync(fullPath);
          const hash = crypto.createHash('sha256').update(fileBuf).digest('hex');
          const etag = `"${hash}"`;
          res.setHeader('ETag', etag);
          if (res.req?.headers?.['if-none-match'] === etag) {
            return res.status(304).end();
          }
          res.setHeader('Content-Type', mime);
          return res.sendFile(fullPath);
        }
      }
    }

    return res.status(404).send('Branding image not found');
  }


  /**
   * GET /settings/web-form
   * Retrieve tenant-specific web form settings
   */
  async getWebFormSettings(tenantId: string): Promise<WebFormSettingsData> {
    try {
      const record = await (this.prisma as any).webFormSettings?.findUnique({
        where: { tenantId },
      });
      if (record) {
        return {
          ...record,
          products: Array.isArray(record.products) ? record.products : JSON.parse(record.products || '[]'),
          fields: typeof record.fields === 'object' ? record.fields : JSON.parse(record.fields || '{}'),
          allowedOrigins: Array.isArray(record.allowedOrigins) ? record.allowedOrigins : JSON.parse(record.allowedOrigins || '[]'),
        };
      }
    } catch (err: any) {
      // If table doesn't exist yet, seamlessly use persistent fallback store
    }
    return getFallbackWebFormSettings(tenantId);
  }

  /**
   * PUT /settings/web-form
   * Update tenant-specific web form settings (tenant_admin or admin only)
   */
  async updateWebFormSettings(
    user: ScopedUser,
    dto: UpdateWebFormSettingsDto,
  ): Promise<WebFormSettingsData> {
    const tenantId = requireTenantId(user);
    const perms = await getEffectivePermissionsForUser(this.prisma, user);
    if (!isAdminOrSubAdminRole(user.role) && !canAccessPage(perms, 'lead_setup', 'create_edit')) {
      throw new ForbiddenException('Only Administrators are authorized to modify Web Form settings.');
    }

    const validated = validateAndSanitizeWebFormInput(dto);

    try {
      if ((this.prisma as any).webFormSettings) {
        const record = await (this.prisma as any).webFormSettings.upsert({
          where: { tenantId },
          create: {
            tenantId,
            ...createDefaultWebFormSettings(tenantId),
            ...validated,
          },
          update: validated,
        });
        saveFallbackWebFormSettings(tenantId, validated);
        return {
          ...record,
          products: Array.isArray(record.products) ? record.products : JSON.parse(record.products || '[]'),
          fields: typeof record.fields === 'object' ? record.fields : JSON.parse(record.fields || '{}'),
          allowedOrigins: Array.isArray(record.allowedOrigins) ? record.allowedOrigins : JSON.parse(record.allowedOrigins || '[]'),
        };
      }
    } catch (err: any) {
      this.logger.warn(`Prisma WebFormSettings unavailable, updating fallback store: ${err.message}`);
    }

    return saveFallbackWebFormSettings(tenantId, validated);
  }

  async getFormPresets(user: ScopedUser, moduleName?: string) {
    const tenantId = requireTenantId(user);
    const key = `tenant:${tenantId}:form_presets`;
    const record = await this.prisma.systemSetting.findUnique({ where: { key } });
    let items: any[] = [];
    if (record?.value) {
      try {
        const parsed = JSON.parse(record.value);
        if (Array.isArray(parsed)) items = parsed;
      } catch {}
    }
    if (moduleName && moduleName.trim()) {
      const cleanMod = moduleName.trim().toLowerCase();
      items = items.filter((p) => String(p.module || '').toLowerCase() === cleanMod);
    }
    return { items };
  }

  async saveFormPreset(
    user: ScopedUser,
    dto: { module: string; name: string; payload: Record<string, any> },
  ) {
    const tenantId = requireTenantId(user);
    const mod = String(dto?.module || '').trim().toLowerCase();
    const name = String(dto?.name || '').trim();
    if (!mod || !name) {
      throw new BadRequestException('Preset module and name are required.');
    }
    if (!dto?.payload || typeof dto.payload !== 'object') {
      throw new BadRequestException('Preset data payload is required.');
    }

    const key = `tenant:${tenantId}:form_presets`;
    const record = await this.prisma.systemSetting.findUnique({ where: { key } });
    let items: any[] = [];
    if (record?.value) {
      try {
        const parsed = JSON.parse(record.value);
        if (Array.isArray(parsed)) items = parsed;
      } catch {}
    }

    const existingIdx = items.findIndex(
      (p) => String(p.module || '').toLowerCase() === mod && String(p.name || '').toLowerCase() === name.toLowerCase(),
    );
    const entry = {
      id: existingIdx >= 0 ? items[existingIdx].id : crypto.randomUUID(),
      module: mod,
      name: name.slice(0, 80),
      payload: dto.payload,
      createdBy: (user as any).name || user.employeeCode || user.id,
      updatedAt: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      items[existingIdx] = entry;
    } else {
      items.unshift(entry);
    }

    // Keep up to 60 presets per tenant cleanly
    items = items.slice(0, 60);

    await this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value: JSON.stringify(items) },
      update: { value: JSON.stringify(items) },
    });

    return { item: entry };
  }

  async deleteFormPreset(user: ScopedUser, presetId: string) {
    const tenantId = requireTenantId(user);
    const key = `tenant:${tenantId}:form_presets`;
    const record = await this.prisma.systemSetting.findUnique({ where: { key } });
    let items: any[] = [];
    if (record?.value) {
      try {
        const parsed = JSON.parse(record.value);
        if (Array.isArray(parsed)) items = parsed;
      } catch {}
    }
    const next = items.filter((p) => p.id !== presetId);
    await this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value: JSON.stringify(next) },
      update: { value: JSON.stringify(next) },
    });
    return { success: true };
  }
}

