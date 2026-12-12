/** Money of one project: what the customer pays, the invoices to make, and for administrators and accountants the costs and the profit. */
import React, { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { IndianRupee, Pencil, Plus, Trash2, X } from 'lucide-react';
import { projectsApi } from '../../services/api';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { inr, round2, todayLocal } from '../../utils/billTotals';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, Field, Loading, control, countOf, dayOf, mainBtn, plainBtn, serverMessage, tableBox, tbodyCls, theadCls } from '../inventory/inventoryUi';
import type { DocumentPrefill } from '../invoices/CreateDocumentModal';
import { StaffCostsModal } from './StaffCosts';
import { Card, FormModal, Nothing, Pill, Saved, box, heading, iconBtn, late, linkBtn, soft, useForm, useTab } from './workUi';

const CreateDocumentModal = lazy(() => import('../invoices/CreateDocumentModal'));
const GST = [0, 5, 12, 18, 28, 40];
const REPEAT: [string, string][] = [['', 'Once'], ['month', 'Every month'], ['quarter', 'Every 3 months'], ['year', 'Every year']];
const REPEAT_WORD: Record<string, string> = { month: 'a month', quarter: 'every 3 months', year: 'a year' };
const full = `${control} w-full`;
/** SAC codes most companies use. The person can change them. */
const usualSac = (type: string | null) => (type === 'marketing' ? '998361' : type === 'it' ? '998314' : '');

interface Charge {
  id: string;
  title: string;
  amount: number;
  taxRate: number;
  hsnCode: string | null;
  repeat: 'month' | 'quarter' | 'year' | null;
  startDay: string | null;
  endDay: string | null;
  doneAt: string | null;
  adMoney: boolean;
  due: string[];
  next: string | null;
  settled: boolean;
  invoices: { period: string; skipped: boolean; invoice: { id: string; invoiceNumber: string; invoiceDate: string; totalAmount: number; paymentStatus: string; isVoided: boolean } | null }[];
}
interface Money {
  invoiced: number;
  adMoney: number;
  invoicedWithGst: number;
  received: number;
  due: number;
  hours: number;
  budget: number | null;
  quoted: { count: number; amount: number };
  ordered: { count: number; amount: number };
  adSpend: number;
  charges: Charge[];
  costs: { components: number; bills: number; work: number; cost: number; profit: number; noCost: string[] } | null;
}

/** Opens the invoice form already filled in. After it is saved, the step or month remembers its invoice. */
export function useInvoiceMaker(onDone: (message: string) => void, onError: (message: string) => void) {
  const { canCreateEdit } = useAllowedPages();
  const [open, setOpen] = useState<{ projectId: string; chargeId: string; period: string; prefill: DocumentPrefill } | null>(null);
  const [busy, setBusy] = useState(false);
  const make = async (projectId: string, chargeId: string, period: string) => {
    setBusy(true);
    try {
      setOpen({ projectId, chargeId, period, prefill: (await projectsApi.chargeInvoiceValues(projectId, chargeId, period)).data });
    } catch (err) {
      onError(serverMessage(err, 'The invoice could not be prepared.'));
    }
    setBusy(false);
  };
  const created = async (doc: any) => {
    if (!open) return;
    const number = doc?.invoiceNumber || 'The document';
    try {
      await projectsApi.settleCharge(open.projectId, open.chargeId, { period: open.period, invoiceId: String(doc?.id || '') });
      onDone(`${number} was made.`);
    } catch (err) {
      onError(`${number} was saved, but this still shows as not invoiced. ${serverMessage(err, '')}`);
    }
  };
  const modal = open && (
    <Suspense fallback={null}>
      <CreateDocumentModal isOpen prefill={open.prefill} onClose={() => setOpen(null)} onCreated={(doc: any) => void created(doc)} />
    </Suspense>
  );
  return { make, busy, modal, allowed: canCreateEdit('invoices') };
}

function ChargeModal({ projectId, type, charge, onClose, onSaved }: { projectId: string; type: string | null; charge: Charge | null; onClose: () => void; onSaved: () => void }) {
  const { form, set, dirty } = useForm({
    title: charge?.title || '',
    amount: charge ? String(charge.amount) : '',
    taxRate: String(charge?.taxRate ?? 18),
    hsnCode: charge ? charge.hsnCode || '' : usualSac(type),
    repeat: charge?.repeat || '',
    startDay: charge?.startDay || (charge ? '' : todayLocal()),
    endDay: charge?.endDay || '',
    adMoney: charge?.adMoney || false,
  });
  // Invoices were already made: their days must stay as they are
  const locked = Boolean(charge?.invoices.some((i) => i.skipped || (i.invoice && !i.invoice.isVoided)));
  const save = async () => {
    if (!form.title.trim()) return 'Enter what the customer pays for.';
    if (!(Number(form.amount) > 0)) return 'Enter the amount.';
    if (form.repeat && !form.startDay) return 'Enter the day of the first invoice.';
    const data = { ...form, title: form.title.trim(), amount: round2(Number(form.amount)), taxRate: Number(form.taxRate), hsnCode: form.hsnCode.trim(), endDay: form.repeat ? form.endDay : '' };
    if (charge) await projectsApi.changeCharge(projectId, charge.id, data);
    else await projectsApi.addCharges(projectId, [data]);
    onSaved();
  };
  return (
    <FormModal title={charge ? 'Change amount' : 'Add amount'} icon={<IndianRupee size={20} />} dirty={dirty} onSave={save} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What the customer pays for" wide><input maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Example: Home page design" className={full} /></Field>
        <Field label="Amount without GST (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} className={full} /></Field>
        <Field label="GST">
          <select value={form.taxRate} onChange={(e) => set({ taxRate: e.target.value })} className={full}>
            {[...new Set([...GST, Number(form.taxRate)])].map((g) => <option key={g} value={g}>{g}%</option>)}
          </select>
        </Field>
        <Field label="How often">
          <select value={form.repeat} disabled={locked} onChange={(e) => set({ repeat: e.target.value as Charge['repeat'] & string })} className={full}>
            {REPEAT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label={form.repeat ? 'First invoice on' : 'Planned day'}><input type="date" value={form.startDay} disabled={locked} onChange={(e) => set({ startDay: e.target.value })} className={full} /></Field>
        {form.repeat && <Field label="Last day" hint="Leave empty when it goes on."><input type="date" value={form.endDay} onChange={(e) => set({ endDay: e.target.value })} className={full} /></Field>}
        <Field label="HSN or SAC code" hint="Printed on the invoice. Ask your accountant if you are not sure."><input maxLength={8} inputMode="numeric" value={form.hsnCode} onChange={(e) => set({ hsnCode: e.target.value })} className={full} /></Field>
        {(type === 'marketing' || form.adMoney) && (
          <label className="flex items-start gap-2 text-sm text-slate-900 dark:text-slate-100 sm:col-span-2">
            <input type="checkbox" checked={form.adMoney} onChange={(e) => set({ adMoney: e.target.checked })} className="mt-0.5 h-4 w-4" />
            This is advertising money for Google, Meta and others, not our own fee
          </label>
        )}
      </div>
    </FormModal>
  );
}

/** One total, split in steps: 30% start, 40% demo, 30% go live */
function StepsModal({ projectId, type, total: start, onClose, onSaved }: { projectId: string; type: string | null; total: number; onClose: () => void; onSaved: () => void }) {
  const { form, set, dirty } = useForm({
    total: start ? String(start) : '',
    taxRate: '18',
    hsnCode: usualSac(type),
    steps: [{ title: 'Start of work', percent: '30' }, { title: 'Demo shown', percent: '40' }, { title: 'Go live', percent: '30' }],
  });
  const total = Number(form.total) || 0;
  const sum = round2(form.steps.reduce((s, x) => s + (Number(x.percent) || 0), 0));
  const amounts = useMemo(() => {
    const out = form.steps.map((s) => round2((total * (Number(s.percent) || 0)) / 100));
    if (sum === 100 && out.length) out[out.length - 1] = round2(total - out.slice(0, -1).reduce((s, n) => s + n, 0)); // the steps always add up
    return out;
  }, [form.steps, total, sum]);
  const step = (i: number, change: Partial<{ title: string; percent: string }>) => set({ steps: form.steps.map((s, n) => (n === i ? { ...s, ...change } : s)) });
  const save = async () => {
    if (!(total > 0)) return 'Enter the total.';
    if (form.steps.some((s) => !s.title.trim())) return 'Enter a name for each step.';
    if (amounts.some((a) => !(a > 0))) return 'Each step needs a percent.';
    if (sum !== 100) return `The steps add up to ${sum}%. They must be 100%.`;
    await projectsApi.addCharges(projectId, form.steps.map((s, i) => ({ title: s.title.trim(), amount: amounts[i], taxRate: Number(form.taxRate), hsnCode: form.hsnCode.trim() })));
    onSaved();
  };
  return (
    <FormModal title="Split a total into steps" icon={<IndianRupee size={20} />} label="Add steps" width="max-w-xl" dirty={dirty} onSave={save} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Total without GST (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.total} onChange={(e) => set({ total: e.target.value })} className={full} /></Field>
        <Field label="GST"><select value={form.taxRate} onChange={(e) => set({ taxRate: e.target.value })} className={full}>{GST.map((g) => <option key={g} value={g}>{g}%</option>)}</select></Field>
        <Field label="HSN or SAC code"><input maxLength={8} inputMode="numeric" value={form.hsnCode} onChange={(e) => set({ hsnCode: e.target.value })} className={full} /></Field>
      </div>
      <ul className="space-y-2">
        {form.steps.map((s, i) => (
          <li key={i} className="flex items-center gap-2 text-sm">
            <input aria-label={`Name of step ${i + 1}`} maxLength={200} value={s.title} onChange={(e) => step(i, { title: e.target.value })} className={`${control} min-w-0 flex-1`} />
            <input aria-label={`Percent of step ${i + 1}`} type="number" min="0" max="100" step="any" inputMode="decimal" value={s.percent} onChange={(e) => step(i, { percent: e.target.value })} className={`${control} w-20 text-right`} />
            <span className={soft}>%</span>
            <span className="w-24 text-right tabular-nums text-slate-900 dark:text-slate-100">{inr(amounts[i])}</span>
            <button type="button" disabled={form.steps.length < 2} onClick={() => set({ steps: form.steps.filter((_, n) => n !== i) })} aria-label={`Remove step ${i + 1}`} className={`${iconBtn} hover:text-red-600 disabled:opacity-30`}><X size={14} /></button>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between text-sm">
        <button type="button" onClick={() => set({ steps: [...form.steps, { title: '', percent: String(Math.max(0, round2(100 - sum))) }] })} className={plainBtn}><Plus size={14} /> Add step</button>
        <span className={sum === 100 ? soft : late}>{sum}% of the total</span>
      </div>
    </FormModal>
  );
}

const When = ({ c }: { c: Charge }) => {
  if (c.repeat) {
    return (
      <>
        {c.next ? `Next on ${dayOf(c.next)}` : 'No more invoices'}
        {c.endDay && c.next && `, last day ${dayOf(c.endDay)}`}
      </>
    );
  }
  return <>{c.startDay ? `Planned ${dayOf(c.startDay)}` : 'No day planned'}</>;
};

export function ProjectMoney({ projectId, projectName, type, write, onChanged }: { projectId: string; projectName: string; type: string | null; write: boolean; onChanged: () => void }) {
  const call = useCallback(() => projectsApi.money(projectId), [projectId]);
  const { data, error, setError, reload, change } = useTab<Money>(call, 'The money of this project could not be loaded.');
  const [edit, setEdit] = useState<{ charge: Charge | null } | null>(null);
  const [steps, setSteps] = useState(false);
  const [staff, setStaff] = useState(false);
  const [notice, setNotice] = useState('');
  const done = (message: string) => {
    setNotice(message);
    void reload();
    onChanged();
  };
  const maker = useInvoiceMaker(done, setError);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading the money" />;

  const run = async (fn: () => Promise<unknown>, failed: string) => {
    setNotice('');
    if (await change(fn, failed)) onChanged();
  };
  const remove = async (c: Charge) => {
    if (await askConfirm({ title: `Delete "${c.title}"?`, text: `${inr(c.amount)} is no longer on the list of ${projectName}.`, yes: 'Delete', danger: true })) await run(() => projectsApi.removeCharge(projectId, c.id), 'It could not be deleted.');
  };
  const skip = async (c: Charge, period: string) => {
    const yes = await askConfirm({ title: 'No invoice needed?', text: 'Choose this when the customer does not have to pay this, or when the invoice was already made another way.', yes: 'No invoice needed' });
    if (yes) await run(() => projectsApi.settleCharge(projectId, c.id, { period, skip: true }), 'It could not be changed.');
  };
  const saved = () => {
    setEdit(null);
    setSteps(false);
    done('Saved.');
  };
  const { costs } = data;
  const planned = data.charges.filter((c) => !c.repeat).reduce((s, c) => s + c.amount, 0);
  const spent = costs && data.budget ? Math.round((costs.cost / data.budget) * 100) : null;

  return (
    <div className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      <Saved>{notice}</Saved>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Invoiced, without GST">{inr(data.invoiced)}</Card>
        <Card label="Still to receive, with GST"><span className={data.due > 0 ? 'text-amber-800 dark:text-amber-300' : ''}>{inr(data.due)}</span></Card>
        {costs && <Card label="Costs until now">{inr(costs.cost)}</Card>}
        {costs && <Card label="Profit until now"><span className={costs.profit < 0 ? late : 'text-emerald-800 dark:text-emerald-300'}>{inr(costs.profit)}</span></Card>}
      </div>

      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={heading}>What the customer pays</h2>
          {write && (
            <span className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSteps(true)} className={plainBtn}>Split a total</button>
              <button type="button" onClick={() => setEdit({ charge: null })} className={mainBtn}><Plus size={15} /> Add amount</button>
            </span>
          )}
        </div>
        {data.charges.length ? (
          <ul className="mt-3 divide-y divide-slate-200 text-sm text-slate-900 dark:divide-[#2A3042] dark:text-slate-100">
            {data.charges.map((c) => {
              const made = c.invoices.filter((i) => i.skipped || i.invoice);
              return (
                <li key={c.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="break-words font-semibold">{c.title}</p>
                      <p className={`text-xs ${soft}`}>
                        <When c={c} />
                        {c.adMoney && ' · Advertising money'}
                      </p>
                    </div>
                    <p className="text-right tabular-nums">
                      <span className="font-bold">{inr(c.amount)}</span>
                      <span className={`block text-xs ${soft}`}>{c.repeat ? REPEAT_WORD[c.repeat] : `+ ${c.taxRate}% GST`}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {!c.repeat && (c.settled ? <Pill tone="green">{c.invoices.some((i) => i.skipped) ? 'No invoice' : 'Invoiced'}</Pill> : c.due.length ? <Pill tone="amber">Invoice to make</Pill> : <Pill tone="grey">Not finished</Pill>)}
                      {write && !c.repeat && !c.settled && (
                        <button type="button" onClick={() => run(() => projectsApi.chargeDone(projectId, c.id, !c.doneAt), 'It could not be changed.')} className={`${plainBtn} !py-1`}>{c.doneAt ? 'Undo' : 'Step is finished'}</button>
                      )}
                      {write && !(c.settled && !c.repeat) && (
                        <>
                          <button type="button" onClick={() => setEdit({ charge: c })} aria-label={`Change ${c.title}`} className={`${iconBtn} hover:text-crm-blue`}><Pencil size={14} /></button>
                          <button type="button" onClick={() => remove(c)} aria-label={`Delete ${c.title}`} className={`${iconBtn} hover:text-red-600`}><Trash2 size={14} /></button>
                        </>
                      )}
                    </div>
                  </div>
                  {c.due.map((period) => (
                    <div key={period} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-950 dark:bg-amber-500/10 dark:text-amber-100">
                      <span>{period === 'once' ? 'Ready for the invoice' : `Invoice of ${dayOf(period)}`}</span>
                      {write && (
                        <span className="flex flex-wrap items-center gap-3">
                          {maker.allowed ? <button type="button" disabled={maker.busy} onClick={() => maker.make(projectId, c.id, period)} className={`${mainBtn} !py-1`}>Make invoice</button> : <span className="text-xs">Someone with the Invoices page can make it.</span>}
                          <button type="button" onClick={() => skip(c, period)} className={linkBtn}>No invoice needed</button>
                        </span>
                      )}
                    </div>
                  ))}
                  {made.length > 0 && (
                    <p className={`flex flex-wrap gap-x-3 gap-y-1 text-xs ${soft}`}>
                      {made.map((i) => (
                        <span key={i.period}>
                          {i.invoice ? (
                            <>
                              <Link to={`/invoices?search=${encodeURIComponent(i.invoice.invoiceNumber)}`} className="font-semibold text-crm-blue hover:underline">{i.invoice.invoiceNumber}</Link> {i.invoice.isVoided ? 'voided' : i.invoice.paymentStatus}
                            </>
                          ) : (
                            <>
                              {i.period === 'once' ? 'No invoice needed' : `${dayOf(i.period)}: no invoice`}
                              {write && <button type="button" onClick={() => run(() => projectsApi.unskipCharge(projectId, c.id, i.period), 'It could not be changed.')} className={`ml-1 ${linkBtn}`}>Undo</button>}
                            </>
                          )}
                        </span>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-3"><Nothing>Nothing here yet. Add the steps or the monthly amount, and the CRM tells you when an invoice is due.</Nothing></div>
        )}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className={box}>
          <h2 className={heading}>Income</h2>
          <table className="mt-2 w-full text-sm text-slate-900 dark:text-slate-100">
            <tbody>
              <Row label={`Quotations (${data.quoted.count})`} value={data.quoted.amount} />
              <Row label={`Orders (${data.ordered.count})`} value={data.ordered.amount} />
              {planned > 0 && <Row label="Steps on the list above" value={planned} />}
              <Row label="Invoiced, credit notes taken off" value={data.invoiced} strong />
              {data.adMoney > 0 && <Row label="Of this, advertising money" value={data.adMoney} inner />}
              {data.adMoney > 0 && <Row label="Of this, our own fee" value={round2(data.invoiced - data.adMoney)} inner />}
              <Row label="Invoiced with GST" value={data.invoicedWithGst} />
              <Row label="Received" value={data.received} />
              <Row label="Still to receive" value={data.due} />
            </tbody>
          </table>
          {data.adSpend > 0 && <p className={`mt-2 text-xs ${soft}`}>Campaigns we pay for spent {inr(data.adSpend)} until now. Enter the platform's bill under Bills with this project, so it counts in the profit.</p>}
        </section>
        {costs && (
          <section className={box}>
            <div className="flex items-center justify-between gap-2">
              <h2 className={heading}>Costs and profit</h2>
              <button type="button" onClick={() => setStaff(true)} className={`text-sm ${linkBtn}`}>Cost per hour</button>
            </div>
            <table className="mt-2 w-full text-sm text-slate-900 dark:text-slate-100">
              <tbody>
                <Row label="Components used, at average buying price" value={costs.components} />
                <Row label="Services on supplier bills" value={costs.bills} />
                <Row label={`Work, ${countOf(data.hours, 'hour')}`} value={costs.work} />
                <Row label="All costs" value={costs.cost} strong />
                <Row label="Invoiced, without GST" value={data.invoiced} />
                <Row label="Profit" value={costs.profit} strong />
              </tbody>
            </table>
            {spent != null && (
              <p className={`mt-2 text-sm ${spent > 100 ? late : 'text-slate-800 dark:text-slate-200'}`}>{spent}% of the budget of {inr(data.budget!)} is used.</p>
            )}
            {costs.noCost.length > 0 && <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">No cost per hour yet for {costs.noCost.join(', ')}, so their work counts as zero.</p>}
            <p className={`mt-2 text-xs ${soft}`}>Goods on a supplier bill count when the project uses them, so they are not counted two times. Only administrators and accountants see this box.</p>
          </section>
        )}
      </div>

      {edit && <ChargeModal projectId={projectId} type={type} charge={edit.charge} onClose={() => setEdit(null)} onSaved={saved} />}
      {steps && <StepsModal projectId={projectId} type={type} total={data.ordered.amount || data.quoted.amount || 0} onClose={() => setSteps(false)} onSaved={saved} />}
      {staff && <StaffCostsModal onClose={() => { setStaff(false); void reload(); }} />}
      {maker.modal}
    </div>
  );
}

const Row = ({ label, value, strong, inner }: { label: string; value: number; strong?: boolean; inner?: boolean }) => (
  <tr className={strong ? 'border-t border-slate-200 font-bold dark:border-[#2A3042]' : ''}>
    <td className={`py-1.5 pr-3 ${inner ? `pl-4 ${soft}` : ''}`}>{label}</td>
    <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{inr(value)}</td>
  </tr>
);

interface OverviewRow {
  id: string;
  name: string;
  status: string;
  customer: string | null;
  budget: number | null;
  archivedAt: string | null;
  invoiced: number;
  due: number;
  cost: number;
  profit: number;
  noCost: string[];
}

/** Budget and profit of every project, on the Projects page */
export function MoneyOverview() {
  const { data, error, reload } = useTab<OverviewRow[]>(projectsApi.moneyOverview, 'The figures could not be loaded.');
  const [staff, setStaff] = useState(false);
  const [archived, setArchived] = useState(false);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Working out the profit" />;
  const rows = data.filter((p) => archived || !p.archivedAt);
  const sum = (k: 'invoiced' | 'due' | 'cost' | 'profit') => rows.reduce((s, r) => s + r[k], 0);
  const missing = [...new Set(rows.flatMap((r) => r.noCost))];
  return (
    <div className="space-y-3">
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="h-4 w-4" /> Also archived projects</label>
        <button type="button" onClick={() => setStaff(true)} className={plainBtn}>Cost per hour</button>
      </div>
      {missing.length > 0 && <p className="text-sm text-amber-800 dark:text-amber-300">No cost per hour yet for {missing.join(', ')}, so their work counts as zero.</p>}
      {rows.length ? (
        <div className={tableBox}>
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className="px-3 py-2.5">Project</th>
                {['Budget', 'Invoiced', 'To receive', 'Costs', 'Profit'].map((h) => <th key={h} className="px-3 py-2.5 text-right">{h}</th>)}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="min-w-40 px-3 py-2.5">
                    <Link to={`/projects/${r.id}?tab=money`} className="font-semibold hover:text-crm-blue">{r.name}</Link>
                    {r.customer && <span className={`block text-xs ${soft}`}>{r.customer}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{r.budget == null ? '-' : inr(r.budget)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(r.invoiced)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(r.due)}</td>
                  <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${r.budget != null && r.cost > r.budget ? late : ''}`}>{inr(r.cost)}</td>
                  <td className={`whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums ${r.profit < 0 ? late : ''}`}>{inr(r.profit)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className="px-3 py-2.5">All {countOf(rows.length, 'project')}</td>
                <td />
                {(['invoiced', 'due', 'cost', 'profit'] as const).map((k) => <td key={k} className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(sum(k))}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <Nothing>No projects yet.</Nothing>
      )}
      <p className={`text-xs ${soft}`}>Invoiced, costs and profit are without GST. To receive is with GST.</p>
      {staff && <StaffCostsModal onClose={() => { setStaff(false); void reload(); }} />}
    </div>
  );
}
