/** Builds one flow from top to bottom: press + to add a step, press a step to change it. */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, PlayCircle, Plus, Trash2, X, Zap } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { askConfirm } from '../common/ConfirmDialog';
import { flowsApi, leadsApi } from '../../services/api';
import { useMinWidth } from '../../hooks/useNavModel';
import { useUnsaved } from '../../hooks/useUnsaved';
import { ErrorNote, Field, control, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { Flow, KINDS, Person, Step, StepType, changeStep, findStep, insertStep, isEmpty, moveStep, newStep, removeStep, summary, triggerText, allSteps } from './flowModel';
import { StartForm, StepForm } from './StepForm';
import { TypeSelect } from '../common/TypeSelect';

type Draft = Omit<Flow, 'id' | 'isOn' | 'counts'> & { id?: string; isOn?: boolean };
interface Props {
  start: Draft;
  people: Person[];
  onClose: () => void;
  onSaved: (id: string, message: string) => void;
}

const Line = ({ short }: { short?: boolean }) => <span aria-hidden="true" className={`mx-auto block w-px bg-slate-300 dark:bg-slate-600 ${short ? 'h-3' : 'h-5'}`} />;
const START = 'start';

export function FlowEditor({ start, people, onClose, onSaved }: Props) {
  const [flow, setFlow] = useState<Draft>(start);
  const [saved, setSaved] = useState(JSON.stringify(start));
  const [open, setOpen] = useState<string | null>(null); // the step whose form is open
  const [adding, setAdding] = useState<{ list: string; at: number } | null>(null); // where the new step goes
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [trying, setTrying] = useState(false);
  const wide = useMinWidth(1280);
  const board = useRef<HTMLDivElement>(null);
  const [formTop, setFormTop] = useState(0);
  // The form stands beside the step it belongs to, also far down in a long flow
  useLayoutEffect(() => {
    const card = open && board.current?.querySelector(`[data-step="${open}"]`);
    setFormTop(card && board.current ? Math.max(0, card.getBoundingClientRect().top - board.current.getBoundingClientRect().top) : 0);
  }, [open, flow.steps, wide]);

  const dirty = JSON.stringify(flow) !== saved || !flow.id;
  useUnsaved(dirty);

  const setSteps = (steps: Step[]) => setFlow((f) => ({ ...f, steps }));
  const step = open && open !== START ? findStep(flow.steps, open) : undefined;

  const leave = async () => {
    if (dirty && !(await askConfirm({ title: 'Leave without saving?', text: 'Your changes to this flow are not saved yet.', yes: 'Leave', no: 'Stay', danger: true }))) return;
    onClose();
  };

  const save = async () => {
    const empty = allSteps(flow.steps).find(isEmpty);
    if (!flow.name.trim()) return setError('Give the flow a name.');
    if (empty) {
      setOpen(empty.id);
      return setError(`Fill in the step "${KINDS[empty.type].label}" first.`);
    }
    setSaving(true);
    setError(null);
    try {
      const body = { name: flow.name.trim(), trigger: flow.trigger, steps: flow.steps, stopWhenClosed: flow.stopWhenClosed };
      const { data } = flow.id ? await flowsApi.update(flow.id, body) : await flowsApi.create(body);
      const next = { ...flow, id: data.id };
      setFlow(next);
      setSaved(JSON.stringify(next));
      onSaved(data.id, flow.isOn ? 'Saved. New leads get the new steps.' : 'Saved. The flow is still off: turn it on in the list when you are ready.');
    } catch (err) {
      setError(serverMessage(err, 'The flow could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (s: Step) => {
    const inside = allSteps([s]).length - 1;
    if (inside && !(await askConfirm({ title: 'Remove this check?', text: `The ${inside === 1 ? 'step' : `${inside} steps`} under Yes and No will also be removed.`, yes: 'Remove', danger: true }))) return;
    setSteps(removeStep(flow.steps, s.id));
    setOpen(null);
  };

  const addAt = (list: string, at: number) => (
    <button type="button" onClick={() => setAdding({ list, at })} aria-label="Add a step here" title="Add a step here" className="mx-auto flex h-7 w-7 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-600 hover:border-crm-blue hover:bg-crm-blue hover:text-white dark:border-slate-600 dark:bg-[#181B26] dark:text-slate-300">
      <Plus size={15} aria-hidden="true" />
    </button>
  );
  const add = (type: StepType) => {
    if (!adding) return;
    const s = newStep(type);
    setSteps(insertStep(flow.steps, adding.list, adding.at, s));
    setAdding(null);
    if (type !== 'stop') setOpen(s.id);
  };
  // "Stop" only fits at the end of a list; a check can be inside another check, but not deeper
  const kinds = (Object.keys(KINDS) as StepType[]).filter((t) => {
    if (!adding) return false;
    const [parent, side] = adding.list.split(':');
    const length = side ? findStep(flow.steps, parent)?.[side as 'yes' | 'no']?.length || 0 : flow.steps.length;
    if (t === 'stop') return adding.at === length;
    return t !== 'check' || !side || allSteps(flow.steps).filter((s) => s.type === 'check' && findStep([s], parent)).length < 2;
  });

  const steps = (list: Step[], name: string): React.ReactNode => (
    <div>
      {list.map((s, i) => {
        const { label, icon: Icon, tone } = KINDS[s.type];
        const on = open === s.id;
        return (
          <React.Fragment key={s.id}>
            <Line short />
            {addAt(name, i)}
            <Line short />
            <div data-step={s.id} className={`mx-auto w-full max-w-md rounded-xl border bg-white dark:bg-[#181B26] ${on ? 'border-crm-blue ring-1 ring-crm-blue' : isEmpty(s) ? 'border-amber-500' : 'border-slate-300 dark:border-[#2A3042]'}`}>
              <div className="flex items-center gap-1 pr-2">
                <button type="button" onClick={() => setOpen(on ? null : s.id)} aria-expanded={on} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}><Icon size={17} aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-slate-900 dark:text-white">{label}</span>
                    <span className={`block text-xs ${isEmpty(s) ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-400'} ${s.type === 'check' ? '' : 'truncate'}`}>{isEmpty(s) ? 'Fill this in' : summary(s, people)}</span>
                  </span>
                </button>
                {i > 0 && <button type="button" onClick={() => setSteps(moveStep(flow.steps, name, i, -1))} aria-label={`Move "${label}" up`} title="Move up" className="p-1.5 text-slate-500 hover:text-crm-blue"><ArrowUp size={15} /></button>}
                {i < list.length - 1 && <button type="button" onClick={() => setSteps(moveStep(flow.steps, name, i, 1))} aria-label={`Move "${label}" down`} title="Move down" className="p-1.5 text-slate-500 hover:text-crm-blue"><ArrowDown size={15} /></button>}
                <button type="button" onClick={() => void remove(s)} aria-label={`Remove "${label}"`} title="Remove" className="p-1.5 text-slate-500 hover:text-red-600"><Trash2 size={15} /></button>
              </div>
            </div>
            {s.type === 'check' && (
              <>
                <Line />
                {/* Side by side when there is room for both, else one below the other: also right for a check inside a check */}
                <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr))]">
                  {(['yes', 'no'] as const).map((side) => (
                    <div key={side} className={`rounded-xl border border-dashed p-2 pb-3 sm:p-3 ${side === 'yes' ? 'border-emerald-500/60' : 'border-red-500/50'}`}>
                      <p className={`text-center text-xs font-black uppercase tracking-wider ${side === 'yes' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>{side === 'yes' ? 'Yes' : 'No'}</p>
                      {steps(s[side] || [], `${s.id}:${side}`)}
                      {!s[side]?.length && <p className="mt-2 text-center text-xs text-slate-600 dark:text-slate-400">Nothing extra. It goes on below.</p>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </React.Fragment>
        );
      })}
      {list.at(-1)?.type !== 'stop' && (
        <>
          <Line short />
          {addAt(name, list.length)}
        </>
      )}
    </div>
  );

  const form = step ? (
    <StepForm key={step.id} step={step} people={people} onChange={(patch) => setSteps(changeStep(flow.steps, step.id, patch))} />
  ) : open === START ? (
    <StartForm flow={flow} onChange={(patch) => setFlow((f) => ({ ...f, ...patch }))} />
  ) : null;
  const formTitle = step ? KINDS[step.type].label : 'How the flow starts';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void leave()} className={plainBtn}><ArrowLeft size={15} aria-hidden="true" /> All flows</button>
        <input aria-label="Name of the flow" maxLength={100} value={flow.name} onChange={(e) => setFlow((f) => ({ ...f, name: e.target.value }))} className={`${control} min-w-0 flex-1 basis-52 font-bold`} />
        <button type="button" onClick={() => setTrying(true)} disabled={!flow.steps.length} className={plainBtn}><PlayCircle size={15} aria-hidden="true" /> Try it</button>
        <button type="button" onClick={() => void save()} disabled={saving || !dirty} className={mainBtn}>{saving ? 'Saving' : dirty ? 'Save' : 'Saved'}</button>
      </div>
      <ErrorNote>{error}</ErrorNote>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div ref={board} className="rounded-2xl border border-slate-200 bg-slate-50 p-3 pb-8 dark:border-[#2A3042] dark:bg-[#12151F] sm:p-6">
          <button type="button" data-step={START} onClick={() => setOpen(open === START ? null : START)} aria-expanded={open === START} className={`mx-auto flex w-full max-w-md items-center gap-3 rounded-xl border-2 bg-white p-3 text-left dark:bg-[#181B26] ${open === START ? 'border-crm-blue' : 'border-crm-blue/40 hover:border-crm-blue'}`}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-crm-blue text-white"><Zap size={17} aria-hidden="true" /></span>
            <span className="min-w-0"><span className="block text-xs font-bold uppercase tracking-wider text-crm-blue">Start</span><span className="block text-sm font-bold text-slate-900 dark:text-white">{triggerText(flow.trigger)}</span></span>
          </button>
          {steps(flow.steps, '')}
          {flow.steps.at(-1)?.type !== 'stop' && <><Line short /><p className="text-center text-xs font-semibold text-slate-600 dark:text-slate-400">{flow.steps.length ? 'The flow ends' : 'Press + to add the first step'}</p></>}
        </div>

        {wide && (
          <aside style={{ marginTop: formTop }} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26]" aria-label="Step">
            {form ? (
              <>
                <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#2A3042]">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{formTitle}</h3>
                  <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"><X size={17} /></button>
                </div>
                {form}
              </>
            ) : (
              <p className="py-10 text-center text-sm text-slate-600 dark:text-slate-400">Press a step to change it.</p>
            )}
          </aside>
        )}
      </div>

      {!wide && (
        <AccessibleModal isOpen={Boolean(form)} onClose={() => setOpen(null)} title={formTitle} maxWidth="max-w-lg">
          <div className="space-y-4 p-4 sm:p-5">
            {form}
            <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-[#2A3042]"><button type="button" onClick={() => setOpen(null)} className={mainBtn}>Done</button></div>
          </div>
        </AccessibleModal>
      )}
      <AccessibleModal isOpen={Boolean(adding)} onClose={() => setAdding(null)} title="Add a step" icon={<Plus size={20} className="text-crm-blue" />} maxWidth="max-w-xl">
        <div className="grid gap-1 p-3 sm:grid-cols-2 sm:p-4">
          {kinds.map((t) => {
            const { label, hint, icon: Icon, tone } = KINDS[t];
            return (
              <button key={t} type="button" onClick={() => add(t)} className="flex items-center gap-3 rounded-lg p-2.5 text-left hover:bg-slate-100 dark:hover:bg-white/5">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}><Icon size={17} aria-hidden="true" /></span>
                <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900 dark:text-white">{label}</span><span className="block text-xs text-slate-600 dark:text-slate-400">{hint}</span></span>
              </button>
            );
          })}
        </div>
      </AccessibleModal>
      {trying && <TryModal steps={flow.steps} onClose={() => setTrying(false)} />}
    </div>
  );
}

/** Shows every step with the customer's details filled in. Nothing is sent. */
function TryModal({ steps, onClose }: { steps: Step[]; onClose: () => void }) {
  const [leads, setLeads] = useState<{ id: string; leadNumber: string; customerName: string }[]>([]);
  const [leadId, setLeadId] = useState('');
  const [result, setResult] = useState<{ lead: string; steps: { id: string; type: StepType; title: string; text: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    leadsApi.list({ limit: 20 }).then((r: any) => setLeads(r?.data?.items || r?.data?.data || (Array.isArray(r?.data) ? r.data : []))).catch(() => setLeads([]));
  }, []);
  useEffect(() => {
    let live = true;
    setError(null);
    flowsApi.tryOut({ steps, ...(leadId ? { leadId } : {}) })
      .then((r) => live && setResult(r.data))
      .catch((err) => live && (setResult(null), setError(serverMessage(err, 'The flow could not be tried.'))));
    return () => {
      live = false;
    };
  }, [steps, leadId]);

  return (
    <AccessibleModal isOpen onClose={onClose} title="Try it" subtitle="Nothing is sent and nothing is changed." icon={<PlayCircle size={20} className="text-crm-blue" />} maxWidth="max-w-xl">
      <div className="space-y-4 p-4 sm:p-5">
        <Field label="Show it for">
          <TypeSelect label="Lead" className={`${control} w-full`} value={leadId} onChange={setLeadId} empty="An example customer" options={leads.map((l) => ({ value: l.id, label: l.customerName, hint: l.leadNumber }))} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        {result && (
          <ol className="space-y-2">
            {result.steps.map((s, i) => {
              const { label, icon: Icon, tone } = KINDS[s.type];
              return (
                <li key={`${s.id}${i}`} className="flex gap-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-[#2A3042]">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone}`}><Icon size={15} aria-hidden="true" /></span>
                  <div className="min-w-0 text-slate-900 dark:text-slate-100">
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">{label}</p>
                    <p className="break-words font-semibold">{s.type === 'check' ? `${summary(findStep(steps, s.id) || newStep('check'), [])} ${s.title}` : s.title}</p>
                    {s.text && <p className="mt-1 whitespace-pre-line break-words text-slate-700 dark:text-slate-300">{s.text}</p>}
                  </div>
                </li>
              );
            })}
            {!result.steps.length && <li className="text-sm text-slate-600 dark:text-slate-400">Nothing happens for this lead.</li>}
          </ol>
        )}
      </div>
    </AccessibleModal>
  );
}
