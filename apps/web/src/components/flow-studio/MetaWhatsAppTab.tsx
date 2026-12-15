import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Globe, History } from 'lucide-react';
import api, { getPublicWebhookBaseUrl, webhooksApi, whatsappApi } from '../../services/api';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, Loading, control, countOf, mainBtn, plainBtn, serverMessage, timeOf } from '../inventory/inventoryUi';
import { CopyField, GoodNote, HowStep, StatusBar, card } from '../settings/DetailParts';

/** Old builds kept these in the browser; the server never used them. */
const OLD_BROWSER_KEYS = ['crm_meta_token', 'crm_tenant_webhook_key', 'crm_meta_phone_id', 'crm_meta_waba_id'];
const GOOD = ['SUCCESS', 'HANDSHAKE', 'DUPLICATE'];
const META_SOURCES = ['meta', 'facebook_lead_ads', 'instagram_lead_ads'];

interface Delivery {
  id: string;
  status: string;
  timestamp: string;
  error?: string | null;
  summary?: string | null;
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
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState<'key' | 'test' | 'token' | 'secret' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<'how' | 'history' | null>(null);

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
  const count: number = data?.stats?.facebookCount || 0;
  const lastLead = META_SOURCES.includes(data?.stats?.lastLeadSource) ? data.stats.lastLeadName : null;
  const deliveries: Delivery[] = data?.deliveries || [];
  const connected = count > 0 || Boolean(pageName);

  const makeNew = () =>
    run('key', async () => {
      setFresh((await webhooksApi.newVerifyToken()).data.code);
      return 'The token is ready. Copy it now.';
    }, 'The token could not be made. Try again.');
  const saveSecret = () =>
    run('secret', async () => {
      await whatsappApi.saveAppSecret(secret);
      setSecret('');
      return 'The app secret is saved.';
    }, 'The app secret could not be saved.');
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

  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading..." />;
  const notes = <><ErrorNote>{error}</ErrorNote><GoodNote>{notice}</GoodNote></>;
  const show = (what: typeof open) => { setError(null); setNotice(null); setOpen(what); };
  return (
    <div className="space-y-4">
      {!open && notes}
      <section className={`${card} space-y-5 p-4 sm:p-5`}>
        <StatusBar
          good={connected} title={connected ? 'Facebook and Instagram are connected' : 'Facebook and Instagram are not connected yet'}
          text={connected ? [pageName, countOf(count, 'lead'), lastLead && `last one ${lastLead}`].filter(Boolean).join(' · ') : 'No lead has arrived.'}
        >
          <button type="button" onClick={() => show('history')} className={plainBtn}><History size={14} aria-hidden="true" /> History</button>
          <button type="button" onClick={() => void test()} disabled={!url || busy !== null} className={plainBtn}>{busy === 'test' ? 'Testing' : 'Test'}</button>
          <button type="button" onClick={() => show('how')} className={connected ? plainBtn : mainBtn}>How to connect</button>
        </StatusBar>
        <CopyField label="Your private link" value={url} onError={setError} />
      </section>

      <AccessibleModal isOpen={open === 'how'} onClose={() => setOpen(null)} title="Connect Facebook and Instagram lead forms" icon={<Globe size={18} />} maxWidth="max-w-xl">
        <div className="space-y-5 p-4 sm:p-5">
          {notes}
          <ol className="space-y-5">
            <HowStep n={1} title="Copy the link and the token">
              <CopyField label="Link (Callback URL)" value={url} onError={setError} />
              {fresh ? (
                <>
                  <CopyField label="Token (Verify token)" value={fresh} onError={setError} />
                  <p className="font-semibold text-amber-800 dark:text-amber-300">Copy it now. It is shown only once.</p>
                </>
              ) : (
                <button type="button" onClick={() => void makeNew()} disabled={busy !== null} className={plainBtn}>Make the verify token</button>
              )}
            </HowStep>
            <HowStep n={2} title="Paste them into Meta">
              <p>In your app open <b>Webhooks, Page</b>, paste both, then <b>Verify and save</b>. Turn on <b>leadgen</b>. Your app must be <b>Live</b>.</p>
              <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer" className={plainBtn}>Open Meta <ExternalLink size={14} aria-hidden="true" /></a>
            </HowStep>
            <HowStep n={3} title="Save your app secret">
              <p>App settings, Basic. With it the CRM knows that a lead really comes from Meta. The same one works for WhatsApp.</p>
              <div className="flex flex-wrap gap-2">
                <input type="password" autoComplete="off" aria-label="App secret" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="App secret" className={`${control} min-w-0 flex-1 basis-52`} />
                <button type="button" onClick={() => void saveSecret()} disabled={!secret.trim() || busy !== null} className={mainBtn}>{busy === 'secret' ? 'Saving' : 'Save'}</button>
              </div>
            </HowStep>
            <HowStep n={4} title="Save your page token">
              <div className="flex flex-wrap gap-2">
                <input
                  type="password" autoComplete="off" aria-label="Page access token" value={token} onChange={(e) => setToken(e.target.value)}
                  placeholder={data.hasMetaToken ? 'Saved. Paste a new one to replace it.' : 'Page access token'} className={`${control} min-w-0 flex-1 basis-52`}
                />
                <button type="button" onClick={() => void saveToken()} disabled={!token.trim() || busy !== null} className={mainBtn}>{busy === 'token' ? 'Saving' : 'Save'}</button>
              </div>
              <a href="https://developers.facebook.com/tools/lead-ads-testing" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-crm-blue hover:underline">Send a test lead from Meta <ExternalLink size={13} aria-hidden="true" /></a>
            </HowStep>
          </ol>
        </div>
      </AccessibleModal>

      <AccessibleModal isOpen={open === 'history'} onClose={() => setOpen(null)} title="What arrived lately" icon={<History size={18} />} maxWidth="max-w-xl">
        {deliveries.length ? (
          <ul className="divide-y divide-slate-100 px-4 text-sm dark:divide-[#2A3042] sm:px-5">
            {deliveries.slice(0, 20).map((d) => (
              <li key={d.id} className="py-3 text-slate-800 dark:text-slate-200">
                <span className="block text-xs text-slate-600 dark:text-slate-400"><b className={GOOD.includes(d.status) ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}>{d.status === 'HANDSHAKE' ? 'Link checked' : d.status === 'DUPLICATE' ? 'Already here' : GOOD.includes(d.status) ? 'Received' : 'Problem'}</b> · {timeOf(d.timestamp)}</span>
                <span className="break-words">{d.error || d.summary}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-8 text-center text-sm text-slate-600 dark:text-slate-400">Nothing yet.</p>
        )}
      </AccessibleModal>
    </div>
  );
}
