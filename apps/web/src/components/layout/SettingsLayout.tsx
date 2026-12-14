import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Cookie, ExternalLink, Settings } from 'lucide-react';
import { useNavModel, SettingsSection } from '../../hooks/useNavModel';
import { openCookiePreferencesPanel } from '../../utils/cookieConsent';

/**
 * One Settings place, as a page of its own: AppLayout hides the main menu here and the top bar shows "Back to CRM".
 * - Desktop: list of sections on the left, the chosen section on the right.
 * - Phone and tablet: the list (at /settings) → tap a section → it opens full width with a "← Settings" back link.
 * Desktop: the arrow at the top of the list hides it to icons only (and shows it again); the choice is remembered.
 * Each person only sees the sections their role allows. Old addresses (/users, /account …) still work.
 */
const MINI_KEY = 'crm_settings_list_small'; // new name: the list starts open now that the main menu is hidden here

export default function SettingsLayout() {
  const { settingsSections, isActive } = useNavModel();
  const { pathname } = useLocation();
  const atIndex = pathname === '/settings' || pathname === '/settings/';
  const [mini, setMini] = useState<boolean>(() => {
    try { return localStorage.getItem(MINI_KEY) === '1'; } catch { return false; }
  });
  const toggleMini = () =>
    setMini((m) => {
      try { localStorage.setItem(MINI_KEY, m ? '0' : '1'); } catch { /* ignore */ }
      return !m;
    });

  const sectionLink = (s: SettingsSection, compact: boolean, iconOnly = false) => {
    const active = isActive(s);
    const Icon = s.icon;
    return (
      <NavLink
        key={s.key}
        to={s.to}
        aria-current={active ? 'page' : undefined}
        title={iconOnly ? s.label : undefined}
        aria-label={iconOnly ? s.label : undefined}
        className={`flex items-center gap-3 rounded-xl transition-colors ${iconOnly ? 'justify-center p-1.5' : compact ? 'px-3 py-2.5' : 'px-4 py-3.5'} ${
          active
            ? 'bg-crm-blue/10 dark:bg-crm-blue/20 text-crm-blue dark:text-white'
            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
        }`}
      >
        <span className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center ${active ? 'bg-crm-blue text-white' : 'bg-slate-100 dark:bg-white/5 text-crm-blue'}`}>
          <Icon size={17} />
        </span>
        {!iconOnly && (
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold truncate">{s.label}</span>
            {!compact && s.description && <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">{s.description}</span>}
          </span>
        )}
        {iconOnly ? null : s.fullScreen ? <ExternalLink size={14} className="shrink-0 text-slate-400" /> : !compact && <ChevronRight size={16} className="shrink-0 text-slate-400" />}
      </NavLink>
    );
  };

  const cookieButton = (compact: boolean, iconOnly = false) => (
    <button
      type="button"
      onClick={() => openCookiePreferencesPanel()}
      title={iconOnly ? 'Privacy and cookies' : undefined}
      aria-label={iconOnly ? 'Privacy and cookies' : undefined}
      className={`w-full flex items-center gap-3 rounded-xl text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 ${iconOnly ? 'justify-center p-1.5' : compact ? 'px-3 py-2.5' : 'px-4 py-3.5'}`}
    >
      <span className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center bg-slate-100 dark:bg-white/5 text-amber-500">
        <Cookie size={17} />
      </span>
      {!iconOnly && (
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">Privacy and cookies</span>
          {!compact && <span className="block text-xs text-slate-500 dark:text-slate-400">Choose which cookies are allowed</span>}
        </span>
      )}
    </button>
  );

  return (
    <div className="lg:flex lg:gap-6 lg:items-start" data-testid="settings-layout">
      {/* Section list: always on desktop; on phone/tablet only at /settings */}
      <aside className={`${atIndex ? 'block' : 'hidden'} lg:block ${mini ? 'lg:w-[60px]' : 'lg:w-64'} lg:transition-[width] shrink-0 lg:sticky lg:top-0`}>
        <h2 className="lg:hidden flex items-center gap-2 text-xl font-black text-slate-950 dark:text-white mb-3">
          <Settings size={20} className="text-crm-blue" /> Settings
        </h2>
        <div className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl p-2 space-y-1 shadow-sm">
          {/* phone/tablet: roomy rows with a description; desktop: compact list */}
          <div className="lg:hidden space-y-1">
            {settingsSections.map((s) => sectionLink(s, false))}
            {cookieButton(false)}
          </div>
          <div className="hidden lg:block space-y-1">
            {/* hide / show arrow */}
            <div className={`flex items-center ${mini ? 'justify-center' : 'justify-between pl-3'} pb-1 mb-1 border-b border-slate-100 dark:border-[#2A3042]`}>
              {!mini && <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">Settings</span>}
              <button
                type="button"
                onClick={toggleMini}
                aria-label={mini ? 'Show settings list' : 'Hide settings list'}
                title={mini ? 'Show list' : 'Hide list'}
                aria-expanded={!mini}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5"
              >
                {mini ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
              </button>
            </div>
            {settingsSections.map((s) => sectionLink(s, true, mini))}
            {cookieButton(true, mini)}
          </div>
        </div>
      </aside>

      {/* Chosen section */}
      <section className={`${atIndex ? 'hidden lg:block' : 'block'} flex-1 min-w-0`}>
        {!atIndex && (
          <NavLink to="/settings" className="lg:hidden inline-flex items-center gap-1 mb-3 h-10 pr-3 text-sm font-bold text-crm-blue">
            <ChevronLeft size={18} /> Settings
          </NavLink>
        )}
        {atIndex ? (
          <div className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl p-6 shadow-sm">
            <h2 className="text-lg font-black text-slate-950 dark:text-white flex items-center gap-2">
              <Settings size={20} className="text-crm-blue" /> Settings
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Choose what you want to change.</p>
            <div className="grid sm:grid-cols-2 gap-3 mt-5">
              {settingsSections.map((s) => {
                const Icon = s.icon;
                return (
                  <NavLink key={s.key} to={s.to} className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 dark:border-[#2A3042] hover:border-crm-blue/50 hover:bg-crm-blue/5 transition-colors">
                    <span className="w-10 h-10 shrink-0 rounded-lg bg-crm-blue/10 text-crm-blue flex items-center justify-center"><Icon size={18} /></span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-slate-900 dark:text-white">{s.label}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">{s.description}</span>
                    </span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ) : (
          <Outlet />
        )}
      </section>
    </div>
  );
}
