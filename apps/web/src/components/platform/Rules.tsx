/**
 * "Your own rules" on the Automations page: when this happens, do that.
 * The list shows each rule as a sentence, what it matches right now and what it did; the pop-up window makes or changes one.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, Workflow, X } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { askConfirm } from '../common/ConfirmDialog';
import { control, mainBtn, plainBtn } from '../inventory/inventoryUi';
import { serverMessage } from '../../utils/billTotals';
import api from '../../services/api';

type Trigger = 'company_created' | 'trial_ends_in' | 'trial_ended' | 'quiet' | 'feedback';
type Action =
  | { type: 'email_admin'; subject: string; message: string }
  | { type: 'email_team'; roles: string[]; subject: string; message: string }
  | { type: 'add_note'; text: string; callInDays?: number | '' };
interface Rule {
  id: string; name: string; enabled: boolean; trigger: Trigger; days: number | null; onlyIf: { source?: string; kind?: string }; actions: Action[];
  createdByName: string; updatedByName: string | null; matches: { count: number | null; names: string[] };
  runs: { id: string; to: string; subject: string; status: string; error: string | null; createdAt: string }[];
}

const WHEN: Record<Trigger, string> = {
  company_created: 'A company signs up',
  trial_ends_in: 'The trial ends in some days',
  trial_ended: 'The trial has ended',
  quiet: 'Nobody signed in for some days',
  feedback: 'Feedback arrives',
};
const ACTION: Record<Action['type'], string> = { email_admin: "Email the company's administrator", email_team: 'Email the platform team', add_note: 'Add a note to the company' };
const ROLES = [['owner', 'Owner'], ['support', 'Support'], ['sales', 'Sales'], ['technical', 'Technical']] as const;
const blank = (type: Action['type']): Action =>
  type === 'email_admin' ? { type, subject: '', message: '' } : type === 'email_team' ? { type, roles: ['owner'], subject: '', message: '' } : { type, text: '', callInDays: '' };
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

/** The rule as one plain sentence */
export function sentence(r: Pick<Rule, 'trigger' | 'days' | 'onlyIf' | 'actions'>) {
  const w = r.trigger === 'trial_ends_in' ? `the trial ends in ${r.days} ${r.days === 1 ? 'day' : 'days'}` : r.trigger === 'quiet' ? `nobody signed in for ${r.days} days` : WHEN[r.trigger].charAt(0).toLowerCase() + WHEN[r.trigger].slice(1);
  const only = r.onlyIf.source === 'website' ? ' (companies from the website)' : r.onlyIf.source === 'team' ? ' (companies made by the team)' : r.onlyIf.kind ? ` (only ${r.onlyIf.kind}s)` : '';
  return `When ${w}${only}: ${r.actions.map((a) => ACTION[a.type].charAt(0).toLowerCase() + ACTION[a.type].slice(1)).join(', ')}.`;
}

export function Rules({ onNote, version }: { onNote: (text: string) => void; version: number }) {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<Rule | 'new' | null>(null);
  const load = useCallback(() => {
    api.get('/platform/automations/rules/all').then((r) => { setRules(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'The rules could not be loaded.')));
  }, []);
  useEffect(load, [load, version]);

  const toggle = async (r: Rule) => {
    if (!r.enabled) {
      const now = r.trigger === 'feedback' ? 'It runs each time feedback arrives.' : r.matches.count ? `It acts on ${r.matches.count} ${r.matches.count === 1 ? 'company' : 'companies'} right away at the next check.` : 'No company matches right now.';
      if (!(await askConfirm({ title: `Switch on "${r.name}"`, text: `${sentence(r)} ${now}`, yes: 'Switch on' }))) return;
    }
    try {
      setRules((await api.put(`/platform/automations/rules/${r.id}/enabled`, { enabled: !r.enabled })).data);
      onNote(`"${r.name}" is ${r.enabled ? 'off' : 'on'}.`);
    } catch (e) {
      setError(serverMessage(e, 'The rule could not be changed.'));
    }
  };
  const remove = async (r: Rule) => {
    if (!(await askConfirm({ title: `Delete "${r.name}"`, text: 'The rule stops and is removed. What it already did stays.', yes: 'Delete', danger: true }))) return;
    try {
      setRules((await api.delete(`/platform/automations/rules/${r.id}`)).data);
      onNote(`"${r.name}" was deleted.`);
    } catch (e) {
      setError(serverMessage(e, 'The rule could not be deleted.'));
    }
  };

  return (
    <section aria-label="Your own rules" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2 border-t border-slate-200 pt-5 dark:border-[#2A3042]">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white">Your own rules</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">When this happens, do that. A new rule starts switched off.</p>
        </div>
        <button type="button" onClick={() => setEdit('new')} className={mainBtn}><Plus size={15} aria-hidden="true" /> New rule</button>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {rules === null ? <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p> : rules.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-[#2A3042] dark:text-slate-400">No rules yet. For example: when a company signs up from the website, add a note "Call to welcome" and call again in 1 day.</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rules.map((r) => (
            <li key={r.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26]">
              <div className="flex items-start gap-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${r.enabled ? 'bg-crm-blue/10 text-crm-blue' : 'bg-slate-100 text-slate-500 dark:bg-white/10'}`}><Workflow size={18} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{r.name}</h3>
                  <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">{sentence(r)}</p>
                </div>
                <button type="button" role="switch" aria-checked={r.enabled} aria-label={`${r.name} ${r.enabled ? 'on' : 'off'}`} onClick={() => void toggle(r)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${r.enabled ? 'bg-crm-blue' : 'bg-slate-300 dark:bg-white/20'}`}>
                  <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${r.enabled ? 'left-6' : 'left-1'}`} />
                </button>
              </div>
              <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:bg-white/5 dark:text-slate-300">
                {r.matches.count === null ? 'Runs each time feedback arrives.' : r.matches.count === 0 ? 'No company matches right now.' : `Matches now: ${r.matches.count} (${r.matches.names.join(', ')}${r.matches.count > r.matches.names.length ? ', …' : ''})`}
              </p>
              <details className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-white/5">
                <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-200">What it did ({r.runs.length})</summary>
                {r.runs.length === 0 ? <p className="mt-2 text-slate-600 dark:text-slate-400">Nothing yet.</p> : (
                  <ul className="mt-2 space-y-1">{r.runs.map((x) => <li key={x.id} className="break-words text-slate-700 dark:text-slate-300">{x.status === 'failed' ? '✗ ' : '✓ '}{when(x.createdAt)} · {x.to}: {x.subject}{x.error ? ` (${x.error})` : ''}</li>)}</ul>
                )}
              </details>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">Made by {r.createdByName}{r.updatedByName ? `, changed by ${r.updatedByName}` : ''}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setEdit(r)} className={plainBtn}><Pencil size={14} aria-hidden="true" /> Change</button>
                  <button type="button" onClick={() => void remove(r)} className={plainBtn} aria-label={`Delete ${r.name}`}><Trash2 size={14} aria-hidden="true" /></button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {edit && <RuleWindow rule={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={(list, name) => { setRules(list); setEdit(null); onNote(`"${name}" was saved. It is off until you switch it on.`); }} />}
    </section>
  );
}

function RuleWindow({ rule, onClose, onSaved }: { rule: Rule | null; onClose: () => void; onSaved: (list: Rule[], name: string) => void }) {
  const [name, setName] = useState(rule?.name || '');
  const [trigger, setTrigger] = useState<Trigger>(rule?.trigger || 'company_created');
  const [days, setDays] = useState<number | ''>(rule?.days ?? 3);
  const [source, setSource] = useState(rule?.onlyIf.source || '');
  const [kind, setKind] = useState(rule?.onlyIf.kind || '');
  const [actions, setActions] = useState<Action[]>(rule?.actions || [blank('add_note')]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsDays = trigger === 'trial_ends_in' || trigger === 'quiet';
  const [start] = useState(() => JSON.stringify({ name, trigger, days, source, kind, actions }));
  const dirty = JSON.stringify({ name, trigger, days, source, kind, actions }) !== start;
  const change = (i: number, a: Partial<Action>) => setActions((list) => list.map((x, j) => (j === i ? ({ ...x, ...a } as Action) : x)));

  const save = async () => {
    setBusy(true);
    setError('');
    const body = {
      name: name.trim(), trigger, days: needsDays ? Number(days) : null,
      onlyIf: trigger === 'feedback' ? (kind ? { kind } : {}) : source ? { source } : {},
      actions: actions.map((a) => (a.type === 'add_note' ? { ...a, callInDays: a.callInDays === '' ? undefined : Number(a.callInDays) } : a)),
    };
    try {
      const { data } = rule ? await api.put(`/platform/automations/rules/${rule.id}`, body) : await api.post('/platform/automations/rules', body);
      onSaved(data, body.name);
    } catch (e) {
      setError(serverMessage(e, 'The rule could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const label = 'mb-1 block text-sm font-bold text-slate-900 dark:text-white';
  return (
    <AccessibleModal isOpen onClose={onClose} title={rule ? 'Change the rule' : 'New rule'} subtitle={rule ? 'Saving switches it off; switch it on again after a look.' : 'It starts switched off.'} icon={<Workflow size={18} />} maxWidth="max-w-2xl" isDirty={dirty}>
      <div className="space-y-5 p-4 text-sm text-slate-900 dark:text-slate-100 sm:p-5">
        <div>
          <label htmlFor="rule-name" className={label}>Name</label>
          <input id="rule-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Welcome call for website sign-ups" className={`${control} w-full`} />
        </div>
        <fieldset className="space-y-2">
          <legend className={label}>When</legend>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="When" value={trigger} onChange={(e) => setTrigger(e.target.value as Trigger)} className={control}>
              {(Object.keys(WHEN) as Trigger[]).map((t) => <option key={t} value={t}>{WHEN[t]}</option>)}
            </select>
            {needsDays && <label className="flex items-center gap-2">Days <input type="number" min={1} max={60} value={days} onChange={(e) => setDays(e.target.value === '' ? '' : Number(e.target.value))} className={`${control} w-20`} /></label>}
          </div>
        </fieldset>
        <fieldset>
          <legend className={label}>Only if</legend>
          {trigger === 'feedback' ? (
            <select aria-label="Kind of feedback" value={kind} onChange={(e) => setKind(e.target.value)} className={control}>
              <option value="">Any feedback</option><option value="problem">Only problems</option><option value="idea">Only ideas</option><option value="question">Only questions</option>
            </select>
          ) : (
            <select aria-label="Which companies" value={source} onChange={(e) => setSource(e.target.value)} className={control}>
              <option value="">Any company</option><option value="website">Companies from the website</option><option value="team">Companies made by the platform team</option>
            </select>
          )}
        </fieldset>
        <fieldset className="space-y-3">
          <legend className={label}>Then</legend>
          {actions.map((a, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-[#2A3042]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{i + 1}. {ACTION[a.type]}</span>
                {actions.length > 1 && <button type="button" onClick={() => setActions(actions.filter((_, j) => j !== i))} aria-label={`Remove step ${i + 1}`} className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"><X size={16} /></button>}
              </div>
              {a.type === 'add_note' ? (
                <>
                  <input aria-label="Note" value={a.text} maxLength={500} onChange={(e) => change(i, { text: e.target.value })} placeholder="Call {company} to welcome {admin}" className={`${control} w-full`} />
                  <label className="flex items-center gap-2">Call again in <input type="number" min={0} max={60} aria-label="Call again in days" value={a.callInDays ?? ''} onChange={(e) => change(i, { callInDays: e.target.value === '' ? '' : Number(e.target.value) })} className={`${control} w-20`} /> days (leave empty for no call)</label>
                </>
              ) : (
                <>
                  {a.type === 'email_team' && (
                    <div className="flex flex-wrap gap-3" role="group" aria-label="Who in the team">
                      {ROLES.map(([k, l]) => (
                        <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={a.roles.includes(k)} onChange={(e) => change(i, { roles: e.target.checked ? [...a.roles, k] : a.roles.filter((x) => x !== k) })} className="h-4 w-4 rounded" /> {l}</label>
                      ))}
                    </div>
                  )}
                  <input aria-label="Email subject" value={a.subject} maxLength={150} onChange={(e) => change(i, { subject: e.target.value })} placeholder={a.type === 'email_admin' ? 'Welcome to the CRM, {admin}' : 'New sign-up: {company}'} className={`${control} w-full`} />
                  <textarea aria-label="Email text" rows={4} value={a.message} maxLength={2000} onChange={(e) => change(i, { message: e.target.value })} placeholder={a.type === 'email_admin' ? 'Hello {admin},\nThank you for trying the CRM with {company}.' : '{company} ({code}) just signed up.'} className={`${control} w-full`} />
                </>
              )}
            </div>
          ))}
          {actions.length < 5 && (
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ACTION) as Action['type'][]).map((t) => <button key={t} type="button" onClick={() => setActions([...actions, blank(t)])} className={plainBtn}><Plus size={14} aria-hidden="true" /> {ACTION[t]}</button>)}
            </div>
          )}
          <p className="text-xs text-slate-600 dark:text-slate-400">Words that are filled in: {'{company}'} {'{code}'} {'{admin}'} {'{trialEnd}'} {'{days}'}{trigger === 'feedback' ? <> {'{person}'} {'{feedback}'}</> : null}</p>
        </fieldset>
        {error && <p role="alert" className="font-semibold text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="button" disabled={busy} onClick={() => void save()} className={mainBtn}>{busy ? 'Saving' : 'Save the rule'}</button>
        </div>
      </div>
    </AccessibleModal>
  );
}
