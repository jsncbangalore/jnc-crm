/** All leads in numbers: where they come from, how many were won, the list, and what could not be added. */
import React, { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { leadSourcesApi } from '../../services/api';
import { AccessibleModal } from '../common/AccessibleModal';
import { STAGES } from '../flows/flowModel';
import { Empty, ErrorNote, Loading, Pager, countOf, dayOf, plainBtn, tableBox, tbodyCls, theadCls, timeOf } from '../inventory/inventoryUi';
import { Segments, Strip, usePaged } from './DetailParts';

type SourceKey = 'indiamart' | 'whatsapp' | 'meta' | 'website' | 'other';
interface Counts { total: number; today: number; month: number; won: number; waiting: number }
interface LeadNumbers {
  counts: Counts;
  sources: ({ key: SourceKey } & Counts)[];
  leads: { id: string; customerName: string; customerPhone: string; productName: string | null; productCategory: string | null; status: string; from: SourceKey; createdAt: string; assignedTo: { name: string } | null }[] | null;
  page: number;
  pages: number;
  problems: { id: string; at: string; failed: boolean; text: string }[];
}

const NAMES: Record<SourceKey, string> = { indiamart: 'IndiaMART', whatsapp: 'WhatsApp', meta: 'Facebook', website: 'Website', other: 'Your team' };
const KEYS = Object.keys(NAMES) as SourceKey[];
const stageName = (key: string) => STAGES.find(([k]) => k === key)?.[1] || key;

export function LeadAnalytics() {
  const [params, setParams] = useSearchParams();
  const source: 'all' | SourceKey = KEYS.find((k) => k === params.get('source')) || 'all';
  const load = useCallback((page: number) => leadSourcesApi.overview(source, page), [source]);
  const { data, error, setPage } = usePaged<LeadNumbers>(load, 'The numbers could not be loaded.');
  const [showProblems, setShowProblems] = useState(false);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading..." />;
  const { counts, leads, problems, sources } = data;
  const failed = problems.filter((p) => p.failed).length;

  return (
    <div className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      <Strip items={[['Today', counts.today], ['This month', counts.month], ['Won', counts.won], ['Not contacted', counts.waiting]]} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segments
          label="Where the leads come from" now={source}
          items={[['all', 'All', sources.reduce((n, s) => n + s.total, 0)], ...KEYS.map((k) => [k, NAMES[k], sources.find((s) => s.key === k)?.total || 0] as [SourceKey, string, number])]}
          onChange={(key) => setParams(key === 'all' ? { tab: 'analytics' } : { tab: 'analytics', source: key })}
        />
        {problems.length > 0 && <button type="button" onClick={() => setShowProblems(true)} className={`${plainBtn} ${failed ? '!text-red-700 dark:!text-red-300' : ''}`}><AlertTriangle size={14} aria-hidden="true" /> {failed ? `${failed} not added` : `${problems.length} asked again`}</button>}
      </div>

      {!leads ? (
        <Empty title="You do not have access to Leads" />
      ) : !leads.length ? (
        <Empty title="No leads here yet" />
      ) : (
        <>
          <div className={tableBox}>
            <table className="w-full text-sm">
              <thead className={theadCls}><tr>{['Customer', 'Product', ...(source === 'all' ? ['From'] : []), 'Stage', 'Sales person', 'Date'].map((h) => <th key={h} className="whitespace-nowrap px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead>
              <tbody className={tbodyCls}>
                {leads.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-white/5">
                    <td className="px-4 py-2.5"><Link to={`/leads?lead=${l.id}`} title={l.customerPhone} className="font-semibold text-slate-900 hover:text-crm-blue hover:underline dark:text-white">{l.customerName}</Link></td>
                    <td className="px-4 py-2.5">{l.productName || l.productCategory || '-'}</td>
                    {source === 'all' && <td className="whitespace-nowrap px-4 py-2.5">{NAMES[l.from]}</td>}
                    <td className="whitespace-nowrap px-4 py-2.5">{stageName(l.status)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">{l.assignedTo?.name || 'Nobody'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5" title={timeOf(l.createdAt)}>{dayOf(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end text-sm text-slate-700 dark:text-slate-300"><Pager page={data.page} pages={data.pages} onPage={setPage} /></div>
        </>
      )}

      <AccessibleModal isOpen={showProblems} onClose={() => setShowProblems(false)} title="Last 30 days" subtitle={`${failed} not added, ${countOf(problems.length - failed, 'customer')} asked again`} icon={<AlertTriangle size={18} />}>
        <ul className="divide-y divide-slate-100 px-4 text-sm dark:divide-[#2A3042] sm:px-5">
          {problems.map((p) => (
            <li key={p.id} className="py-3 text-slate-800 dark:text-slate-200">
              <span className="block text-xs text-slate-600 dark:text-slate-400"><b className={p.failed ? 'text-red-700 dark:text-red-300' : ''}>{p.failed ? 'Not added' : 'Asked again'}</b> · {timeOf(p.at)}</span>
              {p.text}
            </li>
          ))}
        </ul>
      </AccessibleModal>
    </div>
  );
}
