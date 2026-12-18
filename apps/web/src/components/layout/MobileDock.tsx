/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { useNavModel } from '../../hooks/useNavModel';
import { Menu, X, LogOut, Settings, User, Cookie, MessageSquare } from 'lucide-react';
import { useFeedbackNews } from '../../hooks/useFeedbackNews';

const Dot = ({ n, small }: { n: number; small?: boolean }) =>
  n > 0 ? <span aria-label={`${n} new`} className={`${small ? 'absolute -right-1 -top-1' : 'ml-auto'} inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-[18px] text-white`}>{n > 99 ? '99+' : n}</span> : null;

import BrandLogo from '../common/BrandLogo';
import InstallAppButton from '../common/InstallAppButton';
import { PRODUCT_NAME, BRAND } from '../../config/brand';
import { openCookiePreferencesPanel } from '../../utils/cookieConsent';

/**
 * Phone only (below 768px): bottom bar with Home + the pages this role uses most, and More.
 * More opens a sheet with every other allowed page (grouped), Settings, My account and sign out.
 */
export default function MobileDock() {
  const { user, hasZeroPages, isPlatform } = useAllowedPages();
  const { groups, phoneBar, inSettings, isActive } = useNavModel();
  const { logout } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const news = useFeedbackNews();
  useEffect(() => setOpen(false), [location.pathname]);

  if (hasZeroPages || !user || phoneBar.length === 0) return null;

  const barKeys = new Set(phoneBar.map((i) => i.key));
  const moreGroups = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !barKeys.has(i.key)) }))
    .filter((g) => g.items.length > 0);
  const moreActive = inSettings || moreGroups.some((g) => g.items.some((i) => isActive(i)));

  const tab = (active: boolean) =>
    `flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl transition-colors ${
      active ? 'text-crm-blue font-bold' : 'text-slate-500 dark:text-slate-400'
    }`;

  return (
    <>
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 dark:bg-[#181B26]/95 backdrop-blur-lg border-t border-slate-200 dark:border-[#2A3042] px-1 flex items-stretch safe-area-bottom"
      >
        {phoneBar.map((item) => {
          const active = isActive(item);
          const Icon = item.icon;
          return (
            <NavLink key={item.key} to={item.to} className={tab(active)} aria-current={active ? 'page' : undefined}>
              <span className={`relative p-1 rounded-lg ${active ? 'bg-crm-blue/15' : ''}`}>
                <Icon size={20} />
                {item.key === 'platform_feedback' && <Dot n={news} small />}
              </span>
              <span className="text-[11px] leading-none truncate max-w-full px-1">{item.label}</span>
            </NavLink>
          );
        })}
        <button type="button" onClick={() => setOpen(true)} className={tab(moreActive || open)} aria-haspopup="dialog" aria-expanded={open}>
          <span className={`relative p-1 rounded-lg ${moreActive || open ? 'bg-crm-blue/15' : ''}`}>
            {!isPlatform && <Dot n={news} small />}
            <Menu size={20} />
          </span>
          <span className="text-[11px] leading-none">More</span>
        </button>
      </nav>

      <AnimatePresence>
        {open && (
          <div className="md:hidden fixed inset-0 z-[100] flex flex-col justify-end" role="dialog" aria-label="More">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="relative bg-white dark:bg-[#181B26] rounded-t-3xl max-h-[88vh] flex flex-col shadow-2xl safe-area-bottom"
            >
              <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-200 dark:border-[#2A3042]">
                <div className="flex items-center gap-2.5">
                  <BrandLogo size={30} variant="icon" />
                  <span className="text-sm font-black text-slate-900 dark:text-white">{PRODUCT_NAME}</span>
                </div>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="w-10 h-10 rounded-full bg-slate-100 dark:bg-white/5 flex items-center justify-center text-slate-500">
                  <X size={18} />
                </button>
              </div>

              <div className="overflow-y-auto px-4 py-3 space-y-4">
                {moreGroups.map((g, gi) => (
                  <div key={g.title || `g${gi}`}>
                    {g.title && <p className="px-1 pb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">{g.title}</p>}
                    <div className="grid grid-cols-3 gap-2">
                      {g.items.map((item) => {
                        const active = isActive(item);
                        const Icon = item.icon;
                        return (
                          <NavLink
                            key={item.key}
                            to={item.to}
                            className={`flex flex-col items-center justify-center gap-1.5 h-20 rounded-2xl border text-center px-1 ${
                              active
                                ? 'bg-crm-blue/10 border-crm-blue/40 text-crm-blue font-bold'
                                : 'bg-slate-50 dark:bg-[#141722] border-slate-200 dark:border-[#2A3042] text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            <Icon size={20} />
                            <span className="text-[11px] font-semibold leading-tight">{item.label}</span>
                          </NavLink>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <div className="rounded-2xl border border-slate-200 dark:border-[#2A3042] divide-y divide-slate-100 dark:divide-[#2A3042] overflow-hidden">
                  <NavLink to={isPlatform ? '/platform/account' : '/settings'} className="flex items-center gap-3 px-4 h-12 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    <Settings size={17} className="text-crm-blue" /> Settings
                  </NavLink>
                  <NavLink to="/account" className="flex items-center gap-3 px-4 h-12 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    <User size={17} className="text-crm-blue" /> My account
                  </NavLink>
                  {!isPlatform && (
                    <NavLink to="/feedback" className="flex items-center gap-3 px-4 h-12 text-sm font-semibold text-slate-800 dark:text-slate-100">
                      <MessageSquare size={17} className="text-crm-blue" /> Feedback <Dot n={news} />
                    </NavLink>
                  )}
                  <InstallAppButton className="w-full flex items-center gap-3 px-4 h-12 text-sm font-semibold text-slate-800 dark:text-slate-100 text-left" />
                  <button type="button" onClick={() => { setOpen(false); openCookiePreferencesPanel(); }} className="w-full flex items-center gap-3 px-4 h-12 text-sm font-semibold text-slate-800 dark:text-slate-100 text-left">
                    <Cookie size={17} className="text-amber-500" /> Privacy and cookies
                  </button>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-200 dark:border-[#2A3042] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-crm-blue text-white flex items-center justify-center font-bold text-sm shrink-0">
                    {user?.name?.charAt(0).toUpperCase() || 'U'}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{user?.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{BRAND.copyright}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setOpen(false); logout(); }}
                  className="h-10 px-4 rounded-xl bg-red-500/10 text-crm-coral border border-red-500/20 text-sm font-bold flex items-center gap-1.5 shrink-0"
                >
                  <LogOut size={15} /> Sign out
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
