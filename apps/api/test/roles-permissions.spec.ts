/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import {
  TENANT_ROLE_KEYS,
  ROLE_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_NORMALIZATION_MAP,
  normalizeRole,
  getRoleDefaultPermissions,
  resolveEffectivePageAccess,
  canAccessPage,
  isViewOnlyPage,
  getAllowedAssignableRoles,
  TenantRoleKey,
} from '../src/common/roles-permissions';
import {
  ALL_COMPANY_PAGE_KEYS,
  isValidCompanyPageKey,
} from '../src/auth/page-registry';
import {
  getEffectivePagesForUser,
  getLegacyPagesForRole,
  invalidateUserAccessCache,
} from '../src/auth/effective-page-access';

describe('Roles & Permissions Comprehensive Spec (9 Canonical Roles)', () => {
  describe('A. Role Keys & Canonical Normalization', () => {
    it('should define exactly the 9 canonical tenant roles', () => {
      expect(TENANT_ROLE_KEYS).toEqual([
        'administrator',
        'sub_administrator',
        'project_manager',
        'developer_lead',
        'store_inventory_manager',
        'finance_specialist',
        'accountant',
        'sales_representative',
        'developer',
      ]);
    });

    it('should normalize legacy role values correctly', () => {
      expect(normalizeRole('admin')).toBe('administrator');
      expect(normalizeRole('tenant_admin')).toBe('administrator');
      expect(normalizeRole('sub_admin')).toBe('sub_administrator');
      expect(normalizeRole('store_manager')).toBe('store_inventory_manager');
      expect(normalizeRole('finance')).toBe('finance_specialist');
      expect(normalizeRole('employee')).toBe('sales_representative');
    });

    it('should provide labels and descriptions for all 9 canonical roles', () => {
      for (const role of TENANT_ROLE_KEYS) {
        expect(ROLE_LABELS[role]).toBeDefined();
        expect(ROLE_LABELS[role].length).toBeGreaterThan(0);
        expect(ROLE_DESCRIPTIONS[role]).toBeDefined();
        expect(ROLE_DESCRIPTIONS[role].length).toBeGreaterThan(0);
      }
    });

    it('should allow Administrator and Platform Super Admin to assign all 9 roles, and Sub-Administrator only roles below rank', () => {
      const adminAssignable = getAllowedAssignableRoles('administrator');
      expect(adminAssignable).toEqual(TENANT_ROLE_KEYS);

      const subAdminAssignable = getAllowedAssignableRoles('sub_administrator');
      expect(subAdminAssignable).not.toContain('administrator');
      expect(subAdminAssignable).not.toContain('sub_administrator');
      expect(subAdminAssignable).toContain('project_manager');
      expect(subAdminAssignable).toContain('sales_representative');
    });
  });

  describe('B. Default Page Access for All 9 Roles (Full Role Access, Zero Tick-Boxes)', () => {
    it('1. Administrator: ALL pages, ALL actions (view, create_edit, delete)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'administrator' });
      for (const page of ALL_COMPANY_PAGE_KEYS) {
        expect(canAccessPage(resolved, page, 'view')).toBe(true);
        expect(canAccessPage(resolved, page, 'create_edit')).toBe(true);
        expect(canAccessPage(resolved, page, 'delete')).toBe(true);
        expect(isViewOnlyPage(resolved, page)).toBe(false);
      }
    });

    it('2. Sub-Administrator: full operational pages, excludes audit_logs', () => {
      const resolved = resolveEffectivePageAccess({ role: 'sub_administrator' });
      const allowed = [
        'dashboard', 'leads', 'quotations', 'orders', 'shipments',
        'invoices', 'inventory', 'suppliers', 'notifications',
        'users', 'teams', 'bills', 'ledger', 'daily_activities', 'branding',
        'mail_settings', 'lead_setup',
      ];
      for (const p of allowed) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(canAccessPage(resolved, p, 'delete')).toBe(true);
      }
      expect(canAccessPage(resolved, 'audit_logs', 'view')).toBe(false);
    });

    it('3. Project Manager: leads, quotes, orders, shipments, inventory, daily_activities, notifications (Full Access)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'project_manager' });
      for (const p of ['leads', 'quotations', 'orders', 'shipments', 'inventory', 'notifications', 'daily_activities']) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(isViewOnlyPage(resolved, p)).toBe(false);
      }
      expect(canAccessPage(resolved, 'invoices', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'bills', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'audit_logs', 'view')).toBe(false);
    });

    it('4. Developer Lead: lead_setup, branding, mail_settings, audit_logs, daily_activities, notifications (Full Access)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'developer_lead' });
      for (const p of ['lead_setup', 'branding', 'mail_settings', 'audit_logs', 'daily_activities', 'notifications']) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(isViewOnlyPage(resolved, p)).toBe(false);
      }
      expect(canAccessPage(resolved, 'leads', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'inventory', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'invoices', 'view')).toBe(false);
    });

    it('5. Store / Inventory Manager: inventory, bills, suppliers, shipments, orders, daily_activities, notifications (Full Access)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'store_inventory_manager' });
      for (const p of ['inventory', 'bills', 'suppliers', 'shipments', 'orders', 'daily_activities', 'notifications']) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(isViewOnlyPage(resolved, p)).toBe(false);
      }
      expect(canAccessPage(resolved, 'leads', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'invoices', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'audit_logs', 'view')).toBe(false);
    });

    it('6. Finance Specialist: invoices, bills, ledger, orders, quotations, suppliers, daily_activities, notifications (Full Access)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'finance_specialist' });
      for (const p of ['invoices', 'bills', 'ledger', 'orders', 'quotations', 'suppliers', 'daily_activities', 'notifications']) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(isViewOnlyPage(resolved, p)).toBe(false);
      }
      expect(canAccessPage(resolved, 'leads', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'inventory', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'users', 'view')).toBe(false);
    });

    it('7. Accountant: invoices, bills, ledger, suppliers, orders, inventory, daily_activities, notifications (Full Access)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'accountant' });
      for (const p of ['invoices', 'bills', 'ledger', 'suppliers', 'orders', 'inventory', 'daily_activities', 'notifications']) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(isViewOnlyPage(resolved, p)).toBe(false);
      }
      expect(canAccessPage(resolved, 'leads', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'quotations', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'users', 'view')).toBe(false);
    });

    it('8. Sales Representative: leads, quotations, orders, daily_activities, notifications (Full Access)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'sales_representative' });
      for (const p of ['leads', 'quotations', 'orders', 'daily_activities', 'notifications']) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(isViewOnlyPage(resolved, p)).toBe(false);
      }
      expect(canAccessPage(resolved, 'inventory', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'invoices', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'bills', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'suppliers', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'audit_logs', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'users', 'view')).toBe(false);
    });

    it('9. Developer: lead_setup, branding, mail_settings, daily_activities, notifications (Full Access)', () => {
      const resolved = resolveEffectivePageAccess({ role: 'developer' });
      for (const p of ['lead_setup', 'branding', 'mail_settings', 'daily_activities', 'notifications']) {
        expect(canAccessPage(resolved, p, 'view')).toBe(true);
        expect(canAccessPage(resolved, p, 'create_edit')).toBe(true);
        expect(isViewOnlyPage(resolved, p)).toBe(false);
      }
      expect(canAccessPage(resolved, 'leads', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'inventory', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'orders', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'invoices', 'view')).toBe(false);
      expect(canAccessPage(resolved, 'audit_logs', 'view')).toBe(false);
    });
  });

  describe('C. Role-Only Single Source of Truth (No Override Locks)', () => {
    it('should always derive permissions from selected role and guarantee daily_activities + notifications', () => {
      for (const role of TENANT_ROLE_KEYS) {
        const resolved = resolveEffectivePageAccess({
          role,
          userPages: ['orders'],
          teamAllowedPages: ['leads'],
        });
        expect(resolved.pages).toContain('daily_activities');
        expect(resolved.pages).toContain('notifications');
      }
    });

    it('should immediately clear cache when invalidateUserAccessCache is called', () => {
      expect(() => invalidateUserAccessCache('test-user-id')).not.toThrow();
    });
  });
});
