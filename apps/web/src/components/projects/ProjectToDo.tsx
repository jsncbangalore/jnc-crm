/** Across all projects: invoices to make, contracts that end soon, open support requests. */
import React from 'react';
import { Link } from 'react-router-dom';
import { inr } from '../../utils/billTotals';
import { ErrorNote, Loading, dayOf, mainBtn } from '../inventory/inventoryUi';
import { useInvoiceMaker } from './ProjectMoney';
import { EndPill, PriorityPill, RENEWAL_KIND } from './ProjectSupport';
import { Nothing, Saved, heading, linkBtn, soft } from './workUi';

export interface ToDo {
  canBill: boolean;
  invoices: { chargeId: string; period: string; day: string; title: string; amount: number; taxRate: number; projectId: string; project: string; customer: string | null }[];
  renewals: { id: string; kind: string; name: string; endDay: string; projectId: string; project: string; customer: string | null }[];
  requests: { id: string; title: string; priority: string; status: string; createdAt: string; assignee: { name: string } | null; project: { id: string; name: string } }[];
}

export const toDoCount = (t: ToDo | null) => (t ? t.invoices.length + t.renewals.length + t.requests.length : 0);

const list = 'divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100';
const row = 'flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5';

export function ProjectToDo({ data, error, notice, onNotice, onError, reload }: {
  data: ToDo | null;
  error: string | null;
  notice: string;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  reload: () => void;
}) {
  const maker = useInvoiceMaker((message) => {
    onNotice(message);
    reload();
  }, onError);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading" />;
  return (
    <div className="space-y-6">
      <ErrorNote>{error}</ErrorNote>
      <Saved>{notice}</Saved>
      {!toDoCount(data) && <Nothing>Nothing to do. Finished steps, monthly invoices, contracts that end within 60 days and support requests show here.</Nothing>}
      {data.invoices.length > 0 && (
        <section className="space-y-2">
          <h2 className={heading}>Invoices to make ({data.invoices.length})</h2>
          <ul className={list}>
            {data.invoices.map((i) => (
              <li key={i.chargeId + i.period} className={row}>
                <div className="min-w-0 flex-1 basis-52">
                  <Link to={`/projects/${i.projectId}?tab=money`} className="break-words font-semibold hover:text-crm-blue">{i.title}</Link>
                  <p className={`text-xs ${soft}`}>{[i.customer, i.project, dayOf(i.day)].filter(Boolean).join(' · ')}</p>
                </div>
                <span className="tabular-nums"><strong>{inr(i.amount)}</strong> <span className={`text-xs ${soft}`}>+ {i.taxRate}% GST</span></span>
                {maker.allowed && <button type="button" disabled={maker.busy} onClick={() => maker.make(i.projectId, i.chargeId, i.period)} className={`${mainBtn} !py-1.5`}>Make invoice</button>}
              </li>
            ))}
          </ul>
          <p className={`text-xs ${soft}`}>The invoice opens filled in. Check it and save it: it gets its number only then.</p>
        </section>
      )}
      {data.renewals.length > 0 && (
        <section className="space-y-2">
          <h2 className={heading}>Ends soon ({data.renewals.length})</h2>
          <ul className={list}>
            {data.renewals.map((r) => (
              <li key={r.id} className={row}>
                <div className="min-w-0 flex-1 basis-52">
                  <span className="break-words font-semibold">{r.name}</span>
                  <p className={`text-xs ${soft}`}>{[RENEWAL_KIND[r.kind], r.customer, r.project, dayOf(r.endDay)].filter(Boolean).join(' · ')}</p>
                </div>
                <EndPill endDay={r.endDay} />
                <Link to={`/projects/${r.projectId}?tab=support`} className={linkBtn}>Open</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.requests.length > 0 && (
        <section className="space-y-2">
          <h2 className={heading}>Open support requests ({data.requests.length})</h2>
          <ul className={list}>
            {data.requests.map((r) => (
              <li key={r.id} className={row}>
                <div className="min-w-0 flex-1 basis-52">
                  <span className="break-words font-semibold">{r.title}</span>
                  <p className={`text-xs ${soft}`}>{[r.project.name, dayOf(r.createdAt), r.assignee?.name || 'Nobody yet'].join(' · ')}</p>
                </div>
                <PriorityPill priority={r.priority} />
                <Link to={`/projects/${r.project.id}?tab=support`} className={linkBtn}>Open</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {maker.modal}
    </div>
  );
}
