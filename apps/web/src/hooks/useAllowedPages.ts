/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { PAGE_NEEDS, PlatformCan, accessOf, platformCan } from '../utils/platformAccess';
import { useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  COMPANY_PAGE_REGISTRY,
  PLATFORM_PAGE_REGISTRY,
  PAGE_KEY_TO_ROUTE,
  PageDefinition,
  PlatformPageDefinition,
} from '../config/page-registry';
import {
  resolveEffectivePageAccess,
  canAccessPage,
  isViewOnlyPage,
  getDefaultHomePageForRole,
} from '../config/roles-permissions';
import { isPlatformOwner } from '../utils/roles';
import { PROJECTS_ON } from '../utils/business';
import {
  LayoutDashboard,
  Users,
  ShoppingCart,
  Package,
  Truck,
  Building2,
  FileText,
  Shield,
  Bell,
  Receipt,
  ClipboardList,
  Sliders,
  Zap,
  Database,
  History,
  Mail,
  HardDriveDownload,
  BookOpen,
  MessageSquare,
  UserPlus,
  Home,
  ShieldAlert,
  LucideIcon,
  Bug,
  BarChart3,
  Bot,
} from 'lucide-react';

export const PAGE_ICON_MAP: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  leads: Users,
  lead_setup: Sliders,
  quotations: FileText,
  orders: ShoppingCart,
  shipments: Truck,
  inventory: Package,
  suppliers: Building2,
  invoices: Receipt,
  bills: Receipt,
  purchase_bills: Receipt,
  ledger: BookOpen,
  daily_activities: ClipboardList,
  notifications: Bell,
  audit_logs: History,
  users: Shield,
  teams: Users,
  branding: Building2,
  mail_settings: Mail,
  platform_companies: Building2,
  platform_errors: Bug,
  platform_admins: Shield,
  platform_backup: HardDriveDownload,
  platform_audit_logs: History,
  platform_home: Home,
  platform_checks: ShieldAlert,
  platform_signups: UserPlus,
  platform_reports: BarChart3,
  platform_automations: Bot,
  platform_feedback: MessageSquare,
};

export const PAGE_SUB_ITEMS: Record<string, { label: string; to: string; isAction?: boolean }[]> = {
  leads: [
    { label: '+ New Lead', to: '/leads?action=create', isAction: true },
    { label: 'All Leads', to: '/leads' },
    { label: 'Customers Directory', to: '/customers' },
    { label: 'My Assigned Leads', to: '/leads?filter=my' },
    { label: 'Converted Pipeline', to: '/leads?filter=converted' },
  ],
  quotations: [
    { label: '+ New Quotation', to: '/quotations?action=create', isAction: true },
    { label: 'All Quotations', to: '/quotations' },
    { label: 'Pending Approvals', to: '/quotations?filter=pending' },
  ],
  orders: [
    { label: '+ Create Order', to: '/orders?action=create', isAction: true },
    { label: 'All Orders', to: '/orders' },
    { label: 'Pending Production', to: '/orders?filter=pending' },
    { label: 'Ready for Dispatch', to: '/orders?filter=ready' },
  ],
  invoices: [
    { label: '+ Create Tax Invoice / Document', to: '/invoices?action=create', isAction: true },
    { label: 'All Invoices', to: '/invoices' },
    { label: 'Unpaid & Overdue', to: '/invoices?filter=unpaid' },
    { label: 'LUT / Export Documents', to: '/invoices?filter=lut' },
  ],
  ledger: [
    { label: 'Customer Statements', to: '/ledger?tab=customers' },
    { label: 'Supplier Statements', to: '/ledger?tab=suppliers' },
    { label: 'Customers Directory', to: '/customers' },
    { label: '+ Record Payment', to: '/ledger?action=payment', isAction: true },
  ],
  inventory: [
    { label: '+ New item', to: '/inventory?action=create', isAction: true },
    { label: 'Low stock', to: '/inventory?tab=low' },
    { label: 'Buying list', to: '/inventory?tab=buy' },
    { label: 'Purchase Bills Hub', to: '/bills' },
  ],
  bills: [
    { label: '+ Record Purchase Bill', to: '/bills?action=create', isAction: true },
    { label: 'All Bills', to: '/bills' },
  ],
  shipments: [
    { label: '+ New Dispatch', to: '/shipments?action=create', isAction: true },
    { label: 'All Dispatches', to: '/shipments' },
    { label: 'In Transit', to: '/shipments?filter=transit' },
    { label: 'Delivered', to: '/shipments?filter=delivered' },
  ],
  daily_activities: [
    ...(PROJECTS_ON ? [{ label: 'Projects', to: '/projects' }] : []),
    { label: "Today's Task Logs", to: '/daily-activities' },
    { label: 'Developer Activity Feed', to: '/daily-activities?filter=dev' },
  ],
};

export interface AllowedNavItem {
  key: string;
  label: string;
  to: string;
  icon: LucideIcon;
  group?: string;
  description?: string;
  subItems?: { label: string; to: string; isAction?: boolean }[];
}

export function useAllowedPages() {
  const { user } = useAuth();

  const isPlatform = Boolean(
    isPlatformOwner(user) || (user?.role === 'platform_super_admin' && !user?.tenantId)
  );
  /** Platform team: owner may do everything; support reads and answers */
  const isOwner = isPlatform && accessOf(user) === 'owner';
  /** May this platform team member do this? (always true outside the platform) */
  const can = (what: PlatformCan | 'owner') => !isPlatform || platformCan(user, what);
  const pageAllowed = (key: string) => !PAGE_NEEDS[key] || can(PAGE_NEEDS[key]);

  // Derive canonical effective access using the unified resolution engine (Requirement D)
  const effectiveAccess = useMemo(() => {
    if (!user) return { pages: [], permissions: {} };

    let parsedTeamPages: string[] | null = null;
    if (user.teamRef?.allowedPages) {
      try {
        const parsed = typeof user.teamRef.allowedPages === 'string'
          ? JSON.parse(user.teamRef.allowedPages || '[]')
          : user.teamRef.allowedPages;
        if (Array.isArray(parsed)) parsedTeamPages = parsed;
      } catch {}
    }

    return resolveEffectivePageAccess({
      role: user.role,
      userPages: Array.isArray(user.effectivePages) && user.effectivePages.length > 0 ? user.effectivePages : null,
      teamAllowedPages: parsedTeamPages,
      isPlatform,
      // the server's list already holds this person's extra pages (accepted requests)
      extraPages: Array.isArray(user.effectivePages) ? user.effectivePages : null,
    });
  }, [user, isPlatform]);

  const allowedKeys = effectiveAccess.pages;

  /** The person may open this page, also when the company left it out of the menu */
  const mayOpen = (key: string): boolean => {
    if (!user) return false;
    if (isPlatform) {
      return (key in PLATFORM_PAGE_REGISTRY || key.startsWith('platform')) && pageAllowed(key);
    }
    return canAccessPage(effectiveAccess, key, 'view');
  };

  /** Show this page in menus, buttons, search and links: the person may open it and the company uses it */
  const hiddenPages = useMemo<string[]>(() => (!isPlatform && user?.tenant?.hiddenPages) || [], [isPlatform, user]);
  const hasPage = (key: string): boolean => mayOpen(key) && !hiddenPages.includes(key);

  const canCreateEdit = (key: string): boolean => {
    if (!user) return false;
    if (isPlatform) return true;
    return canAccessPage(effectiveAccess, key, 'create_edit');
  };

  const canDelete = (key: string): boolean => {
    if (!user) return false;
    if (isPlatform) return true;
    return canAccessPage(effectiveAccess, key, 'delete');
  };

  const isViewOnly = (key: string): boolean => {
    if (!user) return false;
    if (isPlatform) return false;
    return isViewOnlyPage(effectiveAccess, key);
  };

  const hasAnyPage = (keys: string[]): boolean => {
    return keys.some((k) => hasPage(k));
  };

  const hasZeroPages = !isPlatform && Boolean(user) && allowedKeys.length === 0;

  // Ordered list of allowed pages according to canonical registry definition order
  const allowedPages = useMemo<(PageDefinition | PlatformPageDefinition)[]>(() => {
    if (isPlatform) {
      return Object.keys(PLATFORM_PAGE_REGISTRY).map((k) => PLATFORM_PAGE_REGISTRY[k]);
    }
    const registryKeys = Object.keys(COMPANY_PAGE_REGISTRY);
    return registryKeys
      .filter((k) => allowedKeys.includes(k))
      .map((k) => COMPANY_PAGE_REGISTRY[k]);
  }, [isPlatform, allowedKeys]);

  // Structured navigation items ready for rendering (Sidebar only shows pages user can open)
  const navItems = useMemo<AllowedNavItem[]>(() => {
    if (isPlatform) {
      return Object.keys(PLATFORM_PAGE_REGISTRY).filter((k) => pageAllowed(k)).map((k) => {
        const def = PLATFORM_PAGE_REGISTRY[k];
        return {
          key: def.key,
          label: def.label,
          to: def.frontendRoutes[0] || '/platform',
          icon: PAGE_ICON_MAP[def.key] || Building2,
          description: def.description,
        };
      });
    }

    const items: AllowedNavItem[] = [];

    for (const key of Object.keys(COMPANY_PAGE_REGISTRY)) {
      if (allowedKeys.includes(key) && !hiddenPages.includes(key)) {
        const def = COMPANY_PAGE_REGISTRY[key];
        const route = PAGE_KEY_TO_ROUTE[key] || def.frontendRoutes[0];
        if (route) {
          items.push({
            key: def.key,
            label: def.label,
            to: route,
            icon: PAGE_ICON_MAP[def.key] || LayoutDashboard,
            group: def.group,
            description: def.description,
            subItems: PAGE_SUB_ITEMS[def.key],
          });
        }
      }
    }

    return items;
    // pageAllowed only changes with the person's platform access
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlatform, user?.platformAccess, allowedKeys, hiddenPages]);

  const mobilePrimaryTabs = useMemo<AllowedNavItem[]>(() => {
    return navItems.slice(0, 4);
  }, [navItems]);

  const mobileDrawerItems = useMemo<AllowedNavItem[]>(() => {
    return navItems.slice(4);
  }, [navItems]);

  const searchableModules = useMemo(() => {
    return navItems.map((item) => ({
      key: item.key,
      label: item.label,
      to: item.to,
      subItems: item.subItems,
    }));
  }, [navItems]);

  const homePageKey = useMemo<string | null>(() => {
    if (isPlatform) return 'platform_home';
    if (!user) return null;
    if (user.homePage && hasPage(user.homePage)) return user.homePage;
    const roleDefaultHome = getDefaultHomePageForRole(user.role);
    if (roleDefaultHome && hasPage(roleDefaultHome)) return roleDefaultHome;
    const nonNotif = allowedKeys.find((k) => k !== 'notifications' && !hiddenPages.includes(k));
    return nonNotif || allowedKeys[0] || null;
  }, [isPlatform, user, allowedKeys]);

  const homePageRoute = useMemo<string>(() => {
    if (isPlatform) return '/platform/home';
    if (!user) return '/login';
    if (user.homePage && hasPage(user.homePage) && PAGE_KEY_TO_ROUTE[user.homePage]) {
      return PAGE_KEY_TO_ROUTE[user.homePage];
    }
    const roleDefaultHome = getDefaultHomePageForRole(user.role);
    if (roleDefaultHome && hasPage(roleDefaultHome) && PAGE_KEY_TO_ROUTE[roleDefaultHome]) {
      return PAGE_KEY_TO_ROUTE[roleDefaultHome];
    }
    if (allowedKeys.length > 0) {
      for (const k of Object.keys(COMPANY_PAGE_REGISTRY)) {
        if (k !== 'notifications' && hasPage(k) && PAGE_KEY_TO_ROUTE[k]) {
          return PAGE_KEY_TO_ROUTE[k];
        }
      }
      if (allowedKeys.includes('notifications') && PAGE_KEY_TO_ROUTE['notifications']) {
        return PAGE_KEY_TO_ROUTE['notifications'];
      }
      return PAGE_KEY_TO_ROUTE[allowedKeys[0]] || '/';
    }
    return '/';
  }, [isPlatform, user, allowedKeys]);

  return {
    user,
    isPlatform,
    isOwner,
    can,
    allowedKeys,
    allowedPages,
    navItems,
    mobilePrimaryTabs,
    mobileDrawerItems,
    searchableModules,
    homePageKey,
    homePageRoute,
    hasPage,
    mayOpen,
    hasAnyPage,
    canCreateEdit,
    canDelete,
    isViewOnly,
    hasZeroPages,
    effectiveAccess,
  };
}
