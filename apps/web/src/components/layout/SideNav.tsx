import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Settings, ChevronsLeft, ChevronsRight, Menu, MessageSquare, X } from 'lucide-react';
import BrandLogo from '../common/BrandLogo';
import { PRODUCT_NAME } from '../../config/brand';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { useNavModel, useMinWidth, NavLinkItem } from '../../hooks/useNavModel';
import { useFeedbackNews } from '../../hooks/useFeedbackNews';

const Badge = ({ n, small }: { n: number; small?: boolean }) =>
  n > 0 ? <span aria-label={`${n} new`} className={`${small ? 'absolute -right-1 -top-1' : 'ml-auto'} inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-[18px] text-white`}>{n > 99 ? '99+' : n}</span> : null;


const COLLAPSE_KEY = 'crm_sidenav_collapsed';

/**
 * Left side menu.
 * - Desktop (1024px+): full menu with names (240px), can be collapsed to icons (72px); the choice is remembered.
 * - Tablet (768-1023px): icons only (72px); the menu button slides out the full menu over the page.
 * - Phone: hidden (the bottom bar is used instead).
 */
export default function SideNav() {
  const { groups, inSettings, isActive } = useNavModel();
  const { isPlatform, hasPage, homePageRoute } = useAllowedPages();
  const isDesktop = useMinWidth(1024);
  const news = useFeedbackNews();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const [overlayOpen, setOverlayOpen] = useState(false);

  useEffect(() => setOverlayOpen(false), [location.pathname]);
  useEffect(() => { if (isDesktop) setOverlayOpen(false); }, [isDesktop]);

  const showLabels = isDesktop && !collapsed;
  const homeTo = isPlatform ? '/platform/home' : hasPage('dashboard') ? '/dashboard' : homePageRoute;

  const toggle = () => {
    if (!isDesktop) return setOverlayOpen(true);
    setCollapsed((c) => {
      try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* ignore */ }
      return !c;
    });
  };

  // Every row and heading shares the height of the menu: on a short window they move closer, so nothing is cut off
  const linkClass = (active: boolean, labels: boolean) =>
    `group flex items-center gap-3 rounded-xl text-[13px] font-semibold transition-colors ${
      labels ? 'px-3 basis-9 min-h-[26px]' : 'justify-center w-11 mx-auto basis-11 min-h-[30px]'
    } ${
      active
        ? 'bg-crm-blue/10 dark:bg-crm-blue/20 text-crm-blue dark:text-white'
        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-white'
    }`;

  const renderItem = (item: NavLinkItem, labels: boolean, onClick?: () => void) => {
    const active = isActive(item);
    const Icon = item.icon;
    return (
      <Link key={item.key} to={item.to} onClick={onClick} title={labels ? undefined : item.label} aria-label={item.label} className={linkClass(active, labels)} aria-current={active ? 'page' : undefined}>
        <span className="relative shrink-0"><Icon size={18} className={active ? 'text-crm-blue' : 'opacity-80'} />{!labels && item.key === 'platform_feedback' && <Badge n={news} small />}</span>
        {labels && <span className="truncate">{item.label}</span>}
        {labels && item.key === 'platform_feedback' && <Badge n={news} />}
      </Link>
    );
  };

  const renderMenu = (labels: boolean, onClick?: () => void) => (
    <>
      <nav aria-label="Main menu" className={`flex flex-1 min-h-0 flex-col gap-0.5 overflow-y-auto overflow-x-hidden py-2 ${labels ? 'px-3' : 'px-2'} scrollbar-thin`}>
        {groups.map((g, gi) => (
          <React.Fragment key={g.title || `g${gi}`}>
            {g.title &&
              (labels ? (
                <p className="flex min-h-[18px] basis-8 items-end px-3 pb-0.5 text-[10px] leading-none font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">{g.title}</p>
              ) : (
                <div className="mx-3 my-1 shrink-0 border-t border-slate-200 dark:border-[#2A3042]" aria-hidden="true" />
              ))}
            {g.items.map((item) => renderItem(item, labels, onClick))}
          </React.Fragment>
        ))}
      </nav>
      <div className={`border-t border-slate-200 dark:border-[#2A3042] flex shrink-0 flex-col gap-0.5 py-2 ${labels ? 'px-3' : 'px-2'}`}>
        {!isPlatform && (
          <Link to="/feedback" onClick={onClick} title={labels ? undefined : 'Feedback'} aria-label="Feedback" aria-current={location.pathname === '/feedback' ? 'page' : undefined} className={linkClass(location.pathname === '/feedback', labels)}>
            <span className="relative shrink-0"><MessageSquare size={18} className={location.pathname === '/feedback' ? 'text-crm-blue' : 'opacity-80'} />{!labels && <Badge n={news} small />}</span>
            {labels && <span>Feedback</span>}
            {labels && <Badge n={news} />}
          </Link>
        )}
        <NavLink to={isPlatform ? '/platform/account' : '/settings'} onClick={onClick} title={labels ? undefined : 'Settings'} aria-label="Settings" className={linkClass(inSettings, labels)}>
          <Settings size={18} className={`shrink-0 ${inSettings ? 'text-crm-blue' : 'opacity-80'}`} />
          {labels && <span>Settings</span>}
        </NavLink>
      </div>
    </>
  );

  return (
    <>
      <aside
        className={`hidden md:flex flex-col shrink-0 sticky top-0 h-screen bg-white dark:bg-[#181B26] border-r border-slate-200 dark:border-[#2A3042] transition-[width] duration-200 ${
          showLabels ? 'w-60' : 'w-[72px]'
        }`}
        style={{ zIndex: 40 }}
        data-testid="side-nav"
      >
        <div className={`h-14 shrink-0 flex items-center border-b border-slate-200 dark:border-[#2A3042] ${showLabels ? 'px-4 justify-between' : 'justify-center'}`}>
          {showLabels ? (
            <NavLink to={homeTo} className="flex items-center gap-2.5 min-w-0" aria-label={`${PRODUCT_NAME} home`}>
              <BrandLogo size={30} variant="icon" />
              <span className="text-sm font-black text-slate-900 dark:text-white tracking-tight truncate">{PRODUCT_NAME}</span>
            </NavLink>
          ) : (
            <button type="button" onClick={toggle} aria-label={isDesktop ? 'Expand menu' : 'Open menu'} title={isDesktop ? 'Expand menu' : 'Open menu'} className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5">
              {isDesktop ? <ChevronsRight size={18} /> : <Menu size={20} />}
            </button>
          )}
          {showLabels && (
            <button type="button" onClick={toggle} aria-label="Collapse menu" title="Collapse menu" className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5">
              <ChevronsLeft size={16} />
            </button>
          )}
        </div>
        {renderMenu(showLabels)}
      </aside>

      {/* Tablet: full menu sliding over the page */}
      <AnimatePresence>
        {overlayOpen && (
          <div className="fixed inset-0 z-[90] hidden md:block lg:hidden" role="dialog" aria-label="Menu">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/50" onClick={() => setOverlayOpen(false)} />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className="absolute left-0 top-0 bottom-0 w-64 flex flex-col bg-white dark:bg-[#181B26] border-r border-slate-200 dark:border-[#2A3042] shadow-2xl"
            >
              <div className="h-14 shrink-0 flex items-center justify-between px-4 border-b border-slate-200 dark:border-[#2A3042]">
                <span className="flex items-center gap-2.5">
                  <BrandLogo size={30} variant="icon" />
                  <span className="text-sm font-black text-slate-900 dark:text-white">{PRODUCT_NAME}</span>
                </span>
                <button type="button" onClick={() => setOverlayOpen(false)} aria-label="Close menu" className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5">
                  <X size={18} />
                </button>
              </div>
              {renderMenu(true, () => setOverlayOpen(false))}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
