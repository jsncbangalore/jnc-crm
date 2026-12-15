/** The form for one step, or for how the flow starts */
import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send } from 'lucide-react';
import { flowsApi } from '../../services/api';
import { ErrorNote, Field, control, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { CHECKS, DETAILS, Flow, Person, SOURCES, STAGES, Step, summary } from './flowModel';
import { NoTemplates, templateKey, useTemplates } from '../flow-studio/WhatsAppTab';
import { TypeSelect } from '../common/TypeSelect';

const full = `${control} w-full`;

/** A text box with buttons that put a customer detail where the cursor is */
function Message({ label, value, onChange, rows, max, oneLine }: { label: string; value: string; onChange: (v: string) => void; rows?: number; max: number; oneLine?: boolean }) {
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const add = (key: string) => {
    const el = box.current;
    let from = el?.selectionStart ?? value.length;
    let to = el?.selectionEnd ?? from;
    // Never inside another detail: {name{company}} would be sent to the customer like that
    for (const m of value.matchAll(/\{[a-z_]+\}/g)) if (from > m.index! && from < m.index! + m[0].length) from = to = m.index! + m[0].length;
    const text = `{${key}}`;
    onChange(value.slice(0, from) + text + value.slice(to));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(from + text.length, from + text.length);
    });
  };
  const props = { ref: box, value, maxLength: max, 'aria-label': label, className: full, onChange: (e: React.ChangeEvent<any>) => onChange(e.target.value) };
  return (
    <div>
      <p className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">{label}</p>
      {oneLine ? <input {...props} /> : <textarea {...props} rows={rows || 6} />}
      <div className="mt-1.5 flex flex-wrap gap-1">
        {DETAILS.map(([key, name]) => (
          <button key={key} type="button" onClick={() => add(key)} className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:border-crm-blue hover:text-crm-blue dark:border-[#2A3042] dark:text-slate-300" title={`Adds {${key}}`}>
            + {name}
          </button>
        ))}
      </div>
    </div>
  );
}

const Select = ({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) => (
  <Field label={label}>
    <select value={value} onChange={(e) => onChange(e.target.value)} className={full}>
      {options.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
    </select>
  </Field>
);

export function StepForm({ step, people, onChange }: { step: Step; people: Person[]; onChange: (patch: Partial<Step>) => void }) {
  const [note, setNote] = useState<{ ok?: string; error?: string }>({});
  const [sending, setSending] = useState(false);

  const test = async () => {
    setSending(true);
    setNote({});
    try {
      const { data } = await flowsApi.testEmail({ subject: step.subject || '', body: step.body || '' });
      setNote({ ok: `Sent to ${data.to}. The details in it are an example.` });
    } catch (err) {
      setNote({ error: serverMessage(err, 'The test email was not sent.') });
    } finally {
      setSending(false);
    }
  };

  switch (step.type) {
    case 'email':
      return (
        <div className="space-y-4">
          <Message label="Subject" oneLine max={200} value={step.subject || ''} onChange={(subject) => onChange({ subject })} />
          <Message label="Message" rows={10} max={5000} value={step.body || ''} onChange={(body) => onChange({ body })} />
          <p className="text-xs text-slate-600 dark:text-slate-400">Your company name and phone number are added under the message.</p>
          <button type="button" onClick={test} disabled={sending || !step.subject?.trim() || !step.body?.trim()} className={plainBtn}><Send size={14} aria-hidden="true" /> {sending ? 'Sending' : 'Send a test to me'}</button>
          {note.ok && <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{note.ok}</p>}
          <ErrorNote>{note.error}</ErrorNote>
        </div>
      );
    case 'whatsapp_send':
      return <WhatsAppSend step={step} onChange={onChange} />;
    case 'whatsapp':
      return (
        <div className="space-y-3">
          <Message label="Message" rows={6} max={1000} value={step.message || ''} onChange={(message) => onChange({ message })} />
          <p className="text-xs text-slate-600 dark:text-slate-400">The sales person gets a task. They press "Open WhatsApp", the message is already typed, and they press Send.</p>
        </div>
      );
    case 'task':
      return (
        <div className="space-y-4">
          <Message label="What to do" oneLine max={200} value={step.title || ''} onChange={(title) => onChange({ title })} />
          <Field label="Note (optional)"><textarea rows={3} maxLength={1000} value={step.note || ''} onChange={(e) => onChange({ note: e.target.value })} className={full} /></Field>
        </div>
      );
    case 'wait':
      return (
        <Field label="How long" hint="At most 90 days">
          <span className="flex gap-2">
            <input type="number" min={1} step={1} inputMode="numeric" aria-label="How long" value={step.amount ?? ''} onChange={(e) => onChange({ amount: e.target.value === '' ? '' : Number(e.target.value) })} className={`${control} w-24`} />
            <select aria-label="Minutes, hours or days" value={step.unit} onChange={(e) => onChange({ unit: e.target.value as Step['unit'] })} className={`${control} flex-1`}>
              <option value="minutes">minutes</option>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </select>
          </span>
        </Field>
      );
    case 'assign':
      return (
        <Field label="Assign to">
          <TypeSelect label="Assign to" className={full} value={step.userId || ''} onChange={(userId) => onChange({ userId })} empty="Sales person with the fewest open leads" options={people.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
      );
    case 'status':
      return <Select label="Move the lead to" value={step.status || ''} onChange={(status) => onChange({ status })} options={STAGES} />;
    case 'check':
      return (
        <div className="space-y-4">
          <Select label="What to check" value={step.check || ''} onChange={(check) => onChange({ check, value: check.startsWith('status') ? 'contacted' : check === 'source_is' ? 'indiamart' : '' })} options={CHECKS} />
          {(step.check === 'status_is' || step.check === 'status_not') && <Select label="Stage" value={step.value || ''} onChange={(value) => onChange({ value })} options={STAGES} />}
          {step.check === 'source_is' && <Select label="Came from" value={step.value || ''} onChange={(value) => onChange({ value })} options={SOURCES} />}
          {step.check === 'value_over' && <Field label="Amount (₹)"><input type="number" min={1} inputMode="decimal" value={step.value || ''} onChange={(e) => onChange({ value: e.target.value })} className={full} /></Field>}
          {step.check === 'not_contacted' && <p className="text-xs text-slate-600 dark:text-slate-400">"Yes" when the lead is still New and nobody has saved a call, email, meeting or note.</p>}
        </div>
      );
    default:
      return <p className="text-sm text-slate-700 dark:text-slate-300">The flow ends here for this lead.</p>;
  }
}

/** An approved text from Meta; each of its places gets a customer detail */
function WhatsAppSend({ step, onChange }: { step: Step; onChange: (patch: Partial<Step>) => void }) {
  const { list, error } = useTemplates();
  const choose = (key: string) => {
    const t = list?.items.find((x) => templateKey(x) === key);
    if (t) onChange({ name: t.name, language: t.language, body: t.body, fields: t.fields, named: t.named, values: t.fields.map((_, i) => ['{name}', '{product}'][i] || '') });
  };
  if (error) return <div className="space-y-3"><ErrorNote>{error}</ErrorNote><Link to="/start-setup?tab=whatsapp" className="text-sm font-bold text-crm-blue hover:underline">Open WhatsApp settings</Link></div>;
  if (!list) return <p className="text-sm text-slate-600 dark:text-slate-400">Asking Meta for your texts...</p>;
  if (!list.items.length) return <NoTemplates others={list.others} />;
  const key = templateKey(step);
  return (
    <div className="space-y-4">
      <Field label="Approved text">
        <select value={key} onChange={(e) => choose(e.target.value)} className={full}>
          {!list.items.some((t) => templateKey(t) === key) && <option value={key}>{step.name ? `${step.name} (not found at Meta)` : 'Choose'}</option>}
          {list.items.map((t) => <option key={templateKey(t)} value={templateKey(t)}>{t.name} ({t.language})</option>)}
        </select>
      </Field>
      {step.fields?.map((f, i) => <Message key={`${key}${f}`} label={`In place of {{${f}}}`} oneLine max={300} value={step.values?.[i] || ''} onChange={(v) => onChange({ values: step.fields!.map((_, n) => (n === i ? v : step.values?.[n] || '')) })} />)}
      {step.name && <p className="whitespace-pre-line rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-950 dark:bg-emerald-500/10 dark:text-emerald-100">{summary(step, [])}</p>}
      <p className="text-xs text-slate-600 dark:text-slate-400">Sent by itself. Send only to customers who agreed to get your messages. Who writes STOP gets nothing more.</p>
    </div>
  );
}

export function StartForm({ flow, onChange }: { flow: Pick<Flow, 'trigger' | 'stopWhenClosed'>; onChange: (patch: Partial<Flow>) => void }) {
  const { trigger } = flow;
  const tick = 'h-4 w-4 accent-[#2E5EFF]';
  return (
    <div className="space-y-4">
      <Select
        label="Start when" value={trigger.event} options={[['new_lead', 'A new lead comes in'], ['status_change', 'A lead moves to a stage']]}
        onChange={(event) => onChange({ trigger: { event: event as any, sources: [], status: event === 'status_change' ? 'quoted' : '' } })}
      />
      {trigger.event === 'status_change' ? (
        <Select label="Stage" value={trigger.status} options={STAGES} onChange={(status) => onChange({ trigger: { ...trigger, status } })} />
      ) : (
        <fieldset>
          <legend className="text-sm font-semibold text-slate-800 dark:text-slate-200">Only leads from</legend>
          <p className="mb-2 text-xs text-slate-600 dark:text-slate-400">Choose nothing for leads from everywhere.</p>
          {SOURCES.map(([key, name]) => (
            <label key={key} className="flex items-center gap-2 py-1 text-sm text-slate-900 dark:text-slate-100">
              <input type="checkbox" className={tick} checked={trigger.sources.includes(key)} onChange={(e) => onChange({ trigger: { ...trigger, sources: e.target.checked ? [...trigger.sources, key] : trigger.sources.filter((s) => s !== key) } })} />
              {name}
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex items-start gap-2 border-t border-slate-200 pt-4 text-sm text-slate-900 dark:border-[#2A3042] dark:text-slate-100">
        <input type="checkbox" className={`${tick} mt-0.5`} checked={flow.stopWhenClosed} onChange={(e) => onChange({ stopWhenClosed: e.target.checked })} />
        <span>Stop when the lead is won or lost<span className="block text-xs text-slate-600 dark:text-slate-400">No more messages after the deal is closed.</span></span>
      </label>
      <p className="text-xs text-slate-600 dark:text-slate-400">Each lead goes through a flow once. Leads from an Excel import do not start a flow.</p>
    </div>
  );
}
