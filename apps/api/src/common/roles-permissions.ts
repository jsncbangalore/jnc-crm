/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

/**
 * Unified Canonical Roles & Permissions Architecture
 * Shared across NestJS Backend and React Frontend
 */

export const TENANT_ROLE_KEYS = [
  'administrator',
  'sub_administrator',
  'project_manager',
  'developer_lead',
  'store_inventory_manager',
  'finance_specialist',
  'accountant',
  'sales_representative',
  'developer',
] as const;

export const ALL_ROLE_KEYS = [
  'platform_super_admin',
  'platform_admin',
  ...TENANT_ROLE_KEYS,
] as const;

export type TenantRoleKey = (typeof TENANT_ROLE_KEYS)[number];
export type RoleKey = (typeof ALL_ROLE_KEYS)[number];

export type PageAction = 'view' | 'create_edit' | 'delete';

export const ALL_CANONICAL_PAGES = [
  'dashboard',
  'leads',
  'lead_setup',
  'quotations',
  'orders',
  'shipments',
  'invoices',
  'inventory',
  'suppliers',
  'bills',
  'ledger',
  'daily_activities',
  'notifications',
  'audit_logs',
  'users',
  'teams',
  'branding',
  'mail_settings',
] as const;

export type CanonicalPageKey = (typeof ALL_CANONICAL_PAGES)[number];

export const ROLE_LABELS: Record<string, string> = {
  platform_super_admin: 'Platform Super Admin',
  platform_admin: 'Platform Administrator',
  tenant_admin: 'Administrator',
  administrator: 'Administrator',
  admin: 'Administrator',
  sub_administrator: 'Sub-Administrator',
  sub_admin: 'Sub-Administrator',
  project_manager: 'Project Manager',
  developer_lead: 'Developer Lead',
  store_inventory_manager: 'Store / Inventory Manager',
  store_manager: 'Store / Inventory Manager',
  finance_specialist: 'Finance Specialist',
  finance: 'Finance Specialist',
  accountant: 'Accountant',
  sales_representative: 'Employee / Sales Representative',
  employee: 'Employee / Sales Representative',
  developer: 'Developer',
};

export const ROLE_DESCRIPTIONS: Record<string, string> = {
  platform_super_admin: 'Full platform infrastructure and tenant management.',
  platform_admin: 'Platform-level tenant oversight and operational management.',
  tenant_admin: 'Full access to all modules and operational actions with zero restrictions.',
  administrator: 'Full access to all modules and operational actions with zero restrictions.',
  admin: 'Full access to all modules and operational actions with zero restrictions.',
  sub_administrator: 'Full operational & team access across sales, finance, inventory, users, teams, branding, mail, and lead setup. Excludes security audit logs.',
  sub_admin: 'Full operational & team access across sales, finance, inventory, users, teams, branding, mail, and lead setup. Excludes security audit logs.',
  project_manager: 'Full access to leads, quotations, orders, shipments, inventory, daily activities, and notifications.',
  developer_lead: 'Full access to Lead Setup & Forms, Branding & Mail Settings, Security & Audit Logs, daily activities, and notifications.',
  store_inventory_manager: 'Full access to inventory, stock transfers, purchase bills, suppliers, shipments, orders, daily activities, and notifications.',
  store_manager: 'Full access to inventory, stock transfers, purchase bills, suppliers, shipments, orders, daily activities, and notifications.',
  finance_specialist: 'Full access to invoicing, bills, ledger, orders, quotations, suppliers, daily activities, and notifications.',
  finance: 'Full access to invoicing, bills, ledger, orders, quotations, suppliers, daily activities, and notifications.',
  accountant: 'Full access to tax invoices, purchase bills, ledger, suppliers, orders, inventory, daily activities, and notifications.',
  sales_representative: 'Full access to assigned sales pipeline: leads, quotations, orders, daily activities, and notifications.',
  employee: 'Full access to assigned sales pipeline: leads, quotations, orders, daily activities, and notifications.',
  developer: 'Full access to Lead Setup & Forms, Branding & Mail Settings, daily activities, and notifications.',
};

export const ROLE_RANKS: Record<string, number> = {
  platform_super_admin: 100,
  platform_admin: 95,
  administrator: 90,
  tenant_admin: 90,
  admin: 90,
  sub_administrator: 80,
  sub_admin: 80,
  project_manager: 70,
  developer_lead: 65,
  store_inventory_manager: 60,
  store_manager: 60,
  finance_specialist: 55,
  finance: 55,
  accountant: 50,
  sales_representative: 40,
  employee: 40,
  sales: 40,
  developer: 30,
};

export const ROLE_NORMALIZATION_MAP: Record<string, RoleKey> = {
  administrator: 'administrator',
  sub_administrator: 'sub_administrator',
  project_manager: 'project_manager',
  developer_lead: 'developer_lead',
  store_inventory_manager: 'store_inventory_manager',
  finance_specialist: 'finance_specialist',
  accountant: 'accountant',
  sales_representative: 'sales_representative',
  developer: 'developer',
  platform_super_admin: 'platform_super_admin',
  platform_admin: 'platform_admin',
  super_admin: 'platform_super_admin',
  // Backward compatibility aliases
  admin: 'administrator',
  tenant_admin: 'administrator',
  sub_admin: 'sub_administrator',
  employee: 'sales_representative',
  sales: 'sales_representative',
  store_manager: 'store_inventory_manager',
  inventory_manager: 'store_inventory_manager',
  finance: 'finance_specialist',
};

export function normalizeRole(role?: string | null): RoleKey {
  if (!role) return 'sales_representative';
  const lower = role.trim().toLowerCase();
  return ROLE_NORMALIZATION_MAP[lower] || 'sales_representative';
}

export function isTenantAdminRole(role?: string | null): boolean {
  if (!role) return false;
  const norm = normalizeRole(role);
  return norm === 'administrator' || norm === 'platform_super_admin' || norm === 'platform_admin';
}

export function isAdminOrSubAdminRole(role?: string | null): boolean {
  if (!role) return false;
  const norm = normalizeRole(role);
  return isTenantAdminRole(norm) || norm === 'sub_administrator';
}

export const MANDATORY_COMPANY_PAGES = ['notifications', 'daily_activities'] as const;

const RETIRED_PAGE_KEYS = new Set(['reports', 'settings', 'analytics', 'automation', 'custom_objects', 'lead_flow']);

export function normalizeCompanyPageKey(key: string): string {
  const clean = String(key || '').trim();
  if (clean === 'purchase_bills') return 'bills';
  return clean;
}

export function sanitizeCompanyPageKeys(keys: unknown): string[] {
  if (!Array.isArray(keys)) return [];
  const validSet = new Set<string>(ALL_CANONICAL_PAGES as readonly string[]);
  const out: string[] = [];
  for (const raw of keys) {
    const mapped = normalizeCompanyPageKey(String(raw || ''));
    if (!mapped || RETIRED_PAGE_KEYS.has(mapped)) continue;
    if (validSet.has(mapped) && !out.includes(mapped)) {
      out.push(mapped);
    }
  }
  return out;
}

const FULL_ACTIONS: PageAction[] = ['view', 'create_edit', 'delete'];

export interface RolePagePermissionMap {
  [pageKey: string]: PageAction[];
}

export const ROLE_DEFAULT_HOME_PAGE: Record<string, string> = {
  administrator: 'dashboard',
  sub_administrator: 'dashboard',
  project_manager: 'leads',
  developer_lead: 'daily_activities',
  store_inventory_manager: 'inventory',
  finance_specialist: 'invoices',
  accountant: 'invoices',
  sales_representative: 'leads',
  developer: 'daily_activities',
};

export function getDefaultHomePageForRole(role?: string | null): string {
  const norm = normalizeRole(role);
  return ROLE_DEFAULT_HOME_PAGE[norm] || 'leads';
}

/**
 * Returns default page permissions for each role according to Requirement B & C.
 * Note: Only administrator and sub_administrator have dashboard by default.
 * All other roles only have dashboard if explicitly granted by an administrator.
 */
export function getRoleDefaultPermissions(role: string): RolePagePermissionMap {
  const norm = normalizeRole(role);

  switch (norm) {
    case 'administrator':
    case 'platform_super_admin':
    case 'platform_admin': {
      const perms: RolePagePermissionMap = {};
      for (const p of ALL_CANONICAL_PAGES) {
        perms[p] = [...FULL_ACTIONS];
      }
      return perms;
    }

    case 'sub_administrator': {
      // Sub-Administrator: full operational & team access. Excludes security audit logs.
      return {
        dashboard: [...FULL_ACTIONS],
        leads: [...FULL_ACTIONS],
        lead_setup: [...FULL_ACTIONS],
        quotations: [...FULL_ACTIONS],
        orders: [...FULL_ACTIONS],
        shipments: [...FULL_ACTIONS],
        invoices: [...FULL_ACTIONS],
        inventory: [...FULL_ACTIONS],
        bills: [...FULL_ACTIONS],
        suppliers: [...FULL_ACTIONS],
        ledger: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        users: [...FULL_ACTIONS],
        teams: [...FULL_ACTIONS],
        branding: [...FULL_ACTIONS],
        mail_settings: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    case 'project_manager': {
      return {
        leads: [...FULL_ACTIONS],
        quotations: [...FULL_ACTIONS],
        orders: [...FULL_ACTIONS],
        shipments: [...FULL_ACTIONS],
        inventory: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    case 'developer_lead': {
      return {
        lead_setup: [...FULL_ACTIONS],
        branding: [...FULL_ACTIONS],
        mail_settings: [...FULL_ACTIONS],
        audit_logs: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    case 'store_inventory_manager': {
      return {
        inventory: [...FULL_ACTIONS],
        bills: [...FULL_ACTIONS],
        suppliers: [...FULL_ACTIONS],
        shipments: [...FULL_ACTIONS],
        orders: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    case 'finance_specialist': {
      return {
        invoices: [...FULL_ACTIONS],
        bills: [...FULL_ACTIONS],
        ledger: [...FULL_ACTIONS],
        orders: [...FULL_ACTIONS],
        quotations: [...FULL_ACTIONS],
        suppliers: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    case 'accountant': {
      return {
        invoices: [...FULL_ACTIONS],
        bills: [...FULL_ACTIONS],
        ledger: [...FULL_ACTIONS],
        suppliers: [...FULL_ACTIONS],
        orders: [...FULL_ACTIONS],
        inventory: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    case 'sales_representative': {
      return {
        leads: [...FULL_ACTIONS],
        quotations: [...FULL_ACTIONS],
        orders: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    case 'developer': {
      return {
        lead_setup: [...FULL_ACTIONS],
        branding: [...FULL_ACTIONS],
        mail_settings: [...FULL_ACTIONS],
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }

    default: {
      return {
        daily_activities: [...FULL_ACTIONS],
        notifications: [...FULL_ACTIONS],
      };
    }
  }
}

export interface EffectiveAccessResult {
  pages: string[];
  permissions: Record<string, PageAction[]>;
  explicitPages?: string[];
}

/**
 * Single Canonical Function to Resolve Effective Page Access
 * Rule:
 * 1. Administrator ALWAYS gets all pages and all actions. Team restrictions never apply.
 * 2. Effective access = role default, then the user/team changes.
 * 3. An empty team page list must NOT block everything; treat empty as 'use role defaults'.
 * 4. Notifications and Daily Activities are mandatory and ALWAYS allowed for every role.
 */
export function resolveEffectivePageAccess(params: {
  role?: string | null;
  userPages?: string[] | null;
  teamAllowedPages?: string[] | null;
  isPlatform?: boolean;
  /** Pages given to this one person on top of their role (an admin accepted their request) */
  extraPages?: string[] | null;
}): EffectiveAccessResult {
  const norm = normalizeRole(params.role);

  // 1. Platform Super Admin / Platform Admin
  if (params.isPlatform || norm === 'platform_super_admin' || norm === 'platform_admin') {
    const permissions: Record<string, PageAction[]> = {};
    for (const p of ALL_CANONICAL_PAGES) {
      permissions[p] = [...FULL_ACTIONS];
    }
    return {
      pages: [...ALL_CANONICAL_PAGES],
      permissions,
    };
  }

  // 2. Administrator: ALL pages, ALL actions, no restriction. Team restrictions never apply.
  if (norm === 'administrator') {
    const permissions: Record<string, PageAction[]> = {};
    for (const p of ALL_CANONICAL_PAGES) {
      permissions[p] = [...FULL_ACTIONS];
    }
    return {
      pages: [...ALL_CANONICAL_PAGES],
      permissions,
    };
  }

  // 3. Role-based Full Access: permissions come 100% from the selected Role (no page tick-boxes or team restrictions).
  const defaultPerms = getRoleDefaultPermissions(norm);
  const permissions: Record<string, PageAction[]> = {};
  for (const [pageKey, actions] of Object.entries(defaultPerms)) {
    permissions[pageKey] = actions.length > 0 ? [...FULL_ACTIONS] : [...FULL_ACTIONS];
  }

  // 4. Guarantee notifications & daily_activities are ALWAYS mandatory for every role
  if (!permissions.notifications) permissions.notifications = [...FULL_ACTIONS];
  if (!permissions.daily_activities) permissions.daily_activities = [...FULL_ACTIONS];
  // extra pages of this person: company pages only, never platform pages
  for (const raw of params.extraPages || []) {
    const key = raw === 'purchase_bills' ? 'bills' : raw;
    if ((ALL_CANONICAL_PAGES as readonly string[]).includes(key) && !key.startsWith('platform')) permissions[key] = [...FULL_ACTIONS];
  }

  const pages = Object.keys(permissions);

  return {
    pages,
    permissions,
    explicitPages: [...pages],
  };
}

/**
 * Checks whether an effective access set grants a specific action on a page.
 */
export function canAccessPage(
  effectiveAccess: EffectiveAccessResult,
  pageKey: string,
  requiredAction: PageAction = 'view',
): boolean {
  const canonical = pageKey === 'purchase_bills' ? 'bills' : pageKey;
  const actions = effectiveAccess.permissions[canonical] || effectiveAccess.permissions[pageKey];
  if (!actions || actions.length === 0) {
    return false;
  }
  return actions.includes(requiredAction);
}

/**
 * Checks whether an effective access set grants view-only access to a page.
 */
export function isViewOnlyPage(
  effectiveAccess: EffectiveAccessResult,
  pageKey: string,
): boolean {
  const canonical = pageKey === 'purchase_bills' ? 'bills' : pageKey;
  const actions = effectiveAccess.permissions[canonical] || effectiveAccess.permissions[pageKey];
  if (!actions || actions.length === 0) return false;
  return actions.length === 1 && actions[0] === 'view';
}

/**
 * Returns roles that actor can assign (strictly lower rank; only platform_super_admin can assign administrator).
 */
export function getAllowedAssignableRoles(actorRole?: string): TenantRoleKey[] {
  if (!actorRole) return [];
  const normActor = normalizeRole(actorRole);
  const actorRank = ROLE_RANKS[normActor] || 0;

  // Platform admins and Company Administrators can assign all 9 tenant roles
  if (
    normActor === 'platform_super_admin' ||
    normActor === 'platform_admin' ||
    normActor === 'administrator'
  ) {
    return [...TENANT_ROLE_KEYS];
  }

  // Other roles (e.g. sub_administrator) can only assign roles strictly below their own rank
  return TENANT_ROLE_KEYS.filter((role) => {
    const targetRank = ROLE_RANKS[role] || 0;
    return targetRank < actorRank;
  });
}
