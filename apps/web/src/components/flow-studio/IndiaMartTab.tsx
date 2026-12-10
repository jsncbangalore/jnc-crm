import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy, Check, ExternalLink, RefreshCw, Zap, Clock, Eye, EyeOff, AlertCircle, Info, KeyRound,
} from 'lucide-react';
import { getPublicWebhookBaseUrl, webhooksApi } from '../../services/api';

interface Stats {
  indiamartCount: number;
  lastLeadAt: string | null;
  lastLeadSource: string | null;
}

/** Old builds kept these in the browser; they were never used by the server. */
const OLD_BROWSER_KEYS = ['crm_im_api_key', 'crm_im_mobile', 'crm_im_interval'];

function showTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * IndiaMART setup: everything shown here comes from the server.
 * IndiaMART pushes each new enquiry to this company's own link; the lead then appears in Leads.
 */
export default function IndiaMartTab() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [webhookKey, setWebhookKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [token, setToken] = useState('');
  const [stats, setStats] = useState<Stats>({ indiamartCount: 0, lastLeadAt: null, lastLeadSource: null });
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmNewToken, setConfirmNewToken] = useState(false);
  const [makingToken, setMakingToken] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, tok] = await Promise.all([webhooksApi.getConfig(), webhooksApi.getIndiaMartToken()]);
      const data: any = cfg.data || {};
      setWebhookKey(data.webhookKey || '');
      setBaseUrl(data.publicBaseUrl || getPublicWebhookBaseUrl() || window.location.origin);
      setStats({
        indiamartCount: data.stats?.indiamartCount || 0,
        lastLeadAt: data.stats?.lastIndiamartAt || null,
        lastLeadSource: data.stats?.lastLeadSource || null,
      });
      setToken((tok.data as any)?.token || '');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not load the IndiaMART settings. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    try { OLD_BROWSER_KEYS.forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
    load();
  }, [load]);

  const pushUrl = webhookKey && token ? `${baseUrl}/api/v1/webhooks/indiamart/${webhookKey}?token=${token}` : '';
  const shownUrl = pushUrl && !showToken ? pushUrl.replace(token, '•'.repeat(12)) : pushUrl;

  const copy = (text: string, id: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(id);
      setTimeout(() => setCopied(null), 2500);
    });
  };

  const makeNewToken = async () => {
    setMakingToken(true);
    try {
      const res = await webhooksApi.regenerateIndiaMartToken();
      setToken((res.data as any)?.token || '');
      setConfirmNewToken(false);
      setShowToken(true);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not make a new token. Try again.');
    } finally {
      setMakingToken(false);
    }
  };

  const card = 'bg-white dark:bg-[#121622] border border-slate-200/80 dark:border-[#22293A] rounded-2xl shadow-xs';
  const btn = 'flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#2A3042] bg-white dark:bg-[#171D2B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#202738] transition-all cursor-pointer shrink-0';

  const receiving = stats.indiamartCount > 0;
  const statusText = loading ? 'Checking…' : error ? 'Could not check' : receiving ? 'Connected – receiving leads' : 'Waiting for the first lead';
  const statusTone = loading || error
    ? 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20'
    : receiving
      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25';
  const dotTone = loading || error ? 'bg-slate-400' : receiving ? 'bg-emerald-500' : 'bg-amber-500';

  const stepNum = (n: number, done = false) => (
    <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-black shrink-0 ${done ? 'bg-emerald-500 text-white' : 'bg-orange-500/10 text-orange-600 dark:text-orange-300 border border-orange-500/25'}`}>
      {done ? <Check size={16} /> : n}
    </span>
  );

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 antialiased" data-testid="indiamart-tab">
      {/* ── Header ── */}
      <div className={`${card} p-5 sm:p-6`}>
        <div className="flex flex-col md:flex-row md:items-center gap-4 md:justify-between">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Zap size={22} />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">IndiaMART leads</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Every new IndiaMART enquiry is added to your Leads automatically. Set it up once by pasting your link into IndiaMART.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap md:flex-nowrap md:shrink-0">
            <span className={`inline-flex items-center gap-2 text-xs font-bold px-3 py-2 rounded-full border ${statusTone}`} data-testid="im-status">
              <span className={`w-2 h-2 rounded-full ${dotTone} ${receiving && !loading ? 'animate-pulse' : ''}`} />
              {statusText}
            </span>
            <button type="button" onClick={load} disabled={loading} className={btn} title="Check again">
              <RefreshCw size={13} className={loading ? 'animate-spin text-crm-blue' : 'text-slate-400'} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Numbers */}
        <div className="grid grid-cols-2 gap-3 mt-5 pt-5 border-t border-slate-100 dark:border-[#1E2536]">
          <div className="rounded-xl bg-slate-50 dark:bg-[#0B0D13] border border-slate-100 dark:border-[#1E2536] px-4 py-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Leads received</p>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">{loading ? '…' : stats.indiamartCount}</p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-[#0B0D13] border border-slate-100 dark:border-[#1E2536] px-4 py-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Last enquiry</p>
            <p className="text-base sm:text-lg font-black text-slate-900 dark:text-white mt-1">{loading ? '…' : stats.lastLeadAt ? showTime(stats.lastLeadAt) : 'None yet'}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-sm text-red-800 dark:text-red-200" role="alert">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* ── Steps ── */}
        <div className={`${card} p-5 sm:p-6 lg:col-span-2`}>
          <h2 className="text-base font-black text-slate-900 dark:text-white">Connect in 3 steps</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Takes about 2 minutes. You only do this once.</p>

          <ol className="mt-6 space-y-7">
            {/* Step 1 */}
            <li className="flex gap-4">
              {stepNum(1)}
              <div className="min-w-0 flex-1 pt-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Copy your IndiaMART link</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">This link is only for your company. Keep it private.</p>

                <div className="mt-3 rounded-xl border border-slate-200 dark:border-[#22293A] bg-slate-50 dark:bg-[#0B0D13] p-3">
                  <label htmlFor="im-push-url" className="sr-only">Your IndiaMART push link</label>
                  <input
                    id="im-push-url"
                    type="text"
                    readOnly
                    value={loading ? 'Loading…' : shownUrl || 'Not available'}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full text-xs sm:text-[13px] font-mono bg-transparent text-crm-blue dark:text-crm-teal outline-none truncate"
                  />
                  <div className="flex items-center justify-between gap-2 mt-3 flex-wrap">
                    {token ? (
                      <button type="button" onClick={() => setShowToken(!showToken)} className="text-xs text-slate-500 dark:text-slate-400 hover:text-crm-blue font-semibold flex items-center gap-1.5 cursor-pointer">
                        {showToken ? <EyeOff size={13} /> : <Eye size={13} />}
                        <span>{showToken ? 'Hide secret part' : 'Show full link'}</span>
                      </button>
                    ) : <span />}
                    <button
                      type="button"
                      onClick={() => pushUrl && copy(pushUrl, 'url')}
                      disabled={!pushUrl}
                      className="flex items-center gap-2 text-sm font-bold px-4 py-2.5 rounded-xl bg-crm-blue hover:bg-crm-blue-hover text-white shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {copied === 'url' ? <Check size={15} /> : <Copy size={15} />}
                      <span>{copied === 'url' ? 'Link copied' : 'Copy link'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </li>

            {/* Step 2 */}
            <li className="flex gap-4">
              {stepNum(2)}
              <div className="min-w-0 flex-1 pt-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Paste it into IndiaMART</h3>
                <ul className="text-sm text-slate-600 dark:text-slate-300 mt-2 space-y-1.5 list-disc pl-5 marker:text-slate-400">
                  <li>Sign in to the IndiaMART seller portal.</li>
                  <li>Open <strong>Lead Manager → Settings → CRM integration (Push API)</strong>.</li>
                  <li>Paste the link into the <strong>Push URL</strong> box, turn it on and save.</li>
                </ul>
                <a href="https://seller.indiamart.com" target="_blank" rel="noopener noreferrer" className={`${btn} inline-flex mt-3`}>
                  <span>Open IndiaMART seller portal</span>
                  <ExternalLink size={13} />
                </a>
              </div>
            </li>

            {/* Step 3 */}
            <li className="flex gap-4">
              {stepNum(3, receiving)}
              <div className="min-w-0 flex-1 pt-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Check it works</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  {receiving
                    ? 'Done. Enquiries are arriving – you can see them in Leads with the source "IndiaMART".'
                    : 'When the next enquiry arrives (or you send a test one from IndiaMART), it shows up in Leads within a minute. Then press Refresh above.'}
                </p>
              </div>
            </li>
          </ol>
        </div>

        {/* ── Side column ── */}
        <div className="space-y-6">
          <div className={`${card} p-5`}>
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-slate-500/10 text-slate-600 dark:text-slate-300"><KeyRound size={16} /></div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">Link shared by mistake?</h2>
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-3 leading-relaxed">
              Make a new link. The old one stops working straight away, so paste the new link into IndiaMART again.
            </p>
            {!confirmNewToken ? (
              <button type="button" onClick={() => setConfirmNewToken(true)} className={`${btn} mt-4 w-full justify-center`} disabled={loading || !token}>
                <RefreshCw size={13} /> <span>Make a new link</span>
              </button>
            ) : (
              <div className="mt-4 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">Sure? The current link will stop working.</p>
                <div className="flex gap-2 mt-3">
                  <button type="button" onClick={() => setConfirmNewToken(false)} className={`${btn} flex-1 justify-center`}>Cancel</button>
                  <button type="button" onClick={makeNewToken} disabled={makingToken} className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white cursor-pointer">
                    {makingToken ? 'Making…' : 'Yes, make new'}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className={`${card} p-5`}>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="p-2 rounded-lg bg-slate-500/10 text-slate-500"><Clock size={16} /></div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">Auto-fetch missed leads</h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-500/10 text-slate-600 dark:text-slate-300 border border-slate-500/20">Coming later</span>
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-3 leading-relaxed">
              Checking IndiaMART on a timer with your CRM key is planned. Until then, the link above brings in every new enquiry.
            </p>
          </div>

          <div className="flex items-start gap-2.5 px-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            <Info size={14} className="shrink-0 mt-0.5" />
            <span>Already connected with the older shared link? It still works. Switch to the new link when convenient.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
