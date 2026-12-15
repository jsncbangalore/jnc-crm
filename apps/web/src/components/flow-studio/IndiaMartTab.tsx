import React, { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, Clock, Copy, ExternalLink, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { getPublicWebhookBaseUrl, webhooksApi } from '../../services/api';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, control, mainBtn, plainBtn, serverMessage, timeOf } from '../inventory/inventoryUi';

/** Old builds kept these in the browser; they were never used by the server. */
const OLD_BROWSER_KEYS = ['crm_im_api_key', 'crm_im_mobile', 'crm_im_interval'];
const card = 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26] sm:p-6';

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-crm-blue text-sm font-bold text-white">{n}</span>
    <div className="min-w-0 pt-0.5 text-sm text-slate-700 dark:text-slate-300">
      <p className="font-bold text-slate-900 dark:text-white">{title}</p>
      {children}
    </div>
  </li>
);

/**
 * IndiaMART setup: everything shown here comes from the server.
 * IndiaMART pushes each new enquiry to this company's own link; the lead then appears in Leads.
 */
export default function IndiaMartTab() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState({ key: '', base: '', token: '' });
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, tok] = await Promise.all([webhooksApi.getConfig(), webhooksApi.getIndiaMartToken()]);
      const data: any = cfg.data || {};
      setLink({ key: data.webhookKey || '', base: data.publicBaseUrl || getPublicWebhookBaseUrl() || window.location.origin, token: (tok.data as any)?.token || '' });
      setCount(data.stats?.indiamartCount || 0);
      setLast(data.stats?.lastIndiamartAt || null);
    } catch (err) {
      setError(serverMessage(err, 'The IndiaMART settings could not be loaded. Check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    try { OLD_BROWSER_KEYS.forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
    void load();
  }, [load]);

  const url = link.key && link.token ? `${link.base}/api/v1/webhooks/indiamart/${link.key}?token=${link.token}` : '';
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      },
      () => setError('The link could not be copied. Show the full link and copy it by hand.'),
    );
  const makeNew = async () => {
    if (!(await askConfirm({ title: 'Make a new link?', text: 'The link you use now stops working at once. New enquiries arrive only after you paste the new link into IndiaMART.', yes: 'Make new link', danger: true }))) return;
    setError(null);
    try {
      const { data } = await webhooksApi.regenerateIndiaMartToken();
      setLink((l) => ({ ...l, token: (data as any)?.token || '' }));
    } catch (err) {
      setError(serverMessage(err, 'A new link could not be made. Try again.'));
    }
  };

  const receiving = count > 0;
  const how = (
    <ol className="space-y-5">
      <Step n={1} title="Copy your link">It is the link on this page. Keep it private.</Step>
      <Step n={2} title="Paste it into IndiaMART">
        <p className="mt-1">Sign in to the seller portal and open <b>Lead Manager, Settings, CRM integration (Push API)</b>. Paste the link into <b>Push URL</b>, turn it on and save.</p>
        <a href="https://seller.indiamart.com" target="_blank" rel="noopener noreferrer" className={`${plainBtn} mt-2`}>Open IndiaMART <ExternalLink size={14} aria-hidden="true" /></a>
      </Step>
      <Step n={3} title="Check it works">The next enquiry shows in Leads within a minute. Then press Refresh here.</Step>
    </ol>
  );

  return (
    <div className="space-y-4" data-testid="indiamart-tab">
      <ErrorNote>{error}</ErrorNote>
      <section className={`${card} flex flex-wrap items-center gap-x-8 gap-y-4`}>
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-3" data-testid="im-status">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${receiving ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'}`}>
            {receiving ? <CheckCircle2 size={22} aria-hidden="true" /> : <Clock size={22} aria-hidden="true" />}
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{loading ? 'Checking IndiaMART' : error ? 'IndiaMART' : receiving ? 'IndiaMART is connected' : 'Waiting for the first IndiaMART lead'}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{receiving ? 'Enquiries are arriving in Leads.' : 'Follow the 3 steps below.'}</p>
          </div>
        </div>
        <dl className="flex gap-8 text-sm text-slate-900 dark:text-slate-100">
          <div><dt className="text-xs text-slate-600 dark:text-slate-400">Leads received</dt><dd className="text-lg font-black tabular-nums">{loading ? '...' : count}</dd></div>
          <div><dt className="text-xs text-slate-600 dark:text-slate-400">Last enquiry</dt><dd className="text-lg font-black">{loading ? '...' : last ? timeOf(last) : 'None yet'}</dd></div>
        </dl>
        <button type="button" onClick={() => void load()} disabled={loading} className={plainBtn}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh</button>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <section className={card}>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Your IndiaMART link</h3>
          <p className="mb-3 mt-1 text-sm text-slate-600 dark:text-slate-400">Only for your company. Anyone who has it can add leads, so keep it private.</p>
          <input
            type="text" readOnly aria-label="Your IndiaMART link" onFocus={(e) => e.currentTarget.select()} className={`${control} w-full truncate font-mono text-xs`}
            value={loading ? 'Loading...' : url ? (showToken ? url : url.replace(link.token, '•'.repeat(12))) : 'Not available'}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={copy} disabled={!url} className={mainBtn}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />} {copied ? 'Copied' : 'Copy link'}</button>
            <button type="button" onClick={() => setShowToken(!showToken)} disabled={!url} className={plainBtn}>{showToken ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {showToken ? 'Hide' : 'Show full link'}</button>
          </div>
          <p className="mt-4 border-t border-slate-200 pt-3 text-sm text-slate-600 dark:border-[#2A3042] dark:text-slate-400">
            Shared it by mistake? <button type="button" onClick={() => void makeNew()} disabled={!url} className="font-bold text-crm-blue hover:underline">Make a new link</button>
          </p>
        </section>

        <section className={card}>
          {receiving ? (
            <details>
              <summary className="cursor-pointer text-base font-bold text-slate-900 dark:text-white">How to connect, if you need it again</summary>
              <div className="mt-4">{how}</div>
            </details>
          ) : (
            <>
              <h3 className="mb-4 text-base font-bold text-slate-900 dark:text-white">Connect in 3 steps, about 2 minutes</h3>
              {how}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
