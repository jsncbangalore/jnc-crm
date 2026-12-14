// One menu model for every screen size: the desktop/tablet side menu, the phone bottom bar
// + More sheet, and the Settings page. Only pages the signed-in user's role can open appear.
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard, Users, FileText, ShoppingCart, Truck, Package, Building2, Receipt, BookOpen,
  ClipboardList, FolderKanban, User, Shield, Mail, Sliders, History, Contact,
} from 'lucide-react';
import { useAllowedPages } from './useAllowedPages';
import { normalizeRole } from '../config/roles-permissions';
import { PROJECTS_ON, projectsWord } from '../utils/business';

export interface NavLinkItem {
  key: string;
  label: string;
  to: string;
  icon: LucideIcon;
  /** extra paths that also count as "this page is open" */
  match?: string[];
  description?: string;
}

export interface NavGroup {
  title: string | null; // null = no heading (Home)
  items: NavLinkItem[];
}

export interface SettingsSection extends NavLinkItem {
  /** opens a full-screen tool instead of showing inside Settings */
  fullScreen?: boolean;
}

// Company pages: one entry per page key, in menu order, with short labels
const COMPANY_GROUPS: Array<{ title: string | null; items: Array<NavLinkItem & { needs: string[] }> }> = [
  { title: null, items: [{ key: 'dashboard', label: 'Home', to: '/dashboard', icon: LayoutDashboard, needs: ['dashboard'] }] },
  {
    title: 'Sales',
    items: [
      { key: 'leads', label: 'Leads', to: '/leads', icon: Users, needs: ['leads'] },
      { key: 'quotations', label: 'Quotations', to: '/quotations', icon: FileText, needs: ['quotations'] },
      { key: 'customers', label: 'Customers', to: '/customers', icon: Contact, needs: ['ledger', 'leads', 'invoices', 'quotations', 'orders'] },
    ],
  },
  {
    title: 'Operations',
    items: [
      { key: 'orders', label: 'Orders', to: '/orders', icon: ShoppingCart, needs: ['orders'] },
      { key: 'shipments', label: 'Shipments', to: '/shipments', icon: Truck, needs: ['shipments'] },
      { key: 'inventory', label: 'Inventory', to: '/inventory', icon: Package, needs: ['inventory'] },
      { key: 'suppliers', label: 'Suppliers', to: '/suppliers', icon: Building2, needs: ['suppliers'] },
    ],
  },
  {
    title: 'Finance',
    items: [
      { key: 'invoices', label: 'Invoices', to: '/invoices', icon: Receipt, needs: ['invoices'] },
      { key: 'bills', label: 'Bills', to: '/bills', icon: Receipt, needs: ['bills'] },
      { key: 'ledger', label: 'Ledger', to: '/ledger', icon: BookOpen, needs: ['ledger'] },
    ],
  },
  {
    title: 'Work',
    items: [
      { key: 'projects', label: 'Projects', to: '/projects', icon: FolderKanban, needs: ['daily_activities'] },
      { key: 'daily_activities', label: 'Daily Activities', to: '/daily-activities', icon: ClipboardList, needs: ['daily_activities'] },
    ],
  },
];

// Which pages each role uses most: they go on the phone's bottom bar (after Home)
const PHONE_PRIORITY: Record<string, string[]> = {
  sales_representative: ['leads', 'quotations', 'orders', 'customers'],
  store_inventory_manager: ['inventory', 'bills', 'suppliers', 'shipments'],
  accountant: ['invoices', 'ledger', 'bills', 'customers'],
  finance_specialist: ['invoices', 'ledger', 'bills', 'customers'],
  developer: ['daily_activities', 'inventory'],
  developer_lead: ['daily_activities', 'inventory'],
  project_manager: ['projects', 'daily_activities', 'leads', 'orders'],
};
const DEFAULT_PHONE_PRIORITY = ['leads', 'quotations', 'orders', 'invoices', 'inventory', 'daily_activities'];

/** Paths that are shown inside the Settings page */
export const SETTINGS_PATHS = ['/settings', '/account', '/users', '/settings/branding', '/settings/mail', '/audit-logs'];

/** The CRM page that was open before Settings: "Back to CRM" returns there */
export const BEFORE_SETTINGS_KEY = 'crm_before_settings';

const isActivePath = (pathname: string, item: NavLinkItem) =>
  [item.to, ...(item.match || [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));

export function useNavModel() {
  const { user, isPlatform, navItems, hasPage, hasAnyPage } = useAllowedPages();
  const { pathname } = useLocation();
  const role = normalizeRole(user?.role);

  const groups = useMemo<NavGroup[]>(() => {
    if (isPlatform) {
      return [{ title: 'Platform', items: navItems.map((n) => ({ key: n.key, label: n.label, to: n.to, icon: n.icon })) }];
    }
    return COMPANY_GROUPS.map((g) => ({
      title: g.title,
      items: g.items
        .filter((i) => (PROJECTS_ON || i.key !== 'projects') && hasAnyPage(i.needs))
        .map(({ needs: _needs, ...rest }) => (rest.key === 'projects' ? { ...rest, label: projectsWord(user?.tenant?.businessTypes) } : rest)),
    })).filter((g) => g.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlatform, navItems, user]);

  const allItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const settingsSections = useMemo<SettingsSection[]>(() => {
    const list: Array<SettingsSection & { show: boolean }> = [
      { key: 'account', label: 'My account', description: 'Your profile, password and 2-step sign-in', to: '/account', icon: User, show: true },
      { key: 'users', label: 'Users & teams', description: 'People, roles and page access', to: '/users', icon: Shield, show: !isPlatform && hasAnyPage(['users', 'teams']) },
      { key: 'branding', label: 'Company, GST & bank', description: 'Logo, address, GST and bank details on documents', to: '/settings/branding', icon: Building2, show: !isPlatform && hasPage('branding') },
      { key: 'mail', label: 'Mail accounts', description: 'Email accounts used to send documents', to: '/settings/mail', icon: Mail, show: !isPlatform && hasPage('mail_settings') },
      { key: 'lead_setup', label: 'Lead setup & forms', description: 'Lead stages, sources and web forms (opens full screen)', to: '/start-setup', icon: Sliders, show: !isPlatform && hasPage('lead_setup'), fullScreen: true },
      { key: 'audit', label: 'Audit & security logs', description: 'Who did what, and sign-in history', to: '/audit-logs', icon: History, show: !isPlatform && hasPage('audit_logs') },
    ];
    return list.filter((s) => s.show).map(({ show: _show, ...rest }) => rest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlatform, user]);

  /** Phone bottom bar: Home (if allowed) + the role's most used pages, 4 in total */
  const phoneBar = useMemo<NavLinkItem[]>(() => {
    const byKey = new Map(allItems.map((i) => [i.key, i]));
    const out: NavLinkItem[] = [];
    const home = byKey.get('dashboard');
    if (home) out.push(home);
    for (const key of [...(PHONE_PRIORITY[role] || []), ...DEFAULT_PHONE_PRIORITY, ...allItems.map((i) => i.key)]) {
      if (out.length >= 4) break;
      const item = byKey.get(key);
      if (item && !out.includes(item)) out.push(item);
    }
    return out;
  }, [allItems, role]);

  const inSettings = SETTINGS_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const current =
    allItems.find((i) => isActivePath(pathname, i)) ||
    (inSettings ? settingsSections.find((s) => isActivePath(pathname, s)) : undefined);
  const pageTitle = inSettings ? 'Settings' : current?.label || (pathname.startsWith('/notifications') ? 'Notifications' : '');

  return { groups, allItems, settingsSections, phoneBar, inSettings, current, pageTitle, isActive: (i: NavLinkItem) => isActivePath(pathname, i) };
}

/** true when the screen is at least `minWidth` px wide (updates on resize) */
export function useMinWidth(minWidth: number) {
  const query = `(min-width: ${minWidth}px)`;
  const [ok, setOk] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(query).matches : true));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setOk(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return ok;
}
