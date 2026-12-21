/** The company's own WhatsApp account at Meta: connect it, test it, and see what was sent. */
import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, History, Inbox, MessageCircle, RefreshCw, Send, Unplug } from 'lucide-react';
import { getPublicWebhookBaseUrl, webhooksApi, whatsappApi } from '../../services/api';
import { askConfirm } from '../common/ConfirmDialog';
import { AccessibleModal } from '../common/AccessibleModal';
import { Empty, ErrorNote, Field, Loading, Pager, control, mainBtn, plainBtn, serverMessage, tableBox, tbodyCls, theadCls, timeOf } from '../inventory/inventoryUi';
import { CopyField, GoodNote, HowStep, Segments, StatusBar, Strip, card, usePaged } from '../settings/DetailParts';

export interface WaTemplate {
  name: string;
  language: string;
  category: string;
  body: string;
  fields: string[];
  named: boolean;
}
interface Status {
  connected: boolean;
  hasSecret: boolean;
  account: { phone: string; name: string; phoneNumberId: string; wabaId: string; dailyLimit: number; problem: string | null; health: 'good' | 'warning' | 'bad' | null; healthNote: string | null; healthAt: string | null; quality: string | null; tier: string | null; repliesOn: boolean | null } | null;
  counts: { today: number; month: number; failed: number; answers: number; stopped: number };
}
const full = `${control} w-full`;
export const waText = (t: Pick<WaTemplate, 'body' | 'fields'>, values: string[]) => t.body.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, f) => values[t.fields.indexOf(f)]?.trim() || all);

export default function WhatsAppTab() {
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<'connect' | 'test' | 'history' | 'receive' | null>(null);
  const [checking, setChecking] = useState(false);
  const [limit, setLimit] = useState('');

  const load = useCallback(async () => {
    try {
      const { data: d } = await whatsappApi.status();
      setData(d);
      setLimit(String(d.account?.dailyLimit || ''));
    } catch (err) {
      setError(serverMessage(err, 'WhatsApp could not be loaded.'));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const show = (what: typeof open) => { setError(null); setNotice(null); setOpen(what); };
  const saveLimit = async () => {
    setError(null);
    setNotice(null);
    try {
      await whatsappApi.setLimit(Number(limit));
      setNotice('The limit is saved.');
      await load();
    } catch (err) {
      setError(serverMessage(err, 'The limit could not be saved.'));
    }
  };
  const checkNow = async () => {
    setChecking(true); setError(null); setNotice(null);
    try { await whatsappApi.check(); await load(); } catch (err) { setError(serverMessage(err, 'The check could not be done.')); } finally { setChecking(false); }
  };
  const disconnect = async () => {
    if (!(await askConfirm({ title: 'Disconnect WhatsApp?', text: 'Flows can no longer send WhatsApp messages. What was sent stays in your leads.', yes: 'Disconnect', danger: true }))) return;
    setError(null);
    try {
      await whatsappApi.disconnect();
      setNotice('WhatsApp is disconnected.');
      await load();
    } catch (err) {
      setError(serverMessage(err, 'It could not be disconnected.'));
    }
  };

  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading..." />;
  const a = data.account;
  return (
    <div className="space-y-4">
      {!open && <><ErrorNote>{error}</ErrorNote><GoodNote>{notice}</GoodNote></>}
      <section className={`${card} space-y-4 p-4 sm:p-5`}>
        <StatusBar good={data.connected && !a?.problem && (a?.health === 'good' || !a?.health)} title={!a ? 'WhatsApp is not connected yet' : a.health === 'bad' || a.problem ? 'WhatsApp needs attention' : a.health === 'warning' ? 'WhatsApp works, with a warning' : 'WhatsApp is connected'} text={a ? [a.phone, a.name].filter(Boolean).join(' · ') : 'Send messages by themselves, from your own number.'}>
          {a && <button type="button" onClick={() => show('history')} className={plainBtn}><History size={14} aria-hidden="true" /> History</button>}
          {a && <button type="button" onClick={() => show('receive')} className={plainBtn}><Inbox size={14} aria-hidden="true" /> Test receiving</button>}
          {a && <button type="button" onClick={() => show('test')} className={plainBtn}><Send size={14} aria-hidden="true" /> Send a test</button>}
          <button type="button" onClick={() => show('connect')} className={a ? plainBtn : mainBtn}>{a ? 'Change' : 'Connect WhatsApp'}</button>
        </StatusBar>
        {a?.problem && <ErrorNote>{a.problem}</ErrorNote>}
        {a && <HealthPanel a={a} checking={checking} onCheck={() => void checkNow()} />}
        {a && !data.hasSecret && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">Sending works. For answers and delivery reports, press Change and add the app secret.</p>}
      </section>

      {a && (
        <>
          <Strip items={[['Sent in 24 hours', data.counts.today], ['Sent in 30 days', data.counts.month], ['Answers', data.counts.answers], ['Not sent', data.counts.failed, true]]} />
          <section className={`${card} flex flex-wrap items-end justify-between gap-4 p-4 sm:p-5`}>
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void saveLimit(); }}>
              <Field label="Most messages in 24 hours"><input type="number" min={1} max={10000} value={limit} onChange={(e) => setLimit(e.target.value)} className={`${control} w-32`} /></Field>
              <button type="submit" disabled={!limit || Number(limit) === a.dailyLimit} className={plainBtn}>Save</button>
            </form>
            <div className="flex flex-wrap items-center gap-4 text-sm text-slate-600 dark:text-slate-400">
              {data.counts.stopped > 0 && <span>{data.counts.stopped} {data.counts.stopped === 1 ? 'customer' : 'customers'} wrote STOP</span>}
              <button type="button" onClick={() => void disconnect()} className="inline-flex items-center gap-1.5 font-semibold text-red-700 hover:underline dark:text-red-300"><Unplug size={14} aria-hidden="true" /> Disconnect</button>
            </div>
          </section>
        </>
      )}

      {open === 'connect' && <Connect status={data} onClose={() => setOpen(null)} onDone={(text) => { setOpen(null); setNotice(text); void load(); }} />}
      {open === 'test' && <Test onClose={() => setOpen(null)} onSent={() => void load()} />}
      {open === 'receive' && a && <TestReceiving phone={a.phone} onClose={() => { setOpen(null); void load(); }} />}
      {open === 'history' && <AccessibleModal isOpen onClose={() => setOpen(null)} title="Sent messages" icon={<History size={18} />} maxWidth="max-w-3xl"><div className="p-4 sm:p-5"><Log /></div></AccessibleModal>}
    </div>
  );
}

function Connect({ status, onClose, onDone }: { status: Status; onClose: () => void; onDone: (text: string) => void }) {
  const [f, setF] = useState({ phoneNumberId: status.account?.phoneNumberId || '', wabaId: status.account?.wabaId || '', token: '', appSecret: '', pin: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [link, setLink] = useState('');
  const [code, setCode] = useState('');
  useEffect(() => {
    webhooksApi.getConfig()
      .then(({ data: d }: any) => setLink(d.webhookKey?.startsWith('whk_') ? `${d.publicBaseUrl || getPublicWebhookBaseUrl() || window.location.origin}/api/v1/webhooks/whatsapp/${d.webhookKey}` : ''))
      .catch(() => setError('Your link could not be loaded. Close this window and try again.'));
  }, []);
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { data } = await whatsappApi.connect(f);
      onDone(`${data.phone || 'Your number'} is connected.${data.subscribed ? '' : ' Meta did not turn on answers: check the rights of the token.'}`);
    } catch (err) {
      setError(serverMessage(err, 'WhatsApp could not be connected.'));
    } finally {
      setSaving(false);
    }
  };
  const newCode = async () => {
    try {
      setCode((await webhooksApi.newVerifyToken()).data.code);
    } catch (err) {
      setError(serverMessage(err, 'The token could not be made.'));
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title={status.connected ? 'Change the connection' : 'Connect WhatsApp'} subtitle="Your own account at Meta. Meta sends the bill to you." icon={<MessageCircle size={18} />} maxWidth="max-w-xl">
      <form onSubmit={(e) => void save(e)} className="space-y-5 p-4 sm:p-5">
        <ol className="space-y-5">
          <HowStep n={1} title="Open your app at Meta">
            <p>You need a Meta Business account and an app with WhatsApp. Open <b>WhatsApp, API setup</b> there.</p>
            <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer" className={plainBtn}>Open Meta <ExternalLink size={14} aria-hidden="true" /></a>
          </HowStep>
          <HowStep n={2} title="Copy these from Meta">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone number ID"><input required inputMode="numeric" autoComplete="off" value={f.phoneNumberId} onChange={(e) => set({ phoneNumberId: e.target.value })} className={full} /></Field>
              <Field label="WhatsApp Business account ID"><input required inputMode="numeric" autoComplete="off" value={f.wabaId} onChange={(e) => set({ wabaId: e.target.value })} className={full} /></Field>
            </div>
            <Field label="Token" hint="Business settings, System users, Generate token. Choose whatsapp_business_messaging and whatsapp_business_management, and no end date.">
              <input type="password" autoComplete="off" required={!status.connected} value={f.token} onChange={(e) => set({ token: e.target.value })} placeholder={status.connected ? 'Saved. Paste a new one to replace it.' : ''} className={full} />
            </Field>
            <Field label="App secret" hint="App settings, Basic. Needed: without it, customers' answers and delivery reports cannot be received.">
              <input type="password" autoComplete="off" required={!status.hasSecret} value={f.appSecret} onChange={(e) => set({ appSecret: e.target.value })} placeholder={status.hasSecret ? 'Saved. Paste a new one to replace it.' : ''} className={full} />
            </Field>
            <details>
              <summary className="cursor-pointer font-semibold text-crm-blue">A new number that never sent anything?</summary>
              <div className="mt-2"><Field label="PIN, 6 digits" hint="Choose one and write it down. Meta asks for it when you move the number."><input inputMode="numeric" maxLength={6} autoComplete="off" value={f.pin} onChange={(e) => set({ pin: e.target.value })} className={`${control} w-32`} /></Field></div>
            </details>
          </HowStep>
          <HowStep n={3} title="Get the customers' answers">
            <p>In Meta open <b>WhatsApp, Configuration</b>, paste both, press <b>Verify and save</b>, then turn on <b>messages</b>.</p>
            <CopyField label="Link (Callback URL)" value={link} onError={setError} />
            {code ? <CopyField label="Verify token" value={code} onError={setError} /> : <button type="button" onClick={() => void newCode()} className={plainBtn}>Make the verify token</button>}
          </HowStep>
        </ol>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Asking Meta' : 'Test and save'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}

/** The approved texts of the company, to choose from */
export function useTemplates() {
  const [list, setList] = useState<{ items: WaTemplate[]; others: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    whatsappApi.templates().then((r) => live && setList(r.data)).catch((err) => live && setError(serverMessage(err, 'Your approved texts could not be loaded.')));
    return () => {
      live = false;
    };
  }, []);
  return { list, error };
}
export const templateKey = (t: { name?: string; language?: string }) => (t.name ? `${t.name}|${t.language}` : '');
export const NoTemplates = ({ others }: { others: number }) => (
  <p className="text-sm text-slate-700 dark:text-slate-300">
    {others ? 'None of your texts can be used here yet. They must be approved, without a picture on top or a code.' : 'You have no approved texts yet.'}{' '}
    <a href="https://business.facebook.com/wa/manage/message-templates/" target="_blank" rel="noopener noreferrer" className="font-bold text-crm-blue hover:underline">Make one in WhatsApp Manager</a>
  </p>
);

function Test({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { list, error: loadError } = useTemplates();
  const [to, setTo] = useState('');
  const [key, setKey] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const t = list?.items.find((x) => templateKey(x) === key);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!t) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await whatsappApi.test({ to, name: t.name, language: t.language, values: t.fields.map((_, i) => values[i] || 'Example') });
      setNotice('Meta took the message. It should be on the phone in a few seconds.');
      onSent();
    } catch (err) {
      setError(serverMessage(err, 'The test was not sent.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AccessibleModal isOpen onClose={onClose} title="Send a test" subtitle="To your own phone. Meta charges it like any other message." icon={<Send size={18} />} maxWidth="max-w-md">
      <form onSubmit={(e) => void send(e)} className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{loadError || error}</ErrorNote>
        <GoodNote>{notice}</GoodNote>
        {!list && !loadError && <Loading label="Asking Meta for your texts..." />}
        {list && !list.items.length && <NoTemplates others={list.others} />}
        {list && list.items.length > 0 && (
          <>
            <Field label="Your WhatsApp number"><input required type="tel" value={to} onChange={(e) => setTo(e.target.value)} className={full} /></Field>
            <Field label="Approved text"><select required value={key} onChange={(e) => { setKey(e.target.value); setValues([]); }} className={full}><option value="">Choose</option>{list.items.map((x) => <option key={templateKey(x)} value={templateKey(x)}>{x.name} ({x.language})</option>)}</select></Field>
            {t?.fields.map((f, i) => <Field key={f} label={`Detail ${f}`}><input value={values[i] || ''} placeholder="Example" onChange={(e) => setValues(t.fields.map((_, n) => (n === i ? e.target.value : values[n] || '')))} className={full} /></Field>)}
            {t && <p className="whitespace-pre-line rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-950 dark:bg-emerald-500/10 dark:text-emerald-100">{waText(t, t.fields.map((_, i) => values[i] || 'Example'))}</p>}
            <div className="flex justify-end"><button type="submit" disabled={busy || !t} className={mainBtn}>{busy ? 'Sending' : 'Send'}</button></div>
          </>
        )}
      </form>
    </AccessibleModal>
  );
}

const STATE: Record<string, string> = { sending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Not sent', unknown: 'Not sure' };
interface LogPage { page: number; pages: number; items: { id: string; phone: string; template: string | null; status: string; error: string | null; createdAt: string }[] }
const loadAll = (page: number) => whatsappApi.log(page);
const loadFailed = (page: number) => whatsappApi.log(page, true);
function Log() {
  const [what, setWhat] = useState<'all' | 'failed'>('all');
  const { data, error, setPage } = usePaged<LogPage>(what === 'all' ? loadAll : loadFailed, 'The list could not be loaded.');
  return (
    <div className="space-y-4">
      <Segments label="What to show" now={what} items={[['all', 'All'], ['failed', 'Not sent']]} onChange={setWhat} />
      <ErrorNote>{error}</ErrorNote>
      {!data ? !error && <Loading label="Loading..." /> : !data.items.length ? <Empty title={what === 'all' ? 'Nothing sent yet' : 'No problems'} /> : (
        <>
          <div className={tableBox}>
            <table className="w-full text-sm">
              <thead className={theadCls}><tr>{['When', 'To', 'Text', 'Result'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
              <tbody className={tbodyCls}>
                {data.items.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-3 py-2.5">{timeOf(m.createdAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{m.phone}</td>
                    <td className="px-3 py-2.5">{m.template || 'Own message'}</td>
                    <td className="min-w-[160px] px-3 py-2.5"><span className={m.status === 'failed' ? 'font-bold text-red-700 dark:text-red-300' : ''}>{STATE[m.status] || m.status}</span>{m.error && <span className="block text-xs text-slate-600 dark:text-slate-400">{m.error}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end text-sm text-slate-700 dark:text-slate-300"><Pager page={data.page} pages={data.pages} onPage={setPage} /></div>
        </>
      )}
    </div>
  );
}

const TONE = {
  good: ['bg-emerald-500', 'All checks pass'],
  warning: ['bg-amber-400', 'Works, with a warning'],
  bad: ['bg-red-500', 'Needs attention'],
} as const;

/** The regular check with Meta: green, amber or red, why, and "Check now" */
function HealthPanel({ a, checking, onCheck }: { a: NonNullable<Status['account']>; checking: boolean; onCheck: () => void }) {
  const tone = a.health ? TONE[a.health] : null;
  const when = a.healthAt ? new Date(a.healthAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const chip = 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300';
  return (
    <div className="rounded-xl border border-slate-200 p-3 text-sm dark:border-[#2A3042]" aria-label="Connection check" role="group">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${tone ? tone[0] : 'bg-slate-300'}`} aria-hidden="true" />
        <span className="font-semibold text-slate-900 dark:text-white">{tone ? tone[1] : 'Not checked yet'}</span>
        {a.quality && <span className={chip}>Quality: {a.quality.toLowerCase()}</span>}
        {a.tier && <span className={chip}>Limit: {a.tier.replace(/^TIER_/, '').replace('_', ' ').toLowerCase()}</span>}
        {a.repliesOn !== null && <span className={chip}>Replies: {a.repliesOn ? 'on' : 'off'}</span>}
        {when && <span className="text-xs text-slate-500 dark:text-slate-400">checked {when}</span>}
        <button type="button" disabled={checking} onClick={onCheck} className={`${plainBtn} ml-auto`}><RefreshCw size={14} className={checking ? 'animate-spin' : ''} aria-hidden="true" /> {checking ? 'Checking' : 'Check now'}</button>
      </div>
      {a.healthNote && a.health !== 'good' && <p className={`mt-2 ${a.health === 'bad' ? 'text-red-700 dark:text-red-300' : 'text-amber-800 dark:text-amber-200'}`}>{a.healthNote}</p>}
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">The CRM checks this every 6 hours and emails the admins when something breaks.</p>
    </div>
  );
}

/** "Test receiving": the admin writes to the company number from their own phone and sees it arrive */
function TestReceiving({ phone, onClose }: { phone: string; onClose: () => void }) {
  const [since] = useState(() => new Date().toISOString());
  const [state, setState] = useState<{ arrived: { at: string; from: string; text: string } | null; problem: string | null }>({ arrived: null, problem: null });
  const [left, setLeft] = useState(180);
  useEffect(() => {
    if (state.arrived || left <= 0) return;
    const t = setTimeout(() => {
      setLeft((x) => x - 3);
      whatsappApi.received(since).then((r) => setState(r.data)).catch(() => undefined);
    }, 3000);
    return () => clearTimeout(t);
  }, [left, state.arrived, since]);
  const waiting = !state.arrived && left > 0;
  return (
    <AccessibleModal isOpen onClose={onClose} title="Test receiving" subtitle="Check that customers' answers reach the CRM." icon={<Inbox size={18} />} maxWidth="max-w-lg">
      <div className="space-y-4 p-4 text-sm sm:p-5">
        <p className="text-slate-700 dark:text-slate-300">From your own phone, send <b>hi</b> on WhatsApp to <b>{phone || 'your company number'}</b>. This window waits up to 3 minutes.</p>
        {state.arrived ? (
          <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 font-semibold text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">It arrived: “{state.arrived.text}” from {state.arrived.from}. Answers reach the CRM.</p>
        ) : waiting ? (
          <p role="status" className="flex items-center gap-2 text-slate-600 dark:text-slate-400"><RefreshCw size={14} className="animate-spin" aria-hidden="true" /> Waiting for your message ({left} s)</p>
        ) : (
          <div role="alert" className="space-y-1 rounded-xl bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <p className="font-semibold">Nothing arrived in 3 minutes. Check:</p>
            <ol className="list-decimal space-y-0.5 pl-5">
              <li>In Meta, WhatsApp, Configuration: the link and verify token from Change are saved, and messages is turned on.</li>
              <li>The app secret in Change is the one of the same Meta app.</li>
              <li>You wrote to the right number, from another phone.</li>
            </ol>
          </div>
        )}
        {state.problem && !state.arrived && <ErrorNote>{state.problem}</ErrorNote>}
        <div className="flex justify-end"><button type="button" onClick={onClose} className={plainBtn}>Close</button></div>
      </div>
    </AccessibleModal>
  );
}
