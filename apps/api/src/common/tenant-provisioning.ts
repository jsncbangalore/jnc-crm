/**
 * Shared company (tenant) provisioning.
 *
 * Used by the platform owner's "Create company" screen and by public self sign-up,
 * so both create the same records: the company, its first administrator and the
 * default main warehouse.
 */
import { Prisma } from '@prisma/client';

export const TRIAL_DAYS = 7;

export interface ProvisionTenantInput {
  code: string; // already trimmed + upper-case
  slug: string;
  name: string;
  planTier?: string;
  maxUsers?: number;
  phone?: string | null;
  email: string; // already lower-case
  address?: string | null;
  city?: string | null;
  state?: string | null;
  gstin?: string | null;
  adminName: string;
  passwordHash: string;
  mustResetPassword: boolean;
  trialEndsAt?: Date | null;
  signupSource?: string;
  termsAcceptedAt?: Date | null;
  businessTypes?: string[];
}

/** What a company can do; more than one is fine */
export const BUSINESS_TYPES = ['products', 'it', 'marketing'];
/** Menu pages that only matter to companies that handle goods. Hiding one never blocks or deletes anything. */
export const HIDEABLE_PAGES = ['orders', 'shipments', 'inventory', 'suppliers'];
export const pagesHiddenFor = (types: string[]) => (types.length && !types.includes('products') ? HIDEABLE_PAGES : []);

/** "+91 9876543210" for a 10+ digit Indian number, the trimmed input otherwise, null when empty. */
export function formatIndianPhone(raw?: string | null): string | null {
  const clean = raw && raw.trim() ? raw.trim() : null;
  if (!clean) return null;
  const digits = clean.replace(/\D/g, '');
  return digits.length >= 10 ? `+91 ${digits.slice(-10)}` : clean;
}

/** Slug from a company code: letters, digits and dashes only. */
export function slugFromCode(code: string): string {
  return code.trim().toLowerCase().replace(/[^a-z0-9-]/gi, '-');
}

/** Creates the tenant, its first administrator and the main warehouse inside the given transaction. */
export async function provisionTenantRecords(tx: Prisma.TransactionClient, input: ProvisionTenantInput) {
  const tenant = await tx.tenant.create({
    data: {
      code: input.code,
      name: input.name.trim(),
      slug: input.slug,
      status: 'active',
      planTier: input.planTier || 'standard',
      maxUsers: input.maxUsers || 10,
      phone: input.phone ?? null,
      email: input.email,
      address: input.address || null,
      city: input.city || null,
      state: input.state || 'Karnataka',
      gstin: input.gstin || null,
      invoicePrefix: input.code,
      trialEndsAt: input.trialEndsAt ?? null,
      signupSource: input.signupSource || 'platform',
      termsAcceptedAt: input.termsAcceptedAt ?? null,
      businessTypes: input.businessTypes || [],
      hiddenPages: pagesHiddenFor(input.businessTypes || []),
    },
  });

  const adminUser = await tx.user.create({
    data: {
      tenantId: tenant.id,
      employeeCode: `${input.code}-SA-001`,
      name: input.adminName.trim(),
      email: input.email,
      phone: input.phone ?? null,
      passwordHash: input.passwordHash,
      role: 'tenant_admin',
      isActive: true,
      mustResetPassword: input.mustResetPassword,
    },
  });

  await tx.warehouse.create({
    data: {
      tenantId: tenant.id,
      code: `${input.code}-WH-MAIN`,
      name: `${input.name.trim()} Main Warehouse`,
      city: input.city || '',
      isActive: true,
    },
  });

  return { tenant, adminUser };
}

/** True when the company is on a trial whose end date has passed. */
export function isTrialExpired(tenant?: { trialEndsAt?: Date | string | null } | null, now = new Date()): boolean {
  if (!tenant || !tenant.trialEndsAt) return false;
  return new Date(tenant.trialEndsAt).getTime() <= now.getTime();
}

/** Readable date for messages, e.g. "18 Dec 2026". */
export function formatTrialDate(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
