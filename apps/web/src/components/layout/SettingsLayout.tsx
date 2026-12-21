import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, LayoutGrid, Search, X } from 'lucide-react';
import { SettingsGroup, SettingsLink, findSettings, useSettingsMenu } from '../../hooks/useSettingsMenu';
import { Facts, useSettingsFacts } from '../../hooks/useSettingsFacts';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { useFeedbackNews } from '../../hooks/useFeedbackNews';
import { useAccessRequestCount } from '../../hooks/useAccessRequestCount';
import ThemeChoice from '../settings/ThemeChoice';

/**
 * Settings, as a page of its own: AppLayout hides the main menu here and the top bar shows "Back to CRM".
 * - Desktop: the menu on the left (Bright or Dark, search, groups that open one at a time), the page on the right.
 * - A group with `onePage` is one button. It opens a page of its own, without this menu: its pages are buttons at the top.
 * - Phone and tablet: the menu at /settings; a page opens full width with a "Settings" link back.
 * The arrow at the top makes the menu small (icons only); the choice is remembered.
 */
const MINI_KEY = 'crm_settings_list_small';
const card = 'rounded-2xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#181B26]';

export default function SettingsLayout() {
  const { groups, here, openGroup } = useSettingsMenu();
  const { isPlatform } = useAllowedPages(); // the platform team has no company settings: its way back is Home
  const news = useFeedbackNews(); // new answers in "Chat with the CRM team"
  const asks = useAccessRequestCount(); // access requests waiting for this admin
  const { pathname } = useLocation();
  const atIndex = pathname.replace(/\/$/, '') === '/settings';
  const facts = useSettingsFacts(groups, atIndex);
  const [find, setFind] = useState('');
  const start = openGroup || (groups.length === 1 ? groups[0].key : undefined);
  const [opened, setOpened] = useState<string | undefined>(start);
  useEffect(() => setOpened(start), [start]);
  useEffect(() => setFind(''), [here]);
  const [mini, setMini] = useState<boolean>(() => {
    try { return localStorage.getItem(MINI_KEY) === '1'; } catch { return false; }
  });
  const toggleMini = () =>
    setMini((m) => {
      try { localStorage.setItem(MINI_KEY, m ? '0' : '1'); } catch { /* ignore */ }
      return !m;
    });

  const item = (l: SettingsLink, indent = false) => {
    const on = !atIndex && l === here;
    const Icon = l.icon;
    return (
      <Link
        key={l.key} to={l.to} aria-current={on ? 'page' : undefined}
        className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-semibold lg:min-h-[34px] ${indent ? 'lg:pl-5' : ''} ${on ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5'}`}
      >
        <Icon size={16} className={`shrink-0 ${on ? '' : 'text-slate-500 dark:text-slate-400'}`} aria-hidden="true" />
        <span className="min-w-0 truncate">{l.label}</span>
        {l.key === 'requests' && asks > 0 && <span className="ml-auto rounded-full bg-rose-600 px-1.5 text-[10px] font-bold leading-[18px] text-white" aria-label={`${asks} waiting`}>{asks}</span>}
        {l.key === 'help' && news > 0 && <span className="ml-auto rounded-full bg-rose-600 px-1.5 text-[10px] font-bold leading-[18px] text-white" aria-label={`${news} new`}>{news}</span>}
      </Link>
    );
  };

  const inside = atIndex ? undefined : groups.find((g) => g.key === openGroup && g.onePage);
  const found = find.trim() ? findSettings(groups, find) : null;
  const menu = (
    <div className={`${card} p-2 shadow-sm`}>
      <div className="hidden items-center justify-between pb-1 pl-3 lg:flex">
        <span className="text-sm font-bold text-slate-900 dark:text-white">Settings</span>
        <button type="button" onClick={toggleMini} aria-label="Make the menu small" title="Make the menu small" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/5"><ChevronsLeft size={16} /></button>
      </div>
      <ThemeChoice />
      <div className="relative m-1 mb-2">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
        <input
          type="text" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a setting" aria-label="Find a setting"
          className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-500 focus:border-crm-blue focus:outline-none focus:ring-2 focus:ring-crm-blue/30 dark:border-[#2A3042] dark:bg-[#12151F] dark:text-white dark:placeholder:text-slate-400"
        />
        {find && <button type="button" onClick={() => setFind('')} aria-label="Clear" className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-500"><X size={14} /></button>}
      </div>
      {found ? (
        <div role="status">{found.length ? found.map((l) => item(l)) : <p className="px-3 py-4 text-sm text-slate-600 dark:text-slate-400">Nothing found for "{find.trim()}".</p>}</div>
      ) : (
        <nav aria-label="Settings">
          {!isPlatform && <Link to="/settings" aria-current={atIndex ? 'page' : undefined} className={`hidden min-h-[36px] items-center gap-3 rounded-lg px-3 text-sm font-semibold lg:flex ${atIndex ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5'}`}>
            <LayoutGrid size={16} aria-hidden="true" /> Overview
          </Link>}
          {groups.map((g) => {
            if (g.onePage) {
              const on = !atIndex && openGroup === g.key;
              return (
                <div key={g.key} className="border-t border-slate-100 py-1 first:border-0 dark:border-[#2A3042]/70 lg:border-0 lg:py-0">
                  <Link to={g.links[0].to} aria-current={on ? 'page' : undefined} className={`flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-sm font-bold lg:min-h-[36px] ${on ? 'bg-crm-blue text-white' : 'text-slate-900 hover:bg-slate-100 dark:text-white dark:hover:bg-white/5'}`}>
                    <g.icon size={17} className={`shrink-0 ${on ? '' : 'text-crm-blue'}`} aria-hidden="true" />
                    <span className="flex-1">{g.title}</span>
                    {g.key === 'help' && news > 0 && <span className="rounded-full bg-rose-600 px-1.5 text-[10px] font-bold leading-[18px] text-white" aria-label={`${news} new`}>{news}</span>}
                    <ChevronRight size={15} className={on ? '' : 'text-slate-500'} aria-hidden="true" />
                  </Link>
                </div>
              );
            }
            const on = opened === g.key;
            return (
              <div key={g.key} className="border-t border-slate-100 py-1 first:border-0 dark:border-[#2A3042]/70 lg:border-0 lg:py-0">
                <button type="button" aria-expanded={on} onClick={() => setOpened(on ? undefined : g.key)} className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-bold text-slate-900 hover:bg-slate-100 dark:text-white dark:hover:bg-white/5 lg:min-h-[36px]">
                  <g.icon size={17} className="shrink-0 text-crm-blue" aria-hidden="true" />
                  <span className="flex-1">{g.title}</span>
                  <ChevronDown size={15} className={`text-slate-500 transition-transform ${on ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                {on && <div className="pb-1">{g.links.map((l) => item(l, true))}</div>}
              </div>
            );
          })}
        </nav>
      )}
    </div>
  );

  const small = (
    <div className={`${card} hidden space-y-0.5 p-1.5 shadow-sm lg:block`}>
      <button type="button" onClick={toggleMini} aria-label="Show the menu" title="Show the menu" className="flex h-9 w-full items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/5"><ChevronsRight size={16} /></button>
      <ThemeChoice small />
      {groups.map((g) => {
        const on = !atIndex && openGroup === g.key;
        const look = `flex h-10 w-full items-center justify-center rounded-lg ${on ? 'bg-crm-blue text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`;
        const icon = <g.icon size={18} aria-hidden="true" />;
        return g.onePage ? (
          <Link key={g.key} to={g.links[0].to} aria-label={g.title} title={g.title} aria-current={on ? 'page' : undefined} className={look}>{icon}</Link>
        ) : (
          <button key={g.key} type="button" onClick={() => { setOpened(g.key); toggleMini(); }} aria-label={g.title} title={g.title} className={look}>{icon}</button>
        );
      })}
    </div>
  );

  return (
    <div className="lg:flex lg:items-start lg:gap-6" data-testid="settings-layout">
      {!inside && <aside className={`${atIndex ? 'block' : 'hidden'} shrink-0 lg:block ${mini ? 'lg:w-[60px]' : 'lg:w-64'}`}>
        <h2 className="mb-3 text-xl font-black text-slate-950 dark:text-white lg:hidden">Settings</h2>
        {atIndex && <div className="lg:hidden"><Missing facts={facts} /></div>}
        {mini ? <><div className="lg:hidden">{menu}</div>{small}</> : menu}
      </aside>}

      <section className={`${atIndex ? 'hidden lg:block' : 'block'} min-w-0 flex-1`}>
        {atIndex ? (
          <Overview groups={groups} facts={facts} />
        ) : (
          <>
            <div className={inside ? 'mb-5 sm:flex sm:items-center sm:gap-2' : ''}>
              <Link to={isPlatform ? '/platform/home' : '/settings'} className={`inline-flex h-10 shrink-0 items-center gap-1 pr-3 text-sm font-bold text-crm-blue ${inside ? '' : 'mb-2 lg:hidden'}`}><ChevronLeft size={18} aria-hidden="true" /> {isPlatform ? 'Home' : 'Settings'}</Link>
              {inside && (
                <nav aria-label={inside.title} className="grid min-w-0 grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#2A3042] dark:bg-[#181B26] sm:flex sm:overflow-x-auto">
                  {inside.links.map((l) => {
                    const on = l === here;
                    return (
                      <Link key={l.key} to={l.to} title={l.label} aria-label={l.label} aria-current={on ? 'page' : undefined} className={`flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-1 text-xs font-semibold sm:h-9 sm:text-sm sm:px-3.5 ${on ? 'bg-crm-blue text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white'}`}>
                        <l.icon size={15} className="hidden shrink-0 md:block" aria-hidden="true" /> {l.short || l.label}
                      </Link>
                    );
                  })}
                </nav>
              )}
            </div>
            {inside && <h1 className="sr-only">{here?.label}</h1>}
            <Outlet />
          </>
        )}
      </section>
    </div>
  );
}

/** What is still to fill in, with a button for each */
function Missing({ facts }: { facts: Facts | null }) {
  const left = facts?.todo.filter((t) => !t.done) || [];
  if (!facts?.todo.length) return null;
  if (!left.length)
    return <p className="mb-4 flex items-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200"><Check size={17} aria-hidden="true" /> Everything important is filled in.</p>;
  return (
    <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
      <p className="flex flex-wrap justify-between gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
        <span>{left.length === 1 ? '1 thing' : `${left.length} things`} still to fill in</span>
        <span>{facts.todo.length - left.length} of {facts.todo.length} done</span>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {left.map((t) => (
          <Link key={t.text} to={t.to} className="rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:border-crm-blue hover:text-crm-blue dark:border-amber-500/40 dark:bg-[#181B26] dark:text-white">{t.text}</Link>
        ))}
      </div>
    </div>
  );
}

function Overview({ groups, facts }: { groups: SettingsGroup[]; facts: Facts | null }) {
  return (
    <div>
      <h1 className="mb-4 text-2xl font-black tracking-tight text-slate-900 dark:text-white">Overview</h1>
      <Missing facts={facts} />
      <div className="grid gap-4 xl:grid-cols-2">
        {groups.map((g) => (
          <div key={g.key} className={`${card} p-4`}>
            <h2 className="mb-1 flex items-center gap-2 px-2 text-base font-bold text-slate-900 dark:text-white"><g.icon size={18} className="text-crm-blue" aria-hidden="true" /> {g.title}</h2>
            {g.links.map((l) => (
              <Link key={l.key} to={l.to} className="group flex min-h-[40px] items-center gap-3 rounded-lg px-2 text-sm hover:bg-slate-100 dark:hover:bg-white/5">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{l.label}</span>
                <span className="ml-auto min-w-0 truncate text-right text-slate-600 dark:text-slate-400">{facts?.text[l.key] || ''}</span>
                <ChevronRight size={15} className="shrink-0 text-slate-400 group-hover:text-crm-blue" aria-hidden="true" />
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
