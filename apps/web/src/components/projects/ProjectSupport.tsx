/** Support of one project: the customer's problems, and everything that ends on a day (contracts, domains, licences). */
import React, { useCallback, useState } from 'react';
import { CalendarClock, LifeBuoy, Pencil, Plus, RotateCw, Trash2 } from 'lucide-react';
import { activitiesApi, projectsApi } from '../../services/api';
import { inr, round2, todayLocal } from '../../utils/billTotals';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, Field, Loading, control, countOf, dayOf, mainBtn, plainBtn, tableBox, tbodyCls, theadCls } from '../inventory/inventoryUi';
import { Person } from './projectUi';
import { FormModal, Nothing, Pill, Tone, daysUntil, heading, iconBtn, linkBtn, soft, useForm, usePeople, useTab } from './workUi';

const PRIORITY: [string, string, Tone][] = [['urgent', 'Urgent', 'red'], ['high', 'High', 'amber'], ['normal', 'Normal', 'grey'], ['low', 'Low', 'grey']];
const STATUS: [string, string, Tone][] = [['open', 'New', 'amber'], ['in_progress', 'Working on it', 'blue'], ['waiting', 'Waiting for customer', 'grey'], ['solved', 'Solved', 'green']];
export const RENEWAL_KIND: Record<string, string> = { support: 'Support contract (AMC)', domain: 'Domain', hosting: 'Hosting', ssl: 'SSL certificate', licence: 'Licence', other: 'Other' };
const full = `${control} w-full`;

interface Request {
  id: string;
  title: string;
  details: string | null;
  priority: string;
  status: string;
  reportedBy: string | null;
  assigneeId: string | null;
  assignee: Person | null;
  solution: string | null;
  solvedAt: string | null;
  createdAt: string;
  hours: number;
  canRemove: boolean;
}
interface Renewal {
  id: string;
  kind: string;
  name: string;
  provider: string | null;
  startDay: string | null;
  endDay: string;
  price: number | null;
  notes: string | null;
  closedAt: string | null;
}
interface SupportData {
  requests: Request[];
  renewals: Renewal[];
  canRenew: boolean;
  canPrice: boolean;
}

export const PriorityPill = ({ priority }: { priority: string }) => {
  const p = PRIORITY.find(([k]) => k === priority);
  return p ? <Pill tone={p[2]}>{p[1]}</Pill> : null;
};

/** "ends in 12 days", "ended 3 days ago" */
export const EndPill = ({ endDay, closed }: { endDay: string; closed?: boolean }) => {
  if (closed) return <Pill tone="grey">Not renewed</Pill>;
  const left = daysUntil(todayLocal(), endDay);
  if (left < 0) return <Pill tone="red">Ended {countOf(-left, 'day')} ago</Pill>;
  if (left === 0) return <Pill tone="red">Ends today</Pill>;
  return <Pill tone={left <= 7 ? 'red' : left <= 60 ? 'amber' : 'green'}>{countOf(left, 'day')} left</Pill>;
};

function RequestModal({ projectId, request, people, onClose, onSaved }: { projectId: string; request: Request | null; people: Person[]; onClose: () => void; onSaved: () => void }) {
  const { form, set, dirty } = useForm({
    title: request?.title || '', details: request?.details || '', priority: request?.priority || 'normal', status: request?.status || 'open', reportedBy: request?.reportedBy || '', assigneeId: request?.assigneeId || '', solution: request?.solution || '',
  });
  const save = async () => {
    if (!form.title.trim()) return 'Enter the problem.';
    if (request) await projectsApi.changeRequest(projectId, request.id, form);
    else await projectsApi.addRequest(projectId, form);
    onSaved();
  };
  return (
    <FormModal title={request ? 'Support request' : 'New support request'} icon={<LifeBuoy size={20} />} dirty={dirty} onSave={save} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Problem" wide><input maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Example: Contact form does not send" className={full} /></Field>
        <Field label="Details" wide><textarea rows={3} maxLength={4000} value={form.details} onChange={(e) => set({ details: e.target.value })} className={full} /></Field>
        <Field label="Priority"><select value={form.priority} onChange={(e) => set({ priority: e.target.value })} className={full}>{PRIORITY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Status"><select value={form.status} onChange={(e) => set({ status: e.target.value })} className={full}>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Told by" hint="The customer's person"><input maxLength={120} value={form.reportedBy} onChange={(e) => set({ reportedBy: e.target.value })} className={full} /></Field>
        <Field label="For">
          <select value={form.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })} className={full}>
            <option value="">Nobody yet</option>
            {form.assigneeId && !people.some((p) => p.id === form.assigneeId) && <option value={form.assigneeId}>{request?.assignee?.name || 'Former user'}</option>}
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        {(request || form.status === 'solved') && <Field label="What was done" wide><textarea rows={2} maxLength={4000} value={form.solution} onChange={(e) => set({ solution: e.target.value })} className={full} /></Field>}
      </div>
    </FormModal>
  );
}

function TimeModal({ projectId, request, onClose, onSaved }: { projectId: string; request: Request; onClose: () => void; onSaved: () => void }) {
  const { form, set, dirty } = useForm({ workDone: request.title, hours: '', chargeable: true });
  const save = async () => {
    if (!form.workDone.trim()) return 'Enter what you did.';
    if (!(Number(form.hours) > 0)) return 'Enter the hours.';
    await activitiesApi.createEntry(projectId, { workDone: form.workDone.trim(), hours: Number(form.hours), chargeable: form.chargeable, requestId: request.id });
    onSaved();
  };
  return (
    <FormModal title="Add my time" icon={<LifeBuoy size={20} />} label="Add time" dirty={dirty} onSave={save} onClose={onClose}>
      <p className={`text-sm ${soft}`}>It also shows in your Daily Activities of today.</p>
      <Field label="What did you do?"><input maxLength={1000} value={form.workDone} onChange={(e) => set({ workDone: e.target.value })} className={full} /></Field>
      <Field label="Hours"><input type="number" min="0.25" max="24" step="0.25" inputMode="decimal" value={form.hours} onChange={(e) => set({ hours: e.target.value })} className={`${control} w-32`} /></Field>
      <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100"><input type="checkbox" checked={form.chargeable} onChange={(e) => set({ chargeable: e.target.checked })} className="h-4 w-4" /> The customer pays for this time</label>
    </FormModal>
  );
}

function RenewalModal({ projectId, renewal, canPrice, onClose, onSaved }: { projectId: string; renewal: Renewal | null; canPrice: boolean; onClose: () => void; onSaved: () => void }) {
  const { form, set, dirty } = useForm({
    kind: renewal?.kind || 'support', name: renewal?.name || '', provider: renewal?.provider || '', startDay: renewal?.startDay || '', endDay: renewal?.endDay || '', price: renewal?.price == null ? '' : String(renewal.price), notes: renewal?.notes || '', closed: Boolean(renewal?.closedAt),
  });
  const save = async () => {
    if (!form.name.trim()) return 'Enter the name.';
    if (!form.endDay) return 'Enter the end day.';
    const { price, closed, ...rest } = form;
    const data = { ...rest, ...(canPrice ? { price: price === '' ? null : round2(Number(price)) } : {}), ...(renewal ? { closed } : {}) };
    if (renewal) await projectsApi.changeRenewal(projectId, renewal.id, data);
    else await projectsApi.addRenewal(projectId, data);
    onSaved();
  };
  return (
    <FormModal title={renewal ? 'Change contract or licence' : 'Add contract or licence'} icon={<CalendarClock size={20} />} dirty={dirty} onSave={save} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What is it?"><select value={form.kind} onChange={(e) => set({ kind: e.target.value })} className={full}>{Object.entries(RENEWAL_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Name"><input maxLength={200} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder={form.kind === 'domain' ? 'Example: customername.in' : form.kind === 'support' ? 'Yearly support' : ''} className={full} /></Field>
        <Field label="Start"><input type="date" value={form.startDay} onChange={(e) => set({ startDay: e.target.value })} className={full} /></Field>
        <Field label="End"><input type="date" value={form.endDay} onChange={(e) => set({ endDay: e.target.value })} className={full} /></Field>
        <Field label="Bought from"><input maxLength={120} value={form.provider} onChange={(e) => set({ provider: e.target.value })} className={full} /></Field>
        {canPrice && <Field label="Customer pays, without GST (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={(e) => set({ price: e.target.value })} className={full} /></Field>}
        <Field label="Notes" wide hint="Do not write passwords here. Keep them in a password manager."><textarea rows={2} maxLength={2000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} className={full} /></Field>
        {renewal && <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100 sm:col-span-2"><input type="checkbox" checked={form.closed} onChange={(e) => set({ closed: e.target.checked })} className="h-4 w-4" /> It will not be renewed. Stop the reminders.</label>}
      </div>
    </FormModal>
  );
}

/** One year later, the day before for 29 February */
const yearLater = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

function RenewModal({ projectId, renewal, canPrice, onClose, onSaved }: { projectId: string; renewal: Renewal; canPrice: boolean; onClose: () => void; onSaved: () => void }) {
  const priced = canPrice && Boolean(renewal.price);
  const { form, set, dirty } = useForm({ endDay: yearLater(renewal.endDay), charge: priced });
  const save = async () => {
    if (!form.endDay) return 'Enter the new end day.';
    await projectsApi.renew(projectId, renewal.id, form);
    onSaved();
  };
  return (
    <FormModal title={`Renew ${renewal.name}`} icon={<RotateCw size={20} />} label="Renew" dirty={dirty} onSave={save} onClose={onClose}>
      <p className="text-sm text-slate-800 dark:text-slate-200">Now it ends on {dayOf(renewal.endDay)}.</p>
      <Field label="New end day"><input type="date" value={form.endDay} onChange={(e) => set({ endDay: e.target.value })} className={`${control} w-48`} /></Field>
      {priced && <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100"><input type="checkbox" checked={form.charge} onChange={(e) => set({ charge: e.target.checked })} className="h-4 w-4" /> Put {inr(renewal.price!)} on the list of invoices to make</label>}
    </FormModal>
  );
}

export function ProjectSupport({ projectId, write, onChanged }: { projectId: string; write: boolean; onChanged: () => void }) {
  const call = useCallback(() => projectsApi.support(projectId), [projectId]);
  const { data, error, reload, change } = useTab<SupportData>(call, 'The support of this project could not be loaded.');
  const people = usePeople(write);
  const [open, setOpen] = useState<{ kind: 'request'; item: Request | null } | { kind: 'time'; item: Request } | { kind: 'renewal'; item: Renewal | null } | { kind: 'renew'; item: Renewal } | null>(null);
  const [solved, setSolved] = useState(false);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading support" />;

  const close = () => setOpen(null);
  const saved = () => {
    close();
    void reload();
    onChanged();
  };
  const run = async (fn: () => Promise<unknown>, failed: string) => {
    if (await change(fn, failed)) onChanged();
  };
  const order = (r: Request) => PRIORITY.findIndex(([k]) => k === r.priority);
  const requests = data.requests.filter((r) => solved || r.status !== 'solved').sort((a, b) => Number(a.status === 'solved') - Number(b.status === 'solved') || order(a) - order(b));
  const canRenew = data.canRenew && write;

  return (
    <div className="space-y-6">
      <ErrorNote>{error}</ErrorNote>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={heading}>Support requests</h2>
          <span className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100"><input type="checkbox" checked={solved} onChange={(e) => setSolved(e.target.checked)} className="h-4 w-4" /> Also solved</label>
            {write && <button type="button" onClick={() => setOpen({ kind: 'request', item: null })} className={mainBtn}><Plus size={15} /> New request</button>}
          </span>
        </div>
        {requests.length ? (
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="flex flex-wrap items-center gap-2 font-semibold"><span className="break-words">{r.title}</span> <PriorityPill priority={r.priority} /></p>
                  {r.details && <p className={`whitespace-pre-wrap break-words text-xs ${soft}`}>{r.details}</p>}
                  {r.solution && <p className="whitespace-pre-wrap break-words text-xs">Done: {r.solution}</p>}
                  <p className={`text-xs ${soft}`}>{[dayOf(r.createdAt), r.reportedBy && `told by ${r.reportedBy}`, r.assignee?.name || 'Nobody yet', r.hours > 0 && countOf(r.hours, 'hour')].filter(Boolean).join(' · ')}</p>
                </div>
                {write ? (
                  <span className="flex flex-wrap items-center gap-1">
                    <select aria-label={`Status of ${r.title}`} value={r.status} onChange={(e) => (e.target.value === 'solved' ? setOpen({ kind: 'request', item: { ...r, status: 'solved' } }) : run(() => projectsApi.changeRequest(projectId, r.id, { status: e.target.value }), 'It could not be changed.'))} className={`${control} !py-1`}>
                      {STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <button type="button" onClick={() => setOpen({ kind: 'time', item: r })} className={`${plainBtn} !py-1`}>Add my time</button>
                    <button type="button" onClick={() => setOpen({ kind: 'request', item: r })} aria-label={`Change ${r.title}`} className={`${iconBtn} hover:text-crm-blue`}><Pencil size={14} /></button>
                    {r.canRemove && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (await askConfirm({ title: 'Delete this request?', text: `${r.title}${r.hours ? '\n\nThe hours stay with the project.' : ''}`, yes: 'Delete', danger: true })) await run(() => projectsApi.removeRequest(projectId, r.id), 'It could not be deleted.');
                        }}
                        aria-label={`Delete ${r.title}`}
                        className={`${iconBtn} hover:text-red-600`}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </span>
                ) : (
                  <Pill tone={STATUS.find(([k]) => k === r.status)?.[2] || 'grey'}>{STATUS.find(([k]) => k === r.status)?.[1]}</Pill>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Nothing>{data.requests.length ? 'Everything is solved.' : 'No support requests yet.'}</Nothing>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={heading}>Contracts, domains and licences</h2>
          {canRenew && <button type="button" onClick={() => setOpen({ kind: 'renewal', item: null })} className={plainBtn}><Plus size={15} /> Add</button>}
        </div>
        {data.renewals.length ? (
          <div className={tableBox}>
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Ends</th>
                  {data.canPrice && <th className="px-3 py-2.5 text-right">Price</th>}
                  <th className="w-40"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {data.renewals.map((r) => (
                  <tr key={r.id}>
                    <td className="min-w-40 px-3 py-2.5 align-top">
                      <span className="break-words font-semibold">{r.name}</span>
                      <span className={`block text-xs ${soft}`}>{[RENEWAL_KIND[r.kind], r.provider].filter(Boolean).join(' · ')}</span>
                      {r.notes && <span className={`block whitespace-pre-wrap break-words text-xs ${soft}`}>{r.notes}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 align-top"><span className="block">{dayOf(r.endDay)}</span><EndPill endDay={r.endDay} closed={Boolean(r.closedAt)} /></td>
                    {data.canPrice && <td className="whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums">{r.price == null ? '-' : inr(r.price)}</td>}
                    <td className="px-2 py-2 align-top">
                      {canRenew && (
                        <span className="flex items-center justify-end">
                          <button type="button" onClick={() => setOpen({ kind: 'renew', item: r })} className={`px-2 ${linkBtn}`}>Renew</button>
                          <button type="button" onClick={() => setOpen({ kind: 'renewal', item: r })} aria-label={`Change ${r.name}`} className={`${iconBtn} hover:text-crm-blue`}><Pencil size={14} /></button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await askConfirm({ title: `Delete ${r.name}?`, text: 'There are no more reminders for it.', yes: 'Delete', danger: true })) await run(() => projectsApi.removeRenewal(projectId, r.id), 'It could not be deleted.');
                            }}
                            aria-label={`Delete ${r.name}`}
                            className={`${iconBtn} hover:text-red-600`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Nothing>Add the yearly support, the domain, the hosting or a licence. You get a reminder 60, 30 and 7 days before it ends.</Nothing>
        )}
      </section>

      {open?.kind === 'request' && <RequestModal projectId={projectId} request={open.item} people={people} onClose={close} onSaved={saved} />}
      {open?.kind === 'time' && <TimeModal projectId={projectId} request={open.item} onClose={close} onSaved={saved} />}
      {open?.kind === 'renewal' && <RenewalModal projectId={projectId} renewal={open.item} canPrice={data.canPrice} onClose={close} onSaved={saved} />}
      {open?.kind === 'renew' && <RenewModal projectId={projectId} renewal={open.item} canPrice={data.canPrice} onClose={close} onSaved={saved} />}
    </div>
  );
}
