/** All flows of the company: turn them on or off, change them, and see what they did. */
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, History, Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { askConfirm } from '../common/ConfirmDialog';
import { flowsApi } from '../../services/api';
import { ErrorNote, Loading, countOf, mainBtn, plainBtn, serverMessage, timeOf } from '../inventory/inventoryUi';
import { FlowLog, GoodNote, Segments, Switch, card, iconBtn } from '../settings/DetailParts';
import { FlowEditor } from './FlowEditor';
import { Flow, KINDS, Person, READY, StepType, allSteps, triggerText } from './flowModel';

interface Data {
  flows: Flow[];
  people: Person[];
  mailReady: boolean;
  whatsappReady: boolean;
}

export default function FlowsTab() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [edit, setEdit] = useState<any>(null); // the flow in the editor
  const [choosing, setChoosing] = useState(false);
  const [history, setHistory] = useState<Flow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<'all' | 'problems' | null>(null); // what all flows did

  const load = useCallback(async () => {
    try {
      setData((await flowsApi.list()).data);
      setError(null);
    } catch (err) {
      setError(serverMessage(err, 'The flows could not be loaded.'));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const run = async (id: string, action: () => Promise<unknown>, message: string, problem: string) => {
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(message);
      await load();
    } catch (err) {
      setError(serverMessage(err, problem));
    } finally {
      setBusy(null);
    }
  };

  const turn = async (f: Flow) => {
    const mails = allSteps(f.steps).filter((s) => s.type === 'email').length;
    const ok = f.isOn
      ? await askConfirm({ title: `Turn off "${f.name}"?`, text: f.counts.running ? `${countOf(f.counts.running, 'lead')} still in this flow will stop and get nothing more.` : 'New leads will not start this flow.', yes: 'Turn off', danger: f.counts.running > 0 })
      : await askConfirm({
          title: `Turn on "${f.name}"?`,
          text: `${mails ? `From now on the CRM sends ${mails === 1 ? 'an email' : `up to ${mails} emails`} to each customer by itself, from your company address.` : 'From now on the CRM does these steps by itself.'}\n\nIt starts when: ${triggerText(f.trigger).toLowerCase()}. Leads you already have are not touched.`,
          yes: 'Turn on',
        });
    if (ok) await run(f.id, () => flowsApi.setOn(f.id, !f.isOn), f.isOn ? `"${f.name}" is off.` : `"${f.name}" is on.`, 'It could not be changed.');
  };

  const remove = async (f: Flow) => {
    if (await askConfirm({ title: `Delete "${f.name}"?`, text: f.isOn ? 'The flow is on. It stops now, also for leads that are in it.' : 'You cannot get it back.', yes: 'Delete', danger: true }))
      await run(f.id, () => flowsApi.remove(f.id), `"${f.name}" is deleted.`, 'The flow could not be deleted.');
  };

  if (edit)
    return (
      <>
        {notice && <div className="mb-4"><GoodNote>{notice}</GoodNote></div>}
        <FlowEditor
          start={edit} people={data?.people || []}
          onClose={() => { setEdit(null); setNotice(null); void load(); }}
          onSaved={(_id, message) => setNotice(message)}
        />
      </>
    );
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading flows..." />;

  const ready = (
    <div className="grid gap-3 sm:grid-cols-2">
      {READY.map((r) => (
        <button key={r.title} type="button" onClick={() => { setChoosing(false); setNotice(null); setEdit(r.make()); }} className="rounded-xl border border-slate-300 bg-white p-4 text-left hover:border-crm-blue dark:border-[#2A3042] dark:bg-[#181B26] dark:hover:border-crm-blue">
          <span className="block text-sm font-bold text-slate-900 dark:text-white">{r.title}</span>
          <span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">{r.text}</span>
        </button>
      ))}
    </div>
  );

  const problems = data.flows.reduce((n, f) => n + f.counts.failed, 0);
  const change = (f: Flow) => { setNotice(null); setEdit({ id: f.id, isOn: f.isOn, name: f.name, trigger: f.trigger, steps: f.steps, stopWhenClosed: f.stopWhenClosed }); };
  return (
    <div className="space-y-4">
      {data.flows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-600 dark:text-slate-400"><b className="text-slate-900 dark:text-white">{data.flows.filter((f) => f.isOn).length}</b> of {data.flows.length} on</p>
          <div className="flex flex-wrap gap-2">
            {problems > 0 && <button type="button" onClick={() => setLog('problems')} className={`${plainBtn} !text-red-700 dark:!text-red-300`}><AlertTriangle size={14} aria-hidden="true" /> {countOf(problems, 'problem')}</button>}
            <button type="button" onClick={() => setLog('all')} className={plainBtn}><History size={14} aria-hidden="true" /> History</button>
            <button type="button" onClick={() => setChoosing(true)} className={mainBtn}><Plus size={15} aria-hidden="true" /> New flow</button>
          </div>
        </div>
      )}
      {!data.mailReady && !data.whatsappReady && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle size={15} aria-hidden="true" /> Nothing can be sent yet. <Link to="/settings/mail" className="font-bold underline">Connect email</Link> or <Link to="/start-setup?tab=whatsapp" className="font-bold underline">WhatsApp</Link>
        </p>
      )}
      <GoodNote>{notice}</GoodNote>
      <ErrorNote>{error}</ErrorNote>

      {!data.flows.length ? (
        <div className="space-y-3">
          <p className="text-base font-bold text-slate-900 dark:text-white">Choose a flow to start</p>
          {ready}
        </div>
      ) : (
        <ul className={`${card} divide-y divide-slate-100 dark:divide-[#2A3042]/70`}>
          {data.flows.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <span className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:flex ${f.isOn ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400'}`}><Zap size={17} aria-hidden="true" /></span>
              <button type="button" onClick={() => change(f)} className="group min-w-0 flex-1 basis-52 text-left">
                <span className="block break-words text-sm font-bold text-slate-900 group-hover:text-crm-blue dark:text-white">{f.name}</span>
                <span className="block text-xs text-slate-600 dark:text-slate-400">
                  {[triggerText(f.trigger), countOf(allSteps(f.steps).length, 'step'), f.counts.running ? `${f.counts.running} running` : '', f.counts.done ? `${f.counts.done} finished` : ''].filter(Boolean).join(' · ')}
                </span>
              </button>
              <Switch on={f.isOn} label={f.name} disabled={busy === f.id} onClick={() => void turn(f)} />
              <div className="flex">
                <button type="button" onClick={() => change(f)} aria-label={`Change ${f.name}`} title="Change" className={iconBtn}><Pencil size={15} aria-hidden="true" /></button>
                <button type="button" onClick={() => setHistory(f)} aria-label={`History of ${f.name}`} title="History" className={iconBtn}><History size={15} aria-hidden="true" /></button>
                <button type="button" onClick={() => void remove(f)} aria-label={`Delete ${f.name}`} title="Delete" className={`${iconBtn} hover:!text-red-600`}><Trash2 size={15} aria-hidden="true" /></button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {log && (
        <AccessibleModal isOpen onClose={() => setLog(null)} title="History" icon={<History size={18} className="text-crm-blue" />} maxWidth="max-w-4xl">
          <div className="space-y-4 p-4 sm:p-5">
            <Segments label="What to show" now={log} items={[['all', 'All'], ['problems', 'Problems']]} onChange={setLog} />
            <FlowLog key={log} problems={log === 'problems'} />
          </div>
        </AccessibleModal>
      )}
      <AccessibleModal isOpen={choosing} onClose={() => setChoosing(false)} title="New flow" subtitle="Nothing is sent until you turn it on." icon={<Zap size={20} className="text-crm-blue" />} maxWidth="max-w-2xl">
        <div className="p-4 sm:p-5">{ready}</div>
      </AccessibleModal>
      {history && <HistoryModal flow={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

interface Run {
  id: string;
  state: 'running' | 'done' | 'stopped';
  reason: string | null;
  startedAt: string;
  nextAt: string;
  lead: { id: string; leadNumber: string; customerName: string };
  logs: { type: StepType; result: 'doing' | 'done' | 'skipped' | 'failed'; detail: string; createdAt: string }[];
}
const RESULT = { doing: 'Not sure if it finished', done: '', skipped: 'Skipped: ', failed: 'Problem: ' };

function HistoryModal({ flow, onClose }: { flow: Flow; onClose: () => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    flowsApi.runs(flow.id).then((r) => setRuns(r.data)).catch((err) => setError(serverMessage(err, 'The history could not be loaded.')));
  }, [flow.id]);

  return (
    <AccessibleModal isOpen onClose={onClose} title="History" subtitle={flow.name} icon={<History size={20} className="text-crm-blue" />} maxWidth="max-w-2xl">
      <div className="space-y-2 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        {!runs && !error && <Loading label="Loading the history..." />}
        {runs?.length === 0 && <p className="py-8 text-center text-sm text-slate-600 dark:text-slate-400">No lead has gone through this flow yet.</p>}
        {runs?.map((r) => (
          <details key={r.id} className="rounded-lg border border-slate-200 text-sm text-slate-900 dark:border-[#2A3042] dark:text-slate-100">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <span className="min-w-0"><b>{r.lead.customerName}</b> <span className="text-slate-600 dark:text-slate-400">{r.lead.leadNumber}</span></span>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                {r.logs.some((l) => l.result === 'failed') && <b className="mr-2 text-red-700 dark:text-red-300">Problem</b>}
                {r.state === 'running' ? `Goes on ${timeOf(r.nextAt)}` : r.state === 'done' ? 'Finished' : r.reason || 'Stopped'}
              </span>
            </summary>
            <ol className="space-y-1.5 border-t border-slate-100 px-3 py-2.5 dark:border-[#2A3042]">
              <li className="text-xs text-slate-600 dark:text-slate-400">{timeOf(r.startedAt)} · Started</li>
              {r.logs.map((l, i) => (
                <li key={i} className="flex flex-wrap gap-x-2">
                  <span className="text-xs leading-5 text-slate-600 dark:text-slate-400">{timeOf(l.createdAt)}</span>
                  <b>{KINDS[l.type]?.label || l.type}</b>
                  <span className={`min-w-0 break-words ${l.result === 'failed' ? 'font-semibold text-red-700 dark:text-red-300' : 'text-slate-700 dark:text-slate-300'}`}>{RESULT[l.result]}{l.type === 'wait' && l.detail ? `until ${timeOf(l.detail)}` : l.detail}</span>
                </li>
              ))}
            </ol>
          </details>
        ))}
        {runs?.length === 50 && <p className="text-center text-xs text-slate-600 dark:text-slate-400">The last 50 leads are shown.</p>}
      </div>
    </AccessibleModal>
  );
}
