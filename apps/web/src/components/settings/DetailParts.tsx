/** The pieces of the detail pages in Settings (flows, lead sources, mail): numbers, views, and lists that load page by page. */
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { flowsApi, leadSourcesApi } from '../../services/api';
import { KINDS, STAGES, StepType } from '../flows/flowModel';
import { Empty, ErrorNote, Loading, Pager, serverMessage, tableBox, tbodyCls, theadCls, timeOf } from '../inventory/inventoryUi';

export const Numbers = ({ items }: { items: [label: string, value: number, bad?: boolean][] }) => (
  <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    {items.map(([label, value, bad]) => (
      <div key={label} className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-[#2A3042] dark:bg-[#181B26]">
        <dt className="text-sm text-slate-600 dark:text-slate-400">{label}</dt>
        <dd className={`text-2xl font-black tabular-nums ${bad && value > 0 ? 'text-red-700 dark:text-red-300' : 'text-slate-900 dark:text-white'}`}>{value.toLocaleString('en-IN')}</dd>
      </div>
    ))}
  </dl>
);

/** The chosen view is in the address (&view=), so Back works and a view can be linked */
export function useView<T extends string>(start: T, all: readonly T[]): T {
  const [params] = useSearchParams();
  const view = params.get('view') as T;
  return all.includes(view) ? view : start;
}

export function Views({ now, items }: { now: string; items: [key: string, label: string][] }) {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const tab = params.get('tab');
  return (
    <nav aria-label="Views" className="flex gap-1 overflow-x-auto border-b border-slate-200 scrollbar-none dark:border-[#2A3042]">
      {items.map(([key, label]) => (
        <Link key={key} to={`${pathname}?${tab ? `tab=${tab}&` : ''}view=${key}`} aria-current={now === key ? 'page' : undefined} className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-bold ${now === key ? 'border-crm-blue text-crm-blue' : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`}>{label}</Link>
      ))}
    </nav>
  );
}

/** Loads one page of something; `load` must stay the same function between renders */
export function usePaged<T>(load: (page: number) => Promise<{ data: T }>, problem: string) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    load(page)
      .then((r) => live && (setData(r.data), setError(null)))
      .catch((err) => live && setError(serverMessage(err, problem)));
    return () => {
      live = false;
    };
  }, [load, page, problem]);
  return { data, error, setPage };
}

interface SourceData {
  counts: { total: number; today: number; month: number; won: number; waiting: number };
  leads: { id: string; leadNumber: string; customerName: string; customerPhone: string; productName: string | null; productCategory: string | null; status: string; createdAt: string; assignedTo: { name: string } | null }[] | null;
  page: number;
  pages: number;
  problems: { id: string; at: string; failed: boolean; text: string }[];
}

const stageName = (key: string) => STAGES.find(([k]) => k === key)?.[1] || key;

/** IndiaMART, Facebook and WhatsApp, Website form: numbers, the leads that came in, the connection and what went wrong */
export function LeadSource({ source, name, children, problems = true }: { source: 'indiamart' | 'meta' | 'website'; name: string; children: React.ReactNode; problems?: boolean }) {
  const load = useCallback((page: number) => leadSourcesApi.overview(source, page), [source]);
  const { data, error, setPage } = usePaged<SourceData>(load, 'The numbers could not be loaded.');
  const failed = data?.problems.filter((p) => p.failed).length || 0;
  const view = useView(data && data.counts.total > 0 && data.leads ? 'leads' : 'connection', ['leads', 'connection', 'problems'] as const);
  if (!data) return error ? <><ErrorNote>{error}</ErrorNote>{children}</> : <Loading label="Loading..." />;
  const { counts, leads } = data;

  return (
    <div className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      <Numbers items={[['Today', counts.today], ['This month', counts.month], ['Won', counts.won], ['Not contacted yet', counts.waiting]]} />
      <Views now={view} items={[['leads', 'Leads'], ['connection', 'Connection'], ...(problems ? [['problems', failed ? `Problems (${failed})` : 'Problems'] as [string, string]] : [])]} />
      {view === 'connection' && children}
      {view === 'leads' &&
        (!leads ? (
          <Empty title="You do not have access to Leads" text="Ask your administrator if you need to see the customers." />
        ) : !leads.length ? (
          <Empty title={`No leads from ${name} yet`} text="They show here as soon as they arrive." />
        ) : (
          <>
            <div className={tableBox}>
              <table className="w-full text-sm">
                <thead className={theadCls}><tr>{['Customer', 'Product', 'Stage', 'Sales person', 'Came in'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2.5 font-bold">{h}</th>)}</tr></thead>
                <tbody className={tbodyCls}>
                  {leads.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2.5"><Link to={`/leads?lead=${l.id}`} className="font-semibold text-crm-blue hover:underline">{l.customerName}</Link><span className="block text-xs text-slate-600 dark:text-slate-400">{l.customerPhone}</span></td>
                      <td className="px-3 py-2.5">{l.productName || l.productCategory || '-'}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">{stageName(l.status)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">{l.assignedTo?.name || 'Nobody'}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">{timeOf(l.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end text-sm text-slate-700 dark:text-slate-300"><Pager page={data.page} pages={data.pages} onPage={setPage} /></div>
          </>
        ))}
      {view === 'problems' &&
        (data.problems.length ? (
          <ul className="space-y-2">
            {data.problems.map((p) => (
              <li key={p.id} className={`rounded-xl border px-4 py-3 text-sm ${p.failed ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200' : 'border-slate-200 bg-white text-slate-800 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-200'}`}>
                <span className="block text-xs opacity-80">{timeOf(p.at)} · {p.failed ? 'Not added' : 'Already in Leads'}</span>
                {p.text}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No problems in the last 30 days" />
        ))}
    </div>
  );
}

interface FlowLogs {
  page: number;
  pages: number;
  items: { id: string; type: StepType; result: 'doing' | 'done' | 'skipped' | 'failed'; detail: string; createdAt: string; run: { flow: { name: string }; lead: { id: string; leadNumber: string; customerName: string } } }[];
}
const RESULT = { doing: 'Not sure if it finished', done: 'Done', skipped: 'Skipped', failed: 'Problem' };

/** What all flows did, newest first */
export function FlowLog({ problems }: { problems?: boolean }) {
  const load = useCallback((page: number) => flowsApi.history(page, problems), [problems]);
  const { data, error, setPage } = usePaged<FlowLogs>(load, 'The history could not be loaded.');
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading label="Loading..." />;
  if (!data.items.length) return <Empty title={problems ? 'No problems' : 'Nothing happened yet'} text={problems ? undefined : 'Turn a flow on. Each step it does shows here.'} />;
  return (
    <>
      <div className={tableBox}>
        <table className="w-full text-sm">
          <thead className={theadCls}><tr>{['When', 'Customer', 'Step', 'Result', 'Flow'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2.5 font-bold">{h}</th>)}</tr></thead>
          <tbody className={tbodyCls}>
            {data.items.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap px-3 py-2.5">{timeOf(l.createdAt)}</td>
                <td className="px-3 py-2.5"><Link to={`/leads?lead=${l.run.lead.id}`} className="font-semibold text-crm-blue hover:underline">{l.run.lead.customerName}</Link></td>
                <td className="px-3 py-2.5"><span className="font-semibold">{KINDS[l.type]?.label || l.type}</span><span className="block max-w-md break-words text-xs text-slate-600 dark:text-slate-400">{l.type === 'wait' && l.detail ? `until ${timeOf(l.detail)}` : l.detail}</span></td>
                <td className={`whitespace-nowrap px-3 py-2.5 ${l.result === 'failed' ? 'font-bold text-red-700 dark:text-red-300' : ''}`}>{RESULT[l.result]}</td>
                <td className="px-3 py-2.5">{l.run.flow.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end text-sm text-slate-700 dark:text-slate-300"><Pager page={data.page} pages={data.pages} onPage={setPage} /></div>
    </>
  );
}

export interface SentMail {
  counts: { today: number; month: number; failed: number };
  page: number;
  pages: number;
  items: { id: string; recipient: string; subject: string | null; status: string; errorMessage: string | null; sentAt: string }[];
}

export function MailLog({ failed }: { failed?: boolean }) {
  const load = useCallback((page: number) => leadSourcesApi.sentMail(page, failed), [failed]);
  const { data, error, setPage } = usePaged<SentMail>(load, 'The emails could not be loaded.');
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading label="Loading..." />;
  if (!data.items.length) return <Empty title={failed ? 'Every email was delivered to the mail server' : 'No emails sent yet'} text={failed ? undefined : 'Invoices, quotations and emails from flows show here.'} />;
  return (
    <>
      <div className={tableBox}>
        <table className="w-full text-sm">
          <thead className={theadCls}><tr>{['When', 'To', 'Subject', 'Result'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2.5 font-bold">{h}</th>)}</tr></thead>
          <tbody className={tbodyCls}>
            {data.items.map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap px-3 py-2.5">{timeOf(m.sentAt)}</td>
                <td className="break-all px-3 py-2.5">{m.recipient}</td>
                <td className="px-3 py-2.5">{m.subject || '-'}</td>
                <td className="px-3 py-2.5">{m.status === 'failed' ? <><b className="text-red-700 dark:text-red-300">Not sent</b><span className="block max-w-xs break-words text-xs text-slate-600 dark:text-slate-400">{m.errorMessage}</span></> : 'Sent'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end text-sm text-slate-700 dark:text-slate-300"><Pager page={data.page} pages={data.pages} onPage={setPage} /></div>
    </>
  );
}
