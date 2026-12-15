/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

const PDFDocument = require('pdfkit');
import * as fs from 'fs';
import * as path from 'path';
import { drawInvoice } from './invoice-drawing';
import { BRAND_CONFIG } from '../common/brand';

export interface PdfDocumentOptions {
  templateType?: string;
  copyLabel?: string; // 'original' | 'duplicate' | 'triplicate' | 'all_three' | custom string
  paperSize?: 'A4' | 'A5';
  /** False leaves out logo, name and address and keeps 30 mm free, for paper with a printed head */
  letterhead?: boolean;
  monochrome?: boolean;
  companyProfile?: {
    companyName?: string;
    tradeName?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    gstin?: string;
    pan?: string;
    phone?: string;
    email?: string;
    website?: string;
    bankName?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    bankBranch?: string;
    bankAccountHolder?: string;
    lutBondNo?: string;
    lutValidity?: string;
    logoUrl?: string | null;
  };
  signatorySettings?: {
    companyName?: string;
    signatoryName?: string;
    signatoryDesignation?: string;
    signatureImage?: string | null;
    stampImage?: string | null;
  };
}

/**
 * Format number into Indian currency representation with 2 decimals
 */
export function formatIndianCurrency(num: number | string | undefined | null): string {
  const n = Number(num || 0);
  if (isNaN(n)) return '0.00';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Format quantity with up to 2 decimal places, trimming trailing zeros
 */
export function formatQuantity(qty: number | string | undefined | null): string {
  const n = Number(qty || 0);
  if (isNaN(n)) return '1';
  return n.toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  });
}

/**
 * Clean unit name (e.g. Nos, Kg, Pcs) instead of raw IDs or numeric codes
 */
export function formatUnitName(unit: string | undefined | null): string {
  if (!unit) return 'Nos';
  const u = String(unit).trim().toLowerCase();
  if (u === 'nos' || u === "no's" || u === 'no' || u === 'numbers') return 'Nos';
  if (u === 'kg' || u === 'kgs' || u === 'kilogram') return 'Kg';
  if (u === 'pcs' || u === 'pieces' || u === 'pc') return 'Pcs';
  if (u === 'mtr' || u === 'meter' || u === 'meters') return 'Mtr';
  if (u === 'box' || u === 'boxes') return 'Box';
  if (u === 'set' || u === 'sets') return 'Set';
  if (u === 'sqft' || u === 'sq.ft') return 'Sq.Ft';
  if (u === 'hour' || u === 'hrs') return 'Hrs';
  // Capitalize first letter of custom unit
  return unit.charAt(0).toUpperCase() + unit.slice(1);
}

/**
 * Resolve disk path for embedded Noto Sans fonts
 */
export function resolveFontPaths(): { regular: string | null; bold: string | null } {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts'),
    path.resolve(process.cwd(), 'apps/api/assets/fonts'),
    path.resolve(process.cwd(), 'assets/fonts'),
    path.resolve(__dirname, '../../../assets/fonts'),
  ];

  for (const dir of candidates) {
    const reg = path.join(dir, 'NotoSans-Regular.ttf');
    const bld = path.join(dir, 'NotoSans-Bold.ttf');
    if (fs.existsSync(reg) && fs.existsSync(bld)) {
      return { regular: reg, bold: bld };
    }
  }
  return { regular: null, bold: null };
}

export const COPY_NAMES = { original: 'Original for Recipient', duplicate: 'Duplicate for Transporter', triplicate: 'Triplicate for Supplier', extra: 'Extra / Office Copy' };

/** Which copies to make. A list joined with | gives one copy for each name in it. */
export function copiesOf(label?: string): string[] {
  const asked = (label || '').split('|').map((x) => x.trim()).filter(Boolean).slice(0, 30);
  if (asked.length > 1) return asked.map((x) => x.slice(0, 60));
  const one = asked[0] || '';
  const key = one.toLowerCase();
  if (key === 'all_three') return [COPY_NAMES.original, COPY_NAMES.duplicate, COPY_NAMES.triplicate];
  if (['original', 'duplicate', 'triplicate', 'extra'].includes(key)) return [COPY_NAMES[key as keyof typeof COPY_NAMES]];
  return [one.slice(0, 60)];
}
/** The name of the first copy when nobody chose one */
const FIRST_COPY: Record<string, string> = { delivery_challan: 'Original for Consignee', proforma_invoice: 'Customer Copy', purchase_order: 'Original for Supplier' };

/** A picture the PDF can hold: PNG or JPG. WebP and others are changed, and colours are taken out when asked. */
async function picture(src: any, grey: boolean, fromDisk = false): Promise<Buffer | null> {
  try {
    let data: Buffer | null = null;
    if (Buffer.isBuffer(src)) data = src;
    else if (typeof src === 'string' && src.startsWith('data:image/')) data = Buffer.from(src.split(',')[1] || '', 'base64');
    else if (fromDisk && typeof src === 'string' && src && fs.existsSync(src)) data = fs.readFileSync(src);
    if (!data?.length) return null;
    const plain = (data[0] === 0x89 && data[1] === 0x50) || (data[0] === 0xff && data[1] === 0xd8);
    const webp = data.length > 12 && data.toString('latin1', 8, 12) === 'WEBP';
    if (!plain && !webp) return null;
    if (plain && !grey) return data;
    const sharp = require('sharp');
    const image = sharp(data).resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true });
    return await (grey ? image.grayscale() : image).png().toBuffer();
  } catch {
    return null;
  }
}

function findLogo(invoice: any, profile: any): any {
  let resolvedLogo: any = (profile as any)?.logoBuffer || null;
  const candidateLogo = (profile as any)?.logoBase64 || profile.logoUrl;
  const tenantId = (profile as any)?.tenantId || (invoice as any)?.tenantId;

  if (!resolvedLogo && tenantId) {
    const exts = ['png', 'jpg', 'jpeg'];
    const candidateDirs = [
      path.resolve(process.cwd(), 'uploads/branding'),
      path.resolve(process.cwd(), '../../uploads/branding'),
      path.resolve(process.cwd(), '../uploads/branding'),
    ];
    for (const dir of candidateDirs) {
      for (const ext of exts) {
        const diskPath = path.join(dir, `${tenantId}_logo.${ext}`);
        if (fs.existsSync(diskPath)) {
          try {
            const stat = fs.statSync(diskPath);
            if (stat.size > 150) {
              resolvedLogo = diskPath;
              break;
            }
          } catch {}
        }
      }
      if (resolvedLogo) break;
    }
  }

  const isProductLogoCandidate =
    typeof candidateLogo === 'string' &&
    (candidateLogo === '/logo.png' ||
      candidateLogo === 'logo.png' ||
      candidateLogo.endsWith('/logo.png') ||
      candidateLogo.includes('Syntra') ||
      candidateLogo.includes('default-logo'));

  if (!resolvedLogo && candidateLogo && !isProductLogoCandidate) {
    if (typeof candidateLogo === 'string' && candidateLogo.startsWith('data:image/')) {
      try {
        const b64 = candidateLogo.split(',')[1];
        if (b64) resolvedLogo = Buffer.from(b64, 'base64');
      } catch {}
    } else if (typeof candidateLogo === 'string') {
      if (fs.existsSync(candidateLogo)) {
        resolvedLogo = candidateLogo;
      } else {
        const relPath = path.resolve(process.cwd(), candidateLogo);
        const isProductAsset = relPath.toLowerCase().includes('assets') || relPath.endsWith('logo.png');
        if (!isProductAsset && fs.existsSync(relPath)) {
          resolvedLogo = relPath;
        }
      }
    }
  }
  return resolvedLogo;
}

/** The document as a PDF: the same design as on the screen */
export async function generateInvoicePdfBuffer(invoice: any, options?: PdfDocumentOptions): Promise<Buffer> {
  const profile: any = options?.companyProfile || invoice.companyProfile || {};
  const signatory: any = options?.signatorySettings || invoice.signatorySettings || {};
  const company = { ...profile, companyName: profile.companyName || BRAND_CONFIG.displayName };
  if (!company.bankDetails) {
    company.bankDetails = { bankName: profile.bankName, accountNumber: profile.bankAccountNumber, ifscCode: profile.bankIfsc, branch: profile.bankBranch, accountHolderName: profile.bankAccountHolder };
  }
  const docType = options?.templateType || invoice.docType || 'tax_invoice';
  const grey = Boolean(options?.monochrome);
  const head = options?.letterhead !== false;
  const [logo, stamp, signature] = await Promise.all([head ? picture(findLogo(invoice, profile), grey, true) : null, picture(signatory.stampImage, grey), picture(signatory.signatureImage, grey)]);

  return new Promise((resolve, reject) => {
    try {
      const a5 = options?.paperSize === 'A5';
      const doc = new PDFDocument({ size: a5 ? 'A5' : 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 }, bufferPages: true, info: { Title: String(invoice.invoiceNumber || 'Document'), Author: company.companyName } });
      const parts: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => parts.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(parts)));
      doc.on('error', reject);
      const copies = copiesOf(options?.copyLabel).map((c) => c || FIRST_COPY[docType] || COPY_NAMES.original);
      drawInvoice(doc, invoice, { docType, copies, a5, head, company, signatory, pictures: { logo, stamp, signature } });
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
