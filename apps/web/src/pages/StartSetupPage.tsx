import React, { useEffect, useState } from 'react';
import { canStore } from '../utils/cookieConsent';
import { useNavigate } from 'react-router-dom';
import {
  Globe, MessageSquare, Zap, BarChart3,
  Sun, Moon, ShieldCheck, CheckCircle2,
  Sliders, ArrowUpRight, LogOut, Check, Layers,
  LayoutTemplate, PanelLeftClose, PanelLeftOpen,
  ChevronLeft, ChevronRight, Menu, Sparkles
} from 'lucide-react';
import { useBranding } from '../contexts/BrandingContext';
import { useTheme } from '../contexts/ThemeContext';
import FlowStudioCanvas from '../components/flow-studio/FlowStudioCanvas';
import IndiaMartTab from '../components/flow-studio/IndiaMartTab';
import MetaWhatsAppTab from '../components/flow-studio/MetaWhatsAppTab';
import WebsiteLeadsTab from '../components/flow-studio/WebsiteLeadsTab';
import UnifiedInboxTab from '../components/flow-studio/UnifiedInboxTab';
import FlowAnalyticsTab from '../components/flow-studio/FlowAnalyticsTab';
import BrandLogo from '../components/common/BrandLogo';
import { PRODUCT_NAME } from '../config/brand';
import Footer from '../components/common/Footer';
import api, { webhooksApi } from '../services/api';

type Tone = 'green' | 'blue' | 'amber' | 'gray';
interface SetupStatus {
  loaded: boolean;
  failed: boolean;
  indiamart: { text: string; tone: Tone };
  meta: { text: string; tone: Tone };
  website: { text: string; tone: Tone };
  lastReceivedAt: string | null;
}
const TONE_CLASS: Record<Tone, string> = {
  green: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/25',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
  gray: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20',
};
const CHECKING = { text: 'Checking…', tone: 'gray' as Tone };

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} days ago`;
}

/** Real connection status for the setup menu, read from the server (nothing is assumed). */
/** Real setup status from the server; reloads whenever `refreshKey` changes (e.g. on tab switch). */
function useSetupStatus(refreshKey: string): SetupStatus {
  const [status, setStatus] = useState<SetupStatus>({
    loaded: false, failed: false, indiamart: CHECKING, meta: CHECKING, website: CHECKING, lastReceivedAt: null,
  });
  useEffect(() => {
    let alive = true;
    Promise.allSettled([webhooksApi.getConfig(), api.get('/webhooks/facebook/status')]).then(([cfgRes, fbRes]) => {
      if (!alive) return;
      if (cfgRes.status !== 'fulfilled') {
        const unknown = { text: 'Unknown', tone: 'gray' as Tone };
        setStatus({ loaded: true, failed: true, indiamart: unknown, meta: unknown, website: unknown, lastReceivedAt: null });
        return;
      }
      const cfg: any = cfgRes.value.data || {};
      const st = cfg.stats || {};
      const fbConnected = fbRes.status === 'fulfilled' && Boolean((fbRes.value.data as any)?.isConnected);
      setStatus({
        loaded: true,
        failed: false,
        indiamart:
          st.indiamartCount > 0 ? { text: 'Receiving', tone: 'green' }
          : cfg.isIndiaMartConfigured ? { text: 'Ready', tone: 'blue' }
          : { text: 'Not set up', tone: 'amber' },
        meta:
          fbConnected || st.whatsappCount > 0 ? { text: 'Connected', tone: 'green' }
          : cfg.isWhatsAppConfigured ? { text: 'Ready', tone: 'blue' }
          : { text: 'Not set up', tone: 'amber' },
        website: st.websiteCount > 0 ? { text: 'Receiving', tone: 'green' } : { text: 'Ready', tone: 'blue' },
        lastReceivedAt: cfg.lastReceivedAt || st.lastLeadAt || null,
      });
    });
    return () => { alive = false; };
  }, [refreshKey]);
  return status;
}

export type StudioTab = 'builder' | 'indiamart' | 'meta' | 'website' | 'inbox' | 'analytics';

export default function StartSetupPage() {
  const { branding } = useBranding();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  // Active studio module tab
  const [activeTab, setActiveTab] = useState<StudioTab>('builder');
  const setupStatus = useSetupStatus(activeTab);
  
  // Phones (under 768px): the menu is a slim icon bar that opens over the page.
  const phoneQuery = '(max-width: 767px)';
  const [isPhone, setIsPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(phoneQuery).matches);
  useEffect(() => {
    const mq = window.matchMedia(phoneQuery);
    const onChange = () => {
      setIsPhone(mq.matches);
      if (mq.matches) setIsSidebarCollapsed(true); // fold the menu away on phone size
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Left Sidebar Collapsed state (Hide / Unhide, persisted if consented)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      if (window.matchMedia(phoneQuery).matches) return true;
      if (canStore('preferences')) {
        return localStorage.getItem('crm_setup_sidebar_collapsed') === 'true';
      }
      return false;
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        if (!isPhone && canStore('preferences')) {
          localStorage.setItem('crm_setup_sidebar_collapsed', String(next));
        }
      } catch {}
      return next;
    });
  };

  const tabs: {
    id: StudioTab;
    label: string;
    sublabel: string;
    icon: React.ReactNode;
    badge?: string;
    badgeColor?: string;
  }[] = [
    {
      id: 'builder',
      label: 'Flow Builder',
      sublabel: 'Preview – not sending yet',
      icon: <Zap size={17} />,
      badge: 'Preview',
      badgeColor: TONE_CLASS.gray,
    },
    {
      id: 'indiamart',
      label: 'IndiaMART API',
      sublabel: 'Push link for new enquiries',
      icon: <Layers size={17} />,
      badge: setupStatus.indiamart.text,
      badgeColor: TONE_CLASS[setupStatus.indiamart.tone],
    },
    {
      id: 'meta',
      label: 'Meta & WhatsApp',
      sublabel: 'Cloud API & WhatsApp Templates',
      icon: <Globe size={17} />,
      badge: setupStatus.meta.text,
      badgeColor: TONE_CLASS[setupStatus.meta.tone],
    },
    {
      id: 'website',
      label: 'Website Leads',
      sublabel: 'Public Inquiries & Embed Code',
      icon: <LayoutTemplate size={17} />,
      badge: setupStatus.website.text,
      badgeColor: TONE_CLASS[setupStatus.website.tone],
    },
    {
      id: 'inbox',
      label: 'Unified Inbox',
      sublabel: 'Preview – sample messages',
      icon: <MessageSquare size={17} />,
      badge: 'Preview',
      badgeColor: TONE_CLASS.gray,
    },
    {
      id: 'analytics',
      label: 'Flow Analytics',
      sublabel: 'Real-time Funnel & Metrics',
      icon: <BarChart3 size={17} />,
    },
  ];

  const currentTab = tabs.find((t) => t.id === activeTab) || tabs[0];

  return (
    <div className="h-screen w-screen bg-slate-50/90 dark:bg-[#0B0D13] text-slate-900 dark:text-slate-100 flex overflow-hidden font-sans select-none antialiased">
      {/* Phone: open menu floats over the page; keep the icon bar's space and dim the page behind */}
      {isPhone && !isSidebarCollapsed && (
        <>
          <div className="w-[68px] shrink-0" aria-hidden="true" />
          <div className="fixed inset-0 bg-black/40 z-30" onClick={() => setIsSidebarCollapsed(true)} aria-hidden="true" />
        </>
      )}
      {/* ═══════════════════════════════════════════════════════════════════════
          LEFT NAVIGATION SIDEBAR (WITH HIDE / UNHIDE TOGGLE)
          ═══════════════════════════════════════════════════════════════════════ */}
      <aside
        className={`bg-white dark:bg-[#121622] border-r border-slate-200/90 dark:border-[#22293A] flex flex-col shrink-0 transition-all duration-300 ease-in-out z-30 shadow-sm ${
          isSidebarCollapsed ? 'w-[68px]' : 'w-72'
        } ${isPhone && !isSidebarCollapsed ? 'fixed inset-y-0 left-0 z-40 shadow-2xl' : ''}`}
      >
        {/* SIDEBAR HEADER / BRANDING */}
        <div
          className={`h-14 px-3.5 flex items-center border-b border-slate-200/80 dark:border-[#22293A] shrink-0 ${
            isSidebarCollapsed ? 'justify-center' : 'justify-start'
          }`}
        >
          <div
            className={`flex items-center gap-2.5 overflow-hidden ${
              isSidebarCollapsed ? 'cursor-pointer hover:opacity-80 transition-opacity' : ''
            }`}
            onClick={() => isSidebarCollapsed && toggleSidebar()}
            title={isSidebarCollapsed ? 'Click to expand sidebar' : undefined}
          >
            <BrandLogo size={28} variant="icon" />
            {!isSidebarCollapsed && (
              <div className="leading-tight overflow-hidden pl-1 border-l border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-slate-900 dark:text-white tracking-tight">
                    {PRODUCT_NAME}
                  </span>
                </div>
                <span className="text-[10px] font-bold text-crm-teal">
                  Setup Studio Hub
                </span>
              </div>
            )}
          </div>
        </div>

        {/* SIDEBAR NAVIGATION ITEMS */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 scrollbar-none">
          {!isSidebarCollapsed && (
            <div className="px-2 pt-1 pb-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Setup Modules &amp; Ingestion
              </span>
            </div>
          )}

          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button type="button"
                key={tab.id}
                onClick={() => { setActiveTab(tab.id); if (isPhone) setIsSidebarCollapsed(true); }}
                title={isSidebarCollapsed ? `${tab.label} — ${tab.sublabel}` : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer relative group ${
                  isActive
                    ? 'bg-crm-blue text-white shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-white/5'
                } ${isSidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                <div className={`shrink-0 transition-transform ${isActive ? 'scale-105' : 'group-hover:scale-110'}`}>
                  {tab.icon}
                </div>

                {!isSidebarCollapsed && (
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-black truncate">{tab.label}</span>
                      {tab.badge && (
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold border ${
                            isActive
                              ? 'bg-white/20 text-white border-white/30'
                              : tab.badgeColor || 'bg-slate-100 dark:bg-white/10 text-slate-500'
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-[10px] truncate ${
                        isActive ? 'text-white/80 font-medium' : 'text-slate-400 dark:text-slate-400'
                      }`}
                    >
                      {tab.sublabel}
                    </p>
                  </div>
                )}

                {/* Collapsed Active Indicator Pill */}
                {isSidebarCollapsed && isActive && (
                  <div className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-white" />
                )}
              </button>
            );
          })}
        </div>

        {/* SIDEBAR FOOTER / ENGINE STATUS & ACTIONS */}
        <div className="p-3 border-t border-slate-200/80 dark:border-[#22293A] space-y-2 shrink-0">
          {(() => {
            const last = setupStatus.lastReceivedAt;
            const text = !setupStatus.loaded
              ? 'Checking connections…'
              : setupStatus.failed
              ? 'Could not load status'
              : last
              ? `Last lead received ${timeAgo(last)}`
              : 'No outside leads received yet';
            const dot = setupStatus.failed ? 'bg-amber-500' : last ? 'bg-emerald-500' : 'bg-slate-400';
            return !isSidebarCollapsed ? (
              <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-[#22293A] text-[11px] font-semibold text-slate-600 dark:text-slate-300" data-testid="setup-last-lead">
                <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />
                <span className="truncate">{text}</span>
              </div>
            ) : (
              <div className="flex justify-center" title={text}>
                <span className={`w-2.5 h-2.5 rounded-full ${dot}`} />
              </div>
            );
          })()}

          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              className={`p-2 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 border border-slate-200/80 dark:border-[#22293A] transition-colors cursor-pointer ${
                isSidebarCollapsed ? 'w-full' : 'flex-1'
              }`}
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {isDark ? <Sun size={15} className="text-amber-400" /> : <Moon size={15} className="text-indigo-600" />}
              {!isSidebarCollapsed && (
                <span className="ml-2 text-xs font-semibold">{isDark ? 'Light Mode' : 'Dark Mode'}</span>
              )}
            </button>

            {!isSidebarCollapsed && (
              <button
                type="button"
                onClick={() => navigate('/')}
                className="flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl border border-slate-200/80 dark:border-[#22293A] bg-slate-100/70 dark:bg-[#181D2B] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#22283A] transition-colors cursor-pointer"
                title="Exit Setup Studio and return to CRM"
              >
                <span>Exit</span>
                <LogOut size={13} className="text-slate-400" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* ═══════════════════════════════════════════════════════════════════════
          MAIN WORKSPACE AREA
          ═══════════════════════════════════════════════════════════════════════ */}
      <div className="flex-1 flex flex-col h-screen min-w-0 overflow-hidden">
        {/* TOP COMPACT TITLE & ACTION BAR */}
        <header className="h-14 bg-white/95 dark:bg-[#121622]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-[#22293A] px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            {/* Sidebar toggle button in top bar for quick access */}
            <button
              type="button"
              onClick={toggleSidebar}
              className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 border border-slate-200/80 dark:border-[#22293A] transition-colors cursor-pointer shrink-0"
              title={isSidebarCollapsed ? 'Unhide Navigation (Expand Sidebar)' : 'Hide Navigation (Collapse Sidebar)'}
            >
              {isSidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-bold text-slate-400 dark:text-slate-400 hidden sm:inline">
                Setup Studio /
              </span>
              <span className="text-sm font-black text-slate-900 dark:text-white truncate">
                {currentTab.label}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-400 hidden md:inline">
                &bull; {currentTab.sublabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Top quick exit button */}
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A3042] bg-white dark:bg-[#171D2B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#202738] transition-all cursor-pointer shadow-2xs"
            >
              <span>Exit Setup</span>
              <LogOut size={13} className="text-slate-400" />
            </button>
          </div>
        </header>

        {/* TAB WORKSPACE CONTENT */}
        <main
          className={`flex-1 min-w-0 ${
            activeTab === 'builder'
              ? 'p-2 sm:p-3 overflow-hidden flex flex-col'
              : 'p-4 sm:p-6 lg:p-8 overflow-y-auto'
          }`}
        >
          {activeTab === 'builder' && <FlowStudioCanvas />}
          {activeTab === 'indiamart' && <IndiaMartTab />}
          {activeTab === 'meta' && <MetaWhatsAppTab />}
          {activeTab === 'website' && <WebsiteLeadsTab />}
          {activeTab === 'inbox' && <UnifiedInboxTab />}
          {activeTab === 'analytics' && <FlowAnalyticsTab />}
        </main>
        <Footer />
      </div>
    </div>
  );
}
