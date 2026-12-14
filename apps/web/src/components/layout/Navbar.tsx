/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useBranding } from '../../contexts/BrandingContext';
import {
  ArrowLeft,
  LayoutDashboard, Users, ShoppingCart, Package, Truck, LogOut,
  FileText, Bell, ShieldCheck, X,
  Receipt, Sun, Moon, ClipboardList, Search, Plus,
  Sparkles, UserPlus, Sliders, User, Mail, Database, BookOpen,
  ArrowRight, BarChart3,
} from 'lucide-react';
import CreateLeadModal from '../leads/CreateLeadModal';
import CreateQuotationModal from '../quotations/CreateQuotationModal';
import DropdownPortal from '../common/DropdownPortal';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { PROJECTS_ON } from '../../utils/business';
import { canSeeWork } from '../../pages/daily/dailyHelpers';
import { BEFORE_SETTINGS_KEY, useNavModel } from '../../hooks/useNavModel';
import { LAYERS } from '../../constants/layers';
import BrandLogo from '../common/BrandLogo';
import { PRODUCT_NAME } from '../../config/brand';
import { leadsApi, quotationsApi, invoicesApi, ordersApi, companiesApi, activitiesApi, inventoryApi, suppliersApi, usersApi } from '../../services/api';


export default function Navbar() {
  const { logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { branding } = useBranding();
  const navigate = useNavigate();
  const location = useLocation();

  const {
    user,
    isPlatform,
    navItems,
    searchableModules,
    hasPage,
    hasAnyPage,
    homePageRoute,
  } = useAllowedPages();

  const isPlatformOwner = isPlatform;
  const { pageTitle, inSettings } = useNavModel();

  // Dropdown states
  const [profileOpen, setProfileOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [quickLeadModalOpen, setQuickLeadModalOpen] = useState(false);
  const [quickQuoteModalOpen, setQuickQuoteModalOpen] = useState(false);

  // Trigger element refs for Portaled Dropdowns
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const quickCreateTriggerRef = useRef<HTMLButtonElement>(null);

  // Global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);


  // Quick actions visibility
  const hasQuickCreate = hasAnyPage(['invoices', 'leads', 'orders', 'quotations', 'inventory', 'users']);

  // Dynamic search placeholder
  const searchPlaceholder = useMemo(() => {
    const candidateModules = [
      { key: 'leads', name: 'Leads' },
      { key: 'quotations', name: 'Quotations' },
      { key: 'orders', name: 'Orders' },
      { key: 'invoices', name: 'Invoices' },
      { key: 'inventory', name: 'Items' },
      { key: 'shipments', name: 'Shipments' },
      { key: 'bills', name: 'Bills' },
      { key: 'suppliers', name: 'Suppliers' },
      { key: 'users', name: 'Users' },
      { key: 'daily_activities', name: 'Projects' },
    ];

    const grantedNames: string[] = [];
    const seenWords = new Set<string>();

    for (const mod of candidateModules) {
      if (hasPage(mod.key)) {
        const word = mod.name.trim();
        const lower = word.toLowerCase();
        if (!seenWords.has(lower)) {
          seenWords.add(lower);
          grantedNames.push(word);
        }
      }
    }

    if (grantedNames.length === 0) {
      return 'Search... (Ctrl+K)';
    }

    const firstThree = grantedNames.slice(0, 3);
    return `Search ${firstThree.join(', ')}... (Ctrl+K)`;
  }, [hasPage]);


  // Keyboard shortcut Ctrl+K / Cmd+K for global search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      }
      if (e.key === 'Escape') {
        setSearchFocused(false);
        setMobileSearchOpen(false);
        setQuickCreateOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close dropdowns on route change
  useEffect(() => {
    setProfileOpen(false);
    setQuickCreateOpen(false);
    setMobileSearchOpen(false);
    setSearchFocused(false);
    setSearchQuery('');
  }, [location.pathname, location.search]);

  const handleLogout = () => {
    setProfileOpen(false);
    logout();
    navigate('/login');
  };

  const handleQuickNav = useCallback((to: string) => {
    setQuickCreateOpen(false);
    const sep = to.includes('?') ? '&' : '?';
    navigate(`${to}${sep}_t=${Date.now()}`);
  }, [navigate]);

  // Filter searchable items strictly from granted modules
  const searchResults = useMemo(() => {
    return searchableModules
      .flatMap((tab) => {
        const items = [{ title: tab.label, to: tab.to, category: 'Page' }];
        if (tab.subItems) {
          tab.subItems.forEach((sub) => {
            items.push({ title: `${tab.label} > ${sub.label}`, to: sub.to, category: 'Action' });
          });
        }
        return items;
      })
      .filter((item) =>
        searchQuery ? item.title.toLowerCase().includes(searchQuery.toLowerCase().trim()) : true
      );
  }, [searchableModules, searchQuery]);

  // BUG-08: search actual records (not just page names) — debounced, only in modules the user can open
  const [recordResults, setRecordResults] = useState<Array<{ title: string; to: string; category: string }>>([]);
  const [recordSearching, setRecordSearching] = useState(false);
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setRecordResults([]);
      setRecordSearching(false);
      return;
    }
    let alive = true;
    setRecordSearching(true);
    const timer = setTimeout(async () => {
      const pick = (res: any): any[] => {
        const d = res?.data;
        if (Array.isArray(d)) return d;
        if (Array.isArray(d?.data)) return d.data;
        if (Array.isArray(d?.items)) return d.items;
        return [];
      };
      const link = (path: string, term: string) => `${path}?search=${encodeURIComponent(term)}`;
      const jobs: Array<Promise<Array<{ title: string; to: string; category: string }>>> = [];
      const params = { search: q, limit: 5, page: 1 };
      if (hasPage('leads')) {
        jobs.push(leadsApi.list(params).then((r) => pick(r).slice(0, 5).map((l: any) => ({
          title: `${l.leadNumber || ''} ${l.customerName || ''}${l.companyName ? ` · ${l.companyName}` : ''}`.trim(),
          to: link('/leads', l.leadNumber || l.customerName || q),
          category: 'Lead',
        }))));
      }
      if (hasPage('quotations')) {
        jobs.push(quotationsApi.list(params).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: `${x.quoteNumber || ''} ${x.customerName || ''}`.trim(),
          to: link('/quotations', x.quoteNumber || q),
          category: 'Quotation',
        }))));
      }
      if (hasPage('invoices')) {
        jobs.push(invoicesApi.list(params).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: `${x.invoiceNumber || ''} ${x.customerName || ''}`.trim(),
          to: link('/invoices', x.invoiceNumber || q),
          category: 'Invoice',
        }))));
      }
      if (hasPage('orders')) {
        jobs.push(ordersApi.list(params).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: `${x.orderNumber || ''} ${x.customerName || ''}`.trim(),
          to: link('/orders', x.orderNumber || q),
          category: 'Order',
        }))));
      }
      if (hasAnyPage(['ledger', 'leads'])) {
        jobs.push(companiesApi.list({ search: q }).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: x.name,
          to: link('/customers', x.name || q),
          category: 'Customer',
        }))));
      }
      if (hasPage('inventory')) {
        jobs.push(inventoryApi.getSkus(q).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: `${x.skuCode || ''} ${x.name || ''}`.trim(),
          to: link('/inventory', x.skuCode || x.name || q),
          category: 'Item',
        }))));
      }
      if (hasPage('shipments')) {
        jobs.push(ordersApi.listShipments(params).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: [x.shipmentNumber, x.trackingNumber, x.courierName, x.order?.customerName].filter(Boolean).join(' · '),
          to: link('/shipments', x.shipmentNumber || x.trackingNumber || q),
          category: 'Shipment',
        }))));
      }
      if (hasPage('bills')) {
        jobs.push(inventoryApi.getPurchaseBills(params).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: [x.invoiceNumber, x.vendorName || x.supplier?.name].filter(Boolean).join(' · '),
          to: link('/bills', x.invoiceNumber || q),
          category: 'Bill',
        }))));
      }
      if (hasPage('suppliers')) {
        jobs.push(suppliersApi.list(params).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: [x.name, x.contactPerson, x.gstin].filter(Boolean).join(' · '),
          to: link('/suppliers', x.name || q),
          category: 'Supplier',
        }))));
      }
      if (hasPage('users')) {
        jobs.push(usersApi.list({ search: q }).then((r) => pick(r).slice(0, 5).map((x: any) => ({
          title: `${x.name || x.email}${x.employeeCode ? ` · ${x.employeeCode}` : ''}`,
          to: link('/users', x.email || x.name || q),
          category: 'User',
        }))));
      }
      if (hasPage('daily_activities')) {
        // Daily Activities: match project names and assigned team members (the list endpoint is small, filter here)
        const needle = q.toLowerCase();
        jobs.push(activitiesApi.listProjects().then((r) => {
          const projects: any[] = Array.isArray(r?.data) ? r.data : pick(r);
          const out: Array<{ title: string; to: string; category: string }> = [];
          const seenMembers = new Set<string>();
          for (const p of projects) {
            if (String(p?.name || '').toLowerCase().includes(needle)) {
              out.push({ title: p.name, to: PROJECTS_ON ? `/projects/${encodeURIComponent(p.id)}` : `/daily-activities?project=${encodeURIComponent(p.id)}`, category: 'Project' });
            }
            for (const a of p?.assignments || []) {
              const u = a?.user;
              if (!u || seenMembers.has(u.id) || !canSeeWork(user, u)) continue;
              const hay = `${u.name || ''} ${u.email || ''} ${u.employeeCode || ''}`.toLowerCase();
              if (hay.includes(needle)) {
                seenMembers.add(u.id);
                out.push({ title: `${u.name || u.email}${u.employeeCode ? ` · ${u.employeeCode}` : ''}`, to: `/daily-activities?person=${encodeURIComponent(u.id)}`, category: 'Team member' });
              }
            }
          }
          return out.slice(0, 8);
        }));
      }
      const settled = await Promise.allSettled(jobs);
      if (!alive) return;
      setRecordResults(settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : [])));
      setRecordSearching(false);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // hasPage/hasAnyPage are recreated each render; only the query should re-trigger the search
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  const combinedResults = useMemo(() => [...searchResults, ...recordResults], [searchResults, recordResults]);

  // What this role's search actually covers — shown when nothing matches, so a restricted user
  // knows the search only looks inside pages they have access to.
  const searchScopeLabel = useMemo(() => {
    const areas: string[] = [];
    if (hasPage('leads')) areas.push('Leads');
    if (hasPage('quotations')) areas.push('Quotations');
    if (hasPage('orders')) areas.push('Orders');
    if (hasPage('invoices')) areas.push('Invoices');
    if (hasAnyPage(['ledger', 'leads'])) areas.push('Customers');
    if (hasPage('inventory')) areas.push('Items');
    if (hasPage('shipments')) areas.push('Shipments');
    if (hasPage('bills')) areas.push('Bills');
    if (hasPage('suppliers')) areas.push('Suppliers');
    if (hasPage('users')) areas.push('Users');
    if (hasPage('daily_activities')) areas.push('Projects & team members');
    areas.push('page names');
    return areas.join(', ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Generic key listener for trigger buttons to open dropdowns on Enter / Space / ArrowDown
  const makeTriggerKeyDown = (
    isOpen: boolean,
    setOpen: (v: boolean) => void
  ) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
    }
  };

  return (
    <header
      className="sticky top-0 w-full flex flex-col bg-white dark:bg-[#181B26] border-b border-slate-200 dark:border-[#2A3042] transition-colors duration-150"
      style={{ zIndex: LAYERS.HEADER }}
    >
      {/* ═══════════════════════════════════════════════════════════════════════
          TIER 1: UTILITY / WORKSPACE TOP BAR
          ═══════════════════════════════════════════════════════════════════════ */}
      <div className="relative h-14 px-3 sm:px-4 md:px-5 flex items-center justify-between gap-2 sm:gap-4">
        
        {/* Left: phone shows the logo + page title; tablet/desktop show the page title (the logo is in the side menu) */}
        <div className={`flex items-center gap-2.5 min-w-0 shrink ${inSettings ? 'md:shrink-0' : 'md:w-48 lg:w-56'}`}>
          <NavLink
            to={isPlatformOwner ? '/platform/companies' : (hasPage('dashboard') ? '/dashboard' : homePageRoute)}
            className="md:hidden shrink-0"
            aria-label={`${PRODUCT_NAME} home`}
          >
            <BrandLogo size={30} variant="icon" />
          </NavLink>
          {inSettings && (
            <button
              type="button"
              onClick={() => {
                let to = '';
                try { to = sessionStorage.getItem(BEFORE_SETTINGS_KEY) || ''; } catch { /* ignore */ }
                navigate(to || (isPlatformOwner ? '/platform/companies' : hasPage('dashboard') ? '/dashboard' : homePageRoute));
              }}
              className="hidden md:inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-700 hover:bg-slate-100 dark:border-[#2A3042] dark:text-slate-200 dark:hover:bg-white/5"
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back to CRM
            </button>
          )}
          <h1 className="text-[15px] md:text-base font-black text-slate-900 dark:text-white tracking-tight truncate" data-testid="page-title">
            {pageTitle || PRODUCT_NAME}
          </h1>
        </div>

        {/* Center: Global Search Bar */}
        {!isPlatformOwner ? (
          <div
            className={`${mobileSearchOpen ? 'absolute left-0 right-0 top-full px-3 py-2 bg-white dark:bg-[#181B26] border-b border-slate-200 dark:border-[#2A3042] shadow-lg' : 'hidden'} md:static md:block md:p-0 md:bg-transparent md:border-0 md:shadow-none md:flex-1 max-w-xl`}
          >
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                placeholder={searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                autoFocus={mobileSearchOpen}
                className="w-full h-10 md:h-9 pl-8 pr-16 rounded-lg bg-white dark:bg-[#1E2230] border border-slate-300/80 dark:border-[#2A3042] text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-crm-blue focus:ring-1 focus:ring-crm-blue shadow-2xs transition-all"
              />
              <kbd className="hidden md:block absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-400 bg-slate-100 dark:bg-black/30 border border-slate-200 dark:border-white/10 rounded">
                Ctrl K
              </kbd>
            </div>

            {/* Search Dropdown / Command Palette */}
            <AnimatePresence>
              {searchFocused && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  style={{ zIndex: LAYERS.DROPDOWN }}
                  className="absolute top-12 md:top-11 left-3 right-3 md:left-0 md:right-0 rounded-xl bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] shadow-xl p-2 overflow-hidden"
                >
                  <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider px-2 py-1">
                    {searchQuery ? `Matching Results for "${searchQuery}"` : 'Quick Jump / Navigation'}
                  </div>
                  <div className="space-y-0.5 mt-1 max-h-[60vh] md:max-h-72 overflow-y-auto">
                    {combinedResults.map((res, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          navigate(res.to);
                          setSearchFocused(false);
                          setMobileSearchOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-crm-blue/10 hover:text-crm-blue dark:hover:bg-white/5 transition-colors text-left"
                      >
                        <div className="flex items-center gap-2">
                          <Sparkles size={12} className="text-crm-blue shrink-0" />
                          <span>{res.title}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">{res.category}</span>
                      </button>
                    ))}
                    {recordSearching && (
                      <div className="px-2.5 py-1.5 text-[11px] text-slate-400">Searching records…</div>
                    )}
                    {combinedResults.length === 0 && !recordSearching && (
                      <div className="p-4 text-center text-xs text-slate-400">
                        No matching records found.
                        <div className="mt-1 text-[10px] text-slate-400/80">
                          Your access lets you search: {searchScopeLabel}.
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* Right: Global Utility Actions (Notification Bell, '+', Theme, Avatar) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* 0. Phone: search button */}
          {!isPlatformOwner && (
            <button
              type="button"
              onClick={() => { setMobileSearchOpen((o) => !o); setSearchFocused(true); }}
              aria-label={mobileSearchOpen ? 'Close search' : 'Search'}
              className="md:hidden w-10 h-10 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              {mobileSearchOpen ? <X size={18} /> : <Search size={18} />}
            </button>
          )}
          {/* 1. Notification Bell */}
          {!isPlatformOwner && hasPage('notifications') && (
            <NavLink
              to="/notifications"
              title="Notifications"
              className={({ isActive }) =>
                `w-10 h-10 md:w-9 md:h-9 rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                  isActive
                    ? 'bg-crm-blue text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
                }`
              }
            >
              <Bell size={16} />
            </NavLink>
          )}

          {/* 2. Global Quick Create (+) with Portaled Dropdown */}
          {!isPlatformOwner && hasQuickCreate && (
            <div>
              <button
                ref={quickCreateTriggerRef}
                id="quick-create-button"
                data-testid="quick-create-button"
                type="button"
                aria-haspopup="menu"
                aria-expanded={quickCreateOpen}
                aria-label="Quick Create menu"
                onClick={() => {
                  setQuickCreateOpen(!quickCreateOpen);
                  setProfileOpen(false);
                }}
                onKeyDown={makeTriggerKeyDown(quickCreateOpen, setQuickCreateOpen)}
                title="Quick Create (+)"
                className={`w-10 h-10 md:w-9 md:h-9 rounded-lg flex items-center justify-center font-bold transition-all cursor-pointer ${
                  quickCreateOpen
                    ? 'bg-crm-blue text-white shadow-sm'
                    : 'bg-crm-blue/10 dark:bg-crm-blue/20 text-crm-blue hover:bg-crm-blue hover:text-white'
                }`}
              >
                <Plus size={16} />
              </button>

              <DropdownPortal
                id="quick-create-menu"
                isOpen={quickCreateOpen}
                onClose={() => setQuickCreateOpen(false)}
                triggerRef={quickCreateTriggerRef}
                preferredPlacement="bottom-end"
                className="w-64 space-y-1"
                aria-labelledby="quick-create-button"
              >
                <p className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Quick Actions
                </p>
                {hasPage('invoices') && (
                  <NavLink
                    role="menuitem"
                    to="/invoices?action=create"
                    onClick={(e) => {
                      e.preventDefault();
                      handleQuickNav('/invoices?action=create');
                    }}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium hover:bg-emerald-500/10 text-slate-800 dark:text-slate-200 hover:text-emerald-600 transition-colors"
                  >
                    <Receipt size={14} className="text-emerald-500 shrink-0" />
                    <span>New Tax Invoice</span>
                  </NavLink>
                )}
                {hasPage('leads') && (
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setQuickLeadModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium hover:bg-crm-blue/10 text-slate-800 dark:text-slate-200 hover:text-crm-blue transition-colors text-left cursor-pointer"
                  >
                    <Users size={14} className="text-crm-blue shrink-0" />
                    <span>New Lead / Customer</span>
                  </button>
                )}
                {hasPage('orders') && (
                  <NavLink
                    role="menuitem"
                    to="/orders?action=create"
                    onClick={(e) => {
                      e.preventDefault();
                      handleQuickNav('/orders?action=create');
                    }}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium hover:bg-amber-500/10 text-slate-800 dark:text-slate-200 hover:text-amber-600 transition-colors"
                  >
                    <ShoppingCart size={14} className="text-amber-500 shrink-0" />
                    <span>New Customer Order</span>
                  </NavLink>
                )}
                {hasPage('quotations') && (
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setQuickQuoteModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium hover:bg-indigo-500/10 text-slate-800 dark:text-slate-200 hover:text-indigo-600 transition-colors text-left cursor-pointer"
                  >
                    <FileText size={14} className="text-indigo-500 shrink-0" />
                    <span>New Quotation</span>
                  </button>
                )}
                {hasPage('inventory') && (
                  <NavLink
                    role="menuitem"
                    to="/inventory?action=create"
                    onClick={(e) => {
                      e.preventDefault();
                      handleQuickNav('/inventory?action=create');
                    }}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium hover:bg-purple-500/10 text-slate-800 dark:text-slate-200 hover:text-purple-600 transition-colors"
                  >
                    <Package size={14} className="text-purple-500 shrink-0" />
                    <span>Add Inventory Component</span>
                  </NavLink>
                )}
                {hasPage('users') && (
                  <NavLink
                    role="menuitem"
                    to="/users?action=create"
                    onClick={(e) => {
                      e.preventDefault();
                      handleQuickNav('/users?action=create');
                    }}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium hover:bg-blue-500/10 text-slate-800 dark:text-slate-200 hover:text-blue-600 transition-colors border-t border-slate-100 dark:border-white/5 pt-2"
                  >
                    <UserPlus size={14} className="text-blue-500 shrink-0" />
                    <span>Add Team Member</span>
                  </NavLink>
                )}
              </DropdownPortal>
            </div>
          )}

          {/* 3. Theme Switcher */}
          <button
            type="button"
            onClick={toggleTheme}
            className="hidden md:flex w-9 h-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/5 transition-all cursor-pointer"
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} className="text-indigo-600" />}
          </button>

          {/* 4. User Profile Avatar with Portaled Dropdown (phones use the More sheet instead) */}
          <div className="hidden md:block">
            <button
              ref={profileTriggerRef}
              id="user-profile-button"
              data-testid="user-profile-button"
              type="button"
              aria-label="User profile menu"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              onClick={() => {
                setProfileOpen(!profileOpen);
                setQuickCreateOpen(false);
              }}
              onKeyDown={makeTriggerKeyDown(profileOpen, setProfileOpen)}
              className={`flex items-center gap-2 px-1 lg:pl-1 lg:pr-2.5 py-1 rounded-xl border transition-all cursor-pointer ${
                profileOpen
                  ? 'bg-crm-blue/10 border-crm-blue ring-1 ring-crm-blue/30 text-crm-blue'
                  : 'border-transparent hover:bg-slate-200/60 dark:hover:bg-white/5 hover:border-slate-300 dark:hover:border-[#2A3042] text-slate-700 dark:text-slate-300'
              }`}
              title={`Signed in as ${user?.name || 'User'}`}
            >
              <div className="w-8 h-8 rounded-full bg-crm-blue flex items-center justify-center text-white font-bold text-xs shadow-xs shrink-0">
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </div>
              <span className="hidden lg:block text-xs font-bold tracking-tight max-w-[110px] truncate text-slate-800 dark:text-slate-200">
                {user?.name || 'User'}
              </span>
            </button>

            <DropdownPortal
              id="user-profile-menu"
              isOpen={profileOpen}
              onClose={() => setProfileOpen(false)}
              triggerRef={profileTriggerRef}
              preferredPlacement="bottom-end"
              className="w-64 p-2"
              aria-labelledby="user-profile-button"
            >
              {/* Profile Header */}
              <div className="p-3 bg-slate-50 dark:bg-[#1E2230] rounded-xl border border-slate-200/80 dark:border-[#2A3042]/80 mb-2">
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{user?.name}</p>
                <p className="text-[10px] font-mono text-crm-blue dark:text-crm-teal truncate mt-0.5">
                  {user?.email || user?.employeeCode}
                </p>
                <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-slate-200/60 dark:border-[#2A3042]/60">
                  <ShieldCheck size={12} className="text-emerald-500 shrink-0" />
                  <span className="text-[10px] text-slate-600 dark:text-slate-300 font-semibold capitalize truncate">
                    {user?.role?.replace('_', ' ')}
                  </span>
                </div>
              </div>

              {/* Workspace Scope */}
              <div className="px-2.5 py-1.5 mb-2 rounded-lg bg-slate-100/50 dark:bg-white/5 text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between">
                <div>
                  <span>Workspace: </span>
                  <strong className="text-slate-900 dark:text-white">
                    {isPlatformOwner ? 'Platform Administration' : PRODUCT_NAME}
                  </strong>
                </div>
              </div>

              {/* My Account (Personal Profile) */}
              <NavLink
                role="menuitem"
                to="/account"
                onClick={() => setProfileOpen(false)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors mb-1"
              >
                <User size={13} className="text-crm-blue shrink-0" />
                <span>My account</span>
              </NavLink>

              {/* Logout Session */}
              <button
                role="menuitem"
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-crm-coral hover:bg-red-500/10 transition-colors text-left cursor-pointer"
              >
                <LogOut size={14} className="shrink-0" />
                <span>Sign out</span>
              </button>
            </DropdownPortal>
          </div>
        </div>
      </div>

      {/* Quick Add Modals */}
      <CreateLeadModal
        isOpen={quickLeadModalOpen}
        onClose={() => setQuickLeadModalOpen(false)}
        onSuccess={(_lead, action) => {
          if (action === 'close') {
            navigate('/leads');
          }
        }}
      />

      <CreateQuotationModal
        isOpen={quickQuoteModalOpen}
        onClose={() => setQuickQuoteModalOpen(false)}
        onSuccess={(_quote, action) => {
          if (action === 'close') {
            navigate('/quotations');
          }
        }}
      />
    </header>
  );
}
