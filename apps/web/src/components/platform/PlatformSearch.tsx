/**
 * The search box in the platform header: companies, people, feedback and support codes. Ctrl K jumps here.
 * A company or a person opens the company in a side window.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Bug, MessageSquare, Search, User } from 'lucide-react';
import { overviewApi } from '../../services/api';
import { useCompanyPanel } from './CompanyPanel';

interface Result { key: string; icon: React.ElementType; title: string; text: string; go: () => void }

export function PlatformSearch() {
  const navigate = useNavigate();
  const panel = useCompanyPanel();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [pick, setPick] = useState(0);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) { setResults(null); return; }
    const t = setTimeout(() => {
      overviewApi.search(text).then(({ data }) => {
        const done = () => { setOpen(false); setQ(''); };
        setPick(0);
        setResults([
          ...data.companies.map((c: any) => ({ key: 'c' + c.id, icon: Building2, title: c.name, text: `Company ${c.code}${c.status !== 'active' ? ', suspended' : ''}`, go: () => { done(); panel.open(c.id); } })),
          ...data.people.map((p: any) => ({ key: 'p' + p.id, icon: User, title: p.name, text: `${p.email} · ${p.tenant.name}`, go: () => { done(); panel.open(p.tenant.id); } })),
          ...data.feedback.map((f: any) => ({ key: 'f' + f.id, icon: MessageSquare, title: f.text, text: `Feedback from ${f.userName}, ${f.tenant.name}`, go: () => { done(); navigate(`/platform/feedback?id=${f.id}`); } })),
          ...data.errors.map((e: any) => ({ key: 'e' + e.id, icon: Bug, title: e.message, text: `Support code ${e.code}${e.tenant ? `, ${e.tenant.name}` : ''}`, go: () => { done(); navigate(`/platform/errors?search=${encodeURIComponent(e.code)}`); } })),
        ]);
      }).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, navigate, panel]);

  const keys = (e: React.KeyboardEvent) => {
    if (!results?.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setPick((i) => Math.min(i + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setPick((i) => Math.max(i - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); results[pick]?.go(); }
    if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="relative hidden min-w-0 max-w-xl flex-1 md:block">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input ref={input} type="search" value={q} role="combobox" aria-expanded={open && Boolean(results)} aria-controls="platform-search-list" aria-label="Find a company, person or support code"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={keys}
        placeholder="Find a company, person or support code"
        className="h-9 w-full rounded-lg border border-slate-300/80 bg-white pl-8 pr-14 text-sm text-slate-900 placeholder-slate-500 focus:border-crm-blue focus:outline-none focus:ring-1 focus:ring-crm-blue dark:border-[#2A3042] dark:bg-[#1E2230] dark:text-slate-100" />
      <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:border-white/10 dark:bg-black/30">Ctrl K</kbd>
      {open && results && (
        <ul id="platform-search-list" role="listbox" className="absolute left-0 right-0 top-11 z-50 max-h-96 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-[#2A3042] dark:bg-[#181B26]">
          {results.length === 0 ? <li className="px-3 py-3 text-sm text-slate-600 dark:text-slate-400">Nothing found for "{q.trim()}".</li> : results.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === pick}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={r.go} onMouseEnter={() => setPick(i)}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left ${i === pick ? 'bg-crm-blue/10' : ''}`}>
                <r.icon size={16} className="mt-0.5 shrink-0 text-crm-blue" aria-hidden="true" />
                <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{r.title}</span><span className="block truncate text-xs text-slate-600 dark:text-slate-400">{r.text}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
