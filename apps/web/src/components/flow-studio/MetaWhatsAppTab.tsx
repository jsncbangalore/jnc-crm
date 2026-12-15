import React, { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, Clock, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import api, { getPublicWebhookBaseUrl, webhooksApi } from '../../services/api';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, control, mainBtn, plainBtn, serverMessage, timeOf } from '../inventory/inventoryUi';

/** Old builds kept these in the browser; the server never used them. */
const OLD_BROWSER_KEYS = ['crm_meta_token', 'crm_tenant_webhook_key', 'crm_meta_phone_id', 'crm_meta_waba_id'];
const card = 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26] sm:p-6';
const GOOD = ['SUCCESS', 'HANDSHAKE', 'DUPLICATE'];
const META_SOURCES = ['whatsapp', 'meta', 'facebook_lead_ads', 'instagram_lead_ads'];

interface Delivery {
  id: string;
  status: string;
  timestamp: string;
  error?: string | null;
  summary?: string | null;
}

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-crm-blue text-sm font-bold text-white">{n}</span>
    <div className="min-w-0 flex-1 space-y-3 pt-0.5 text-sm text-slate-700 dark:text-slate-300">
      <p className="font-bold text-slate-900 dark:text-white">{title}</p>
      {children}
    </div>
  </li>
);

function CopyLine({ label, value, onError }: { label: string; value: string; onError: (m: string) => void }) {
  const [done, setDone] = useState(false);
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
      <p className="mb-1 font-semibold text-slate-800 dark:text-slate-200">{label}</p>
      <div className="flex gap-2">
        <input type="text" readOnly aria-label={label} value={value} onFocus={(e) => e.currentTarget.select()} className={`${control} min-w-0 flex-1 truncate font-mono text-xs`} />
        <button type="button" onClick={copy} disabled={!value} className={plainBtn}>{done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} {done ? 'Copied' : 'Copy'}</button>
      </div>
    </div>
  );
}

/**
 * Facebook, Instagram and WhatsApp: Meta sends each message and lead form to this company's own link.
 * The verify token is shown only right after it is made; the server never shows it again.
 */
export default function MetaWhatsAppTab() {
  const [data, setData] = useState<any>(null);
  const [pageName, setPageName] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null); // a verify token made just now
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'key' | 'test' | 'token' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cfg, page] = await Promise.all([webhooksApi.getConfig(), api.get('/webhooks/facebook/status').catch(() => null)]);
      setData(cfg.data || {});
      setPageName(page?.data?.isConnected ? page.data.pageName || 'Facebook page' : null);
    } catch (err) {
      setError(serverMessage(err, 'The settings could not be loaded. Check your connection and try again.'));
    }
  }, []);

  useEffect(() => {
    try { OLD_BROWSER_KEYS.forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (what: typeof busy, action: () => Promise<string | null>, problem: string) => {
    setBusy(what);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (err) {
      setError(serverMessage(err, problem));
    } finally {
      setBusy(null);
    }
  };

  const key: string = data?.webhookKey || '';
  const base = data?.publicBaseUrl || getPublicWebhookBaseUrl() || window.location.origin;
  const url = key.startsWith('whk_') ? `${base}/api/v1/webhooks/whatsapp/${key}` : '';
  const count: number = data?.stats?.whatsappCount || 0;
  const lastLead = META_SOURCES.includes(data?.stats?.lastLeadSource) ? data.stats.lastLeadName : null;
  const deliveries: Delivery[] = data?.deliveries || [];
  const connected = count > 0 || Boolean(pageName);

  const makeNew = async () => {
    const yes = await askConfirm({
      title: 'Make a new link and token?', text: 'The link you use now stops working at once. Messages and leads arrive again only after you paste the new link and token into Meta.', yes: 'Make new', danger: true,
    });
    if (!yes) return;
    await run('key', async () => {
      const { data: made } = await webhooksApi.regenerateKey();
      setFresh(made.verifyToken || null);
      setData((d: any) => ({ ...d, webhookKey: made.webhookKey }));
      return 'A new link and token are ready. Copy both now.';
    }, 'A new link could not be made. Try again.');
  };
  const test = () =>
    run('test', async () => {
      const { data: r } = await webhooksApi.testHandshake({ url, verifyToken: fresh || undefined });
      void load();
      if (!r.ok) throw new Error();
      return 'The link works. Meta can reach your CRM.';
    }, 'The link did not answer as it should. Try again in a minute.');
  const saveToken = () =>
    run('token', async () => {
      await webhooksApi.saveMetaCredentials({ pageAccessToken: token.trim() });
      setToken('');
      await load();
      return 'The token is saved.';
    }, 'The token could not be saved.');

  return (
    <div className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{notice}</p>}

      <section className={`${card} flex flex-wrap items-center gap-x-8 gap-y-4`}>
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-3">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${connected ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'}`}>
            {connected ? <CheckCircle2 size={22} aria-hidden="true" /> : <Clock size={22} aria-hidden="true" />}
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{!data ? 'Checking' : connected ? 'Connected' : 'Not connected yet'}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{pageName || (connected ? 'Leads are arriving.' : 'Follow the 4 steps below.')}</p>
          </div>
        </div>
        <dl className="flex gap-8 text-sm text-slate-900 dark:text-slate-100">
          <div><dt className="text-xs text-slate-600 dark:text-slate-400">Leads received</dt><dd className="text-lg font-black tabular-nums">{data ? count : '...'}</dd></div>
          <div><dt className="text-xs text-slate-600 dark:text-slate-400">Last lead</dt><dd className="text-lg font-black">{data ? lastLead || 'None yet' : '...'}</dd></div>
        </dl>
        <button type="button" onClick={() => void test()} disabled={!url || busy !== null} className={plainBtn}><RefreshCw size={14} className={busy === 'test' ? 'animate-spin' : ''} aria-hidden="true" /> Test the link</button>
      </section>

      <section className={card}>
        <h3 className="text-base font-bold text-slate-900 dark:text-white">Connect in 4 steps</h3>
        <p className="mb-5 mt-1 text-sm text-slate-600 dark:text-slate-400">You need an app on the Meta website for developers. The person who manages your Facebook page can do this.</p>
        <ol className="space-y-6">
          <Step n={1} title="Copy your link and token">
            <CopyLine label="Link (Callback URL)" value={url} onError={setError} />
            {fresh ? (
              <>
                <CopyLine label="Token (Verify token)" value={fresh} onError={setError} />
                <p className="font-semibold text-amber-800 dark:text-amber-300">Copy the token now. It is not shown again after you leave this page.</p>
              </>
            ) : (
              <p>
                For safety the token is shown only once, when it is made. If you do not have it: {' '}
                <button type="button" onClick={() => void makeNew()} disabled={busy !== null || !data} className="font-bold text-crm-blue hover:underline">Make a new link and token</button>
              </p>
            )}
          </Step>
          <Step n={2} title="Paste them into Meta">
            <p>Open your app, then <b>WhatsApp, Configuration</b> (for lead forms: <b>Webhooks, Page</b>). Paste the link and the token, and press <b>Verify and save</b>.</p>
            <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer" className={plainBtn}>Open Meta <ExternalLink size={14} aria-hidden="true" /></a>
          </Step>
          <Step n={3} title="Choose what Meta sends">
            <p>In the same place press <b>Manage</b> and turn on <b>messages</b> for WhatsApp, and <b>leadgen</b> for Facebook and Instagram lead forms. Your app must be <b>Live</b>.</p>
          </Step>
          <Step n={4} title="For lead forms: save your page token">
            <p>With it the CRM can read what the customer wrote in the form. You do not need it for WhatsApp messages.</p>
            <div className="flex flex-wrap gap-2">
              <input
                type="password" autoComplete="off" aria-label="Page access token" value={token} onChange={(e) => setToken(e.target.value)}
                placeholder={data?.hasMetaToken ? 'Saved. Paste a new one only to replace it.' : 'Paste the page access token'} className={`${control} min-w-0 flex-1 basis-64`}
              />
              <button type="button" onClick={() => void saveToken()} disabled={!token.trim() || busy !== null} className={mainBtn}>{busy === 'token' ? 'Saving' : 'Save token'}</button>
            </div>
            <a href="https://developers.facebook.com/tools/lead-ads-testing" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-crm-blue hover:underline">Send a test lead from Meta <ExternalLink size={13} aria-hidden="true" /></a>
          </Step>
        </ol>
      </section>

      <details className={card}>
        <summary className="cursor-pointer text-base font-bold text-slate-900 dark:text-white">What arrived lately ({deliveries.length})</summary>
        {deliveries.length ? (
          <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-[#2A3042]">
            {deliveries.slice(0, 20).map((d) => (
              <li key={d.id} className="flex flex-wrap gap-x-4 gap-y-1 py-2 text-slate-900 dark:text-slate-100">
                <span className="text-slate-600 dark:text-slate-400">{timeOf(d.timestamp)}</span>
                <b className={GOOD.includes(d.status) ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}>{d.status === 'HANDSHAKE' ? 'Link checked' : d.status === 'DUPLICATE' ? 'Already here' : GOOD.includes(d.status) ? 'Received' : 'Problem'}</b>
                <span className="min-w-0 break-words text-slate-700 dark:text-slate-300">{d.error || d.summary}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Nothing yet. Press "Test the link" to check that it works.</p>
        )}
      </details>
    </div>
  );
}
