/** Advertising campaigns of a project. The figures are typed or come from an Excel sheet. */
import React, { useCallback, useState } from 'react';
import { ChevronLeft, ChevronRight, FileSpreadsheet, Megaphone, Pencil, Plus, Trash2, X } from 'lucide-react';
import { projectsApi } from '../../services/api';
import { inr, round2, todayLocal } from '../../utils/billTotals';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, Field, Loading, control, countOf, dayOf, mainBtn, num, plainBtn } from '../inventory/inventoryUi';
import { FormModal, Nothing, Pill, Saved, Tone, box, iconBtn, linkBtn, monthName, monthOf, moveMonth, soft, useForm, useTab } from './workUi';

const PLATFORMS = ['Google Ads', 'Meta (Facebook, Instagram)', 'LinkedIn', 'YouTube', 'X', 'Other'];
const STATUS: [string, string, Tone][] = [['active', 'Running', 'green'], ['paused', 'Paused', 'amber'], ['ended', 'Ended', 'grey']];
const full = `${control} w-full`;

interface Figure {
  id: string;
  day: string;
  spend: number;
  leads: number;
  clicks: number | null;
}
interface Campaign {
  id: string;
  name: string;
  platform: string;
  startDay: string | null;
  endDay: string | null;
  budget: number | null;
  paidByUs: boolean;
  status: string;
  notes: string | null;
  figures: Figure[];
  canRemove: boolean;
}
interface SheetRow {
  campaign: string;
  platform?: string;
  day: string;
  spend: number;
  leads: number;
  clicks?: number;
}

const total = (rows: Figure[]) => ({ spend: round2(rows.reduce((s, f) => s + f.spend, 0)), leads: rows.reduce((s, f) => s + f.leads, 0) });
const perLead = (t: { spend: number; leads: number }) => (t.leads ? inr(t.spend / t.leads) : '-');

function CampaignModal({ projectId, campaign, onClose, onSaved }: { projectId: string; campaign: Campaign | null; onClose: () => void; onSaved: (message: string) => void }) {
  const { form, set, dirty } = useForm({
    name: campaign?.name || '', platform: campaign?.platform || PLATFORMS[0], startDay: campaign?.startDay || '', endDay: campaign?.endDay || '', budget: campaign?.budget == null ? '' : String(campaign.budget), paidByUs: campaign?.paidByUs || false, status: campaign?.status || 'active', notes: campaign?.notes || '',
  });
  const save = async () => {
    if (!form.name.trim()) return 'Enter the campaign name.';
    const data = { ...form, budget: form.budget === '' ? null : round2(Number(form.budget)) };
    if (campaign) await projectsApi.changeCampaign(projectId, campaign.id, data);
    else await projectsApi.addCampaign(projectId, data);
    onSaved('Saved.');
  };
  return (
    <FormModal title={campaign ? 'Change campaign' : 'New campaign'} icon={<Megaphone size={20} />} dirty={dirty} onSave={save} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Campaign" hint="The same name as in the Excel sheet"><input maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} className={full} /></Field>
        <Field label="Platform"><select value={form.platform} onChange={(e) => set({ platform: e.target.value })} className={full}>{[...new Set([...PLATFORMS, form.platform])].map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
        <Field label="Start"><input type="date" value={form.startDay} onChange={(e) => set({ startDay: e.target.value })} className={full} /></Field>
        <Field label="End"><input type="date" value={form.endDay} onChange={(e) => set({ endDay: e.target.value })} className={full} /></Field>
        <Field label="Budget (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.budget} onChange={(e) => set({ budget: e.target.value })} className={full} /></Field>
        <Field label="Status"><select value={form.status} onChange={(e) => set({ status: e.target.value })} className={full}>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Who pays the platform?" wide>
          <select value={form.paidByUs ? 'us' : 'customer'} onChange={(e) => set({ paidByUs: e.target.value === 'us' })} className={full}>
            <option value="customer">The customer pays directly</option>
            <option value="us">We pay, and the customer pays us back</option>
          </select>
        </Field>
        <Field label="Notes" wide><textarea rows={2} maxLength={2000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} className={full} /></Field>
      </div>
    </FormModal>
  );
}

function FigureModal({ projectId, campaign, onClose, onSaved }: { projectId: string; campaign: Campaign; onClose: () => void; onSaved: (message: string) => void }) {
  const { form, set, dirty } = useForm({ day: todayLocal(), spend: '', leads: '', clicks: '' });
  const same = campaign.figures.find((f) => f.day === form.day);
  const save = async () => {
    if (!form.day) return 'Enter the day.';
    if (form.spend === '' && form.leads === '') return 'Enter the money spent or the leads.';
    await projectsApi.saveFigures(projectId, [{ campaignId: campaign.id, day: form.day, spend: round2(Number(form.spend) || 0), leads: Number(form.leads) || 0, ...(form.clicks === '' ? {} : { clicks: Number(form.clicks) }) }]);
    onSaved('Saved.');
  };
  return (
    <FormModal title={`Figures of ${campaign.name}`} icon={<Megaphone size={20} />} dirty={dirty} onSave={save} onClose={onClose}>
      <p className={`text-sm ${soft}`}>One day, or the last day of a week or month with the figures of the whole week or month.</p>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Day"><input type="date" max={todayLocal()} value={form.day} onChange={(e) => set({ day: e.target.value })} className={full} /></Field>
        <Field label="Money spent (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.spend} onChange={(e) => set({ spend: e.target.value })} className={full} /></Field>
        <Field label="Leads"><input type="number" min="0" step="1" inputMode="numeric" value={form.leads} onChange={(e) => set({ leads: e.target.value })} className={full} /></Field>
        <Field label="Clicks" hint="Optional"><input type="number" min="0" step="1" inputMode="numeric" value={form.clicks} onChange={(e) => set({ clicks: e.target.value })} className={full} /></Field>
      </div>
      {same && <p className="text-sm text-amber-800 dark:text-amber-300">This day already has figures ({inr(same.spend)}, {countOf(same.leads, 'lead')}). They are replaced.</p>}
    </FormModal>
  );
}

// Headings of Google Ads, Meta and of our own empty sheet
const HEADS: Record<string, keyof SheetRow> = {
  campaign: 'campaign', campaignname: 'campaign', platform: 'platform', day: 'day', date: 'day', reportingstarts: 'day', spend: 'spend', cost: 'spend', amount: 'spend', amountspent: 'spend', amountspentinr: 'spend', moneyspent: 'spend',
  leads: 'leads', conversions: 'leads', results: 'leads', clicks: 'clicks', linkclicks: 'clicks',
};

/** Excel dates come as a number, a date, or text such as 12/12/2026 or 2026-12-12 */
function sheetDay(value: unknown): string | null {
  if (typeof value === 'number' && value > 20000 && value < 80000) return new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 10);
  const text = String(value ?? '').trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const indian = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const [y, m, d] = iso ? iso.slice(1) : indian ? [indian[3], indian[2], indian[1]] : [];
  if (!y) return null;
  const day = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const t = Date.parse(day);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day ? day : null;
}

async function readSheet(file: File): Promise<{ name: string; rows: SheetRow[]; wrong: string[] }> {
  const XLSX = await import('xlsx');
  // raw keeps the text of a CSV file: 05/12/2026 is 5 December here, not 12 May
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true });
  const rows: SheetRow[] = [];
  const wrong: string[] = [];
  const number = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[₹,\s]/g, '') || 0));
  for (const name of book.SheetNames) {
    const cells = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: true }) as unknown[][];
    const headOf = (row: unknown[]) => row.map((c) => HEADS[String(c).toLowerCase().replace(/[^a-z]/g, '')]);
    const at = cells.findIndex((row) => ['campaign', 'day', 'spend'].every((k) => headOf(row).includes(k as keyof SheetRow)));
    if (at < 0) continue;
    const heads = headOf(cells[at]);
    const cell = (row: unknown[], k: keyof SheetRow) => (heads.includes(k) ? row[heads.indexOf(k)] : '');
    cells.slice(at + 1).forEach((row, n) => {
      const campaign = String(cell(row, 'campaign')).trim();
      if (!campaign || /^total/i.test(campaign)) return; // the sum at the foot of an export
      const day = sheetDay(cell(row, 'day'));
      const [spend, leads, clicks] = [number(cell(row, 'spend')), number(cell(row, 'leads')), number(cell(row, 'clicks'))];
      const line = `Row ${at + n + 2}`;
      if (!day) wrong.push(`${line}: "${String(cell(row, 'day'))}" is not a date. Use day/month/year.`);
      else if (!(spend >= 0)) wrong.push(`${line}: the money spent is not a number.`);
      else if (!(leads >= 0)) wrong.push(`${line}: the leads are not a number.`);
      else rows.push({ campaign: campaign.slice(0, 120), platform: String(cell(row, 'platform')).trim().slice(0, 60) || undefined, day, spend: round2(spend), leads: Math.round(leads), ...(clicks > 0 ? { clicks: Math.round(clicks) } : {}) });
    });
  }
  return { name: file.name, rows, wrong };
}

function ImportModal({ projectId, onClose, onSaved }: { projectId: string; onClose: () => void; onSaved: (message: string) => void }) {
  const [sheet, setSheet] = useState<Awaited<ReturnType<typeof readSheet>> | null>(null);
  const [error, setError] = useState('');
  const read = async (file?: File) => {
    if (!file) return;
    setError('');
    try {
      const got = await readSheet(file);
      setSheet(got);
      if (!got.rows.length && !got.wrong.length) setError('No figures were found. The sheet needs the headings Campaign, Date and Spend.');
    } catch {
      setSheet(null);
      setError('This file could not be read. Choose an Excel or CSV file.');
    }
  };
  const example = async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Campaign', 'Platform', 'Date', 'Spend', 'Leads', 'Clicks']]), 'Campaigns');
    XLSX.writeFile(book, 'campaigns.xlsx');
  };
  const save = async () => {
    if (!sheet?.rows.length) return 'Choose the file.';
    const { data } = await projectsApi.saveFigures(projectId, sheet.rows);
    onSaved(`${countOf(data.rows, 'row')} added.${data.campaignsAdded ? ` ${countOf(data.campaignsAdded, 'new campaign')}.` : ''}`);
  };
  return (
    <FormModal title="Import from Excel" icon={<FileSpreadsheet size={20} />} label="Import" disabled={!sheet?.rows.length || sheet.wrong.length > 0} onSave={save} onClose={onClose}>
      <p className="text-sm text-slate-800 dark:text-slate-200">The sheet needs the headings Campaign, Date and Spend. Platform, Leads and Clicks are optional. A campaign that is not here yet is added. The same campaign and day again replaces the old figures.</p>
      <div className="flex flex-wrap gap-2">
        <label className={`${plainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
          {sheet ? 'Choose another file' : 'Choose file'}
          <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <button type="button" onClick={() => void example()} className={plainBtn}>Download empty sheet</button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {sheet && sheet.rows.length > 0 && (
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {sheet.name}: {countOf(sheet.rows.length, 'row')} ready, {dayOf(sheet.rows.map((r) => r.day).sort()[0])} to {dayOf(sheet.rows.map((r) => r.day).sort().at(-1))}, {inr(sheet.rows.reduce((s, r) => s + r.spend, 0))} spent
        </p>
      )}
      {sheet && sheet.wrong.length > 0 && (
        <div className="text-sm text-red-800 dark:text-red-200">
          <p className="font-semibold">Correct these rows in the sheet and choose it again:</p>
          <ul className="mt-1 list-disc pl-5">{sheet.wrong.slice(0, 8).map((w) => <li key={w}>{w}</li>)}</ul>
          {sheet.wrong.length > 8 && <p>and {sheet.wrong.length - 8} more</p>}
        </div>
      )}
    </FormModal>
  );
}

export function ProjectCampaigns({ projectId, write, onChanged }: { projectId: string; write: boolean; onChanged: () => void }) {
  const call = useCallback(() => projectsApi.campaigns(projectId), [projectId]);
  const { data, error, reload, change } = useTab<Campaign[]>(call, 'The campaigns could not be loaded.');
  const [month, setMonth] = useState<string>(''); // empty = all time
  const [open, setOpen] = useState<{ kind: 'campaign'; item: Campaign | null } | { kind: 'figure'; item: Campaign } | { kind: 'import' } | null>(null);
  const [days, setDays] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading the campaigns" />;

  const close = () => setOpen(null);
  const saved = (message: string) => {
    close();
    setNotice(message);
    void reload();
    onChanged();
  };
  const run = async (fn: () => Promise<unknown>, failed: string) => {
    setNotice('');
    if (await change(fn, failed)) onChanged();
  };
  const shown = (c: Campaign) => c.figures.filter((f) => !month || monthOf(f.day) === month);
  const all = total(data.flatMap(shown));

  return (
    <div className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      <Saved>{notice}</Saved>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          {month ? (
            <>
              <button type="button" onClick={() => setMonth(moveMonth(month, -1))} aria-label="Month before" className={plainBtn}><ChevronLeft size={15} /></button>
              <span className="w-36 text-center">{monthName(month)}</span>
              <button type="button" onClick={() => setMonth(moveMonth(month, 1))} aria-label="Next month" className={plainBtn}><ChevronRight size={15} /></button>
              <button type="button" onClick={() => setMonth('')} className={linkBtn}>All time</button>
            </>
          ) : (
            <>All time <button type="button" onClick={() => setMonth(monthOf(todayLocal()))} className={linkBtn}>Show one month</button></>
          )}
        </div>
        {write && (
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setOpen({ kind: 'import' })} className={plainBtn}>Import from Excel</button>
            <button type="button" onClick={() => setOpen({ kind: 'campaign', item: null })} className={mainBtn}><Plus size={15} /> New campaign</button>
          </span>
        )}
      </div>
      {data.length > 1 && <p className="text-sm text-slate-900 dark:text-slate-100">All campaigns: <strong>{inr(all.spend)}</strong> spent, <strong>{countOf(all.leads, 'lead')}</strong>, <strong>{perLead(all)}</strong> per lead</p>}

      {data.length ? (
        <ul className="space-y-3">
          {data.map((c) => {
            const t = total(shown(c));
            const ever = total(c.figures).spend;
            const status = STATUS.find(([k]) => k === c.status) || STATUS[0];
            return (
              <li key={c.id} className={`${box} space-y-3 text-sm text-slate-900 dark:text-slate-100`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold"><span className="break-words">{c.name}</span> <Pill tone={status[2]}>{status[1]}</Pill></p>
                    <p className={`text-xs ${soft}`}>{[c.platform, c.startDay && `from ${dayOf(c.startDay)}`, c.endDay && `until ${dayOf(c.endDay)}`, c.paidByUs ? 'we pay the platform' : 'the customer pays the platform'].filter(Boolean).join(' · ')}</p>
                    {c.notes && <p className={`whitespace-pre-wrap break-words text-xs ${soft}`}>{c.notes}</p>}
                  </div>
                  {write && (
                    <span className="flex items-center">
                      <button type="button" onClick={() => setOpen({ kind: 'figure', item: c })} className={`${plainBtn} !py-1`}>Add figures</button>
                      <button type="button" onClick={() => setOpen({ kind: 'campaign', item: c })} aria-label={`Change ${c.name}`} className={`${iconBtn} ml-1 hover:text-crm-blue`}><Pencil size={14} /></button>
                      {c.canRemove && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (await askConfirm({ title: `Delete ${c.name}?`, text: 'All its figures are deleted too. This cannot be undone.', yes: 'Delete', danger: true })) await run(() => projectsApi.removeCampaign(projectId, c.id), 'It could not be deleted.');
                          }}
                          aria-label={`Delete ${c.name}`}
                          className={`${iconBtn} hover:text-red-600`}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </span>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {([['Money spent', inr(t.spend)], ['Leads', num(t.leads)], ['Cost per lead', perLead(t)], ['Budget', c.budget == null ? '-' : `${inr(c.budget)}${c.budget > 0 ? ` (${Math.round((ever / c.budget) * 100)}% used)` : ''}`]] as const).map(([k, v]) => (
                    <div key={k}><dt className={`text-xs ${soft}`}>{k}</dt><dd className={`font-bold tabular-nums ${k === 'Budget' && c.budget != null && ever > c.budget ? 'text-red-700 dark:text-red-300' : ''}`}>{v}</dd></div>
                  ))}
                </dl>
                {shown(c).length > 0 && <button type="button" aria-expanded={days === c.id} onClick={() => setDays(days === c.id ? null : c.id)} className={linkBtn}>{days === c.id ? 'Hide the days' : `Show ${countOf(shown(c).length, 'day')}`}</button>}
                {days === c.id && (
                  <table className="w-full text-xs">
                    <thead className={`text-left ${soft}`}><tr><th className="py-1">Day</th><th className="py-1 text-right">Spent</th><th className="py-1 text-right">Leads</th><th className="py-1 text-right">Clicks</th><th className="w-8"><span className="sr-only">Remove</span></th></tr></thead>
                    <tbody>
                      {shown(c).map((f) => (
                        <tr key={f.id} className="border-t border-slate-200 dark:border-[#2A3042]">
                          <td className="py-1">{dayOf(f.day)}</td>
                          <td className="py-1 text-right tabular-nums">{inr(f.spend)}</td>
                          <td className="py-1 text-right tabular-nums">{num(f.leads)}</td>
                          <td className="py-1 text-right tabular-nums">{f.clicks == null ? '-' : num(f.clicks)}</td>
                          <td className="text-right">{write && <button type="button" onClick={() => run(() => projectsApi.removeFigure(projectId, f.id), 'It could not be removed.')} aria-label={`Remove the figures of ${dayOf(f.day)}`} className={`${iconBtn} hover:text-red-600`}><X size={13} /></button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <Nothing>No campaigns yet. Add one, or import the sheet from Google Ads or Meta.</Nothing>
      )}

      {open?.kind === 'campaign' && <CampaignModal projectId={projectId} campaign={open.item} onClose={close} onSaved={saved} />}
      {open?.kind === 'figure' && <FigureModal projectId={projectId} campaign={open.item} onClose={close} onSaved={saved} />}
      {open?.kind === 'import' && <ImportModal projectId={projectId} onClose={close} onSaved={saved} />}
    </div>
  );
}
