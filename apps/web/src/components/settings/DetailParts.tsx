/** The pieces of the Leads and email pages (analytics, flows, lead sources, mail): one look for all of them. */
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { flowsApi, leadSourcesApi } from '../../services/api';
import { KINDS, StepType } from '../flows/flowModel';
import { Empty, ErrorNote, Loading, Pager, control, plainBtn, serverMessage, tableBox, tbodyCls, theadCls, timeOf } from '../inventory/inventoryUi';

export const card = 'rounded-2xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#181B26]';
export const iconBtn = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white';

/** A few numbers in one line */
export const Strip = ({ items }: { items: [label: string, value: number, bad?: boolean][] }) => (
  <dl className={`${card} grid grid-cols-2 gap-px overflow-hidden !bg-slate-200 dark:!bg-[#2A3042] ${items.length === 3 ? 'grid-cols-3' : 'sm:grid-cols-4'}`}>
    {items.map(([label, value, bad]) => (
      <div key={label} className="bg-white px-4 py-3 dark:bg-[#181B26] sm:px-5">
        <dd className={`text-2xl font-bold tabular-nums ${bad && value > 0 ? 'text-red-700 dark:text-red-300' : 'text-slate-900 dark:text-white'}`}>{value.toLocaleString('en-IN')}</dd>
        <dt className="text-xs text-slate-600 dark:text-slate-400">{label}</dt>
      </div>
    ))}
  </dl>
);

/** A small choice between a few views, in one bar */
export function Segments<T extends string>({ label, now, items, onChange }: { label: string; now: T; items: [key: T, label: string, count?: number][]; onChange: (key: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1 scrollbar-none dark:bg-white/5">
      {items.map(([key, text, count]) => (
        <button key={key} type="button" aria-pressed={now === key} onClick={() => onChange(key)} className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold ${now === key ? 'bg-white text-slate-900 shadow-sm dark:bg-[#2A3042] dark:text-white' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`}>
          {text}{count !== undefined && <span className="text-xs tabular-nums opacity-70">{count.toLocaleString('en-IN')}</span>}
        </button>
      ))}
    </div>
  );
}

/** Is it connected, in one line; what can be done is on the right */
export const StatusBar = ({ good, title, text, children, testId }: { good: boolean; title: string; text?: string; children?: React.ReactNode; testId?: string }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3" data-testid={testId}>
    <div className="flex min-w-0 items-center gap-3">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${good ? 'bg-emerald-500 ring-emerald-500/20' : 'bg-amber-500 ring-amber-500/20'}`} aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-base font-bold text-slate-900 dark:text-white">{title}</p>
        {text && <p className="text-sm text-slate-600 dark:text-slate-400">{text}</p>}
      </div>
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);

export const GoodNote = ({ children }: { children?: React.ReactNode }) =>
  children ? <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{children}</p> : null;

/** Something to copy. `secret` is the part that stays hidden until the eye is pressed. */
export function CopyField({ label, value, secret, onError }: { label: string; value: string; secret?: string; onError: (m: string) => void }) {
  const [done, setDone] = useState(false);
  const [show, setShow] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(value).then(
      () => {
        setDone(true);
        setTimeout(() => setDone(false), 2500);
      },
      () => onError('It could not be copied. Select the text and copy it by hand.'),
    );
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-slate-800 dark:text-slate-200">{label}</p>
      <div className="flex gap-2">
        <input type="text" readOnly aria-label={label} value={secret && !show ? value.replace(secret, '•'.repeat(12)) : value} onFocus={(e) => e.currentTarget.select()} className={`${control} min-w-0 flex-1 truncate font-mono text-xs`} />
        {secret && <button type="button" onClick={() => setShow(!show)} disabled={!value} aria-label={show ? 'Hide' : 'Show all of it'} title={show ? 'Hide' : 'Show all of it'} className={iconBtn}>{show ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>}
        <button type="button" onClick={copy} disabled={!value} className={plainBtn}>{done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} {done ? 'Copied' : 'Copy'}</button>
      </div>
    </div>
  );
}

export const Switch = ({ on, label, disabled, onClick, testId }: { on: boolean; label: string; disabled?: boolean; onClick: () => void; testId?: string }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} title={on ? 'On' : 'Off'} disabled={disabled} onClick={onClick} data-testid={testId} className="flex min-h-[36px] items-center gap-2 text-sm font-semibold text-slate-900 disabled:opacity-50 dark:text-white">
    <span className={`relative h-6 w-11 rounded-full transition-colors ${on ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-600'}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-[left] ${on ? 'left-[22px]' : 'left-0.5'}`} /></span>
    <span className="w-6 text-left">{on ? 'On' : 'Off'}</span>
  </button>
);

export const HowStep = ({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-crm-blue text-xs font-bold text-white">{n}</span>
    <div className="min-w-0 flex-1 space-y-2 text-sm text-slate-700 dark:text-slate-300">
      <p className="font-bold leading-6 text-slate-900 dark:text-white">{title}</p>
      {children}
    </div>
  </li>
);

/** Loads one page of something; `load` must stay the same function between renders */
export function usePaged<T>(load: (page: number) => Promise<{ data: T }>, problem: string) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setPage(1), [load]);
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
                <td className="whitespace-nowrap px-3 py-2.5">{m.recipient}</td>
                <td className="min-w-[220px] px-3 py-2.5">{m.subject || '-'}</td>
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
