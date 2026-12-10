import React, { useState } from 'react';
import {
  Globe, Copy, Check, RefreshCw, Trash2, Plus, Code2, Webhook, ChevronDown, Info, AlertCircle,
} from 'lucide-react';

/** Turns what the user typed into an exact website origin, e.g. "example.com" → "https://example.com". */
export function normalizeWebsiteOrigin(raw: string): { origin?: string; error?: string } {
  let text = raw.trim();
  if (!text) return { error: 'Type your website address.' };
  if (text.includes('*')) return { error: 'Type the exact address, without *.' };
  if (!/^https?:\/\//i.test(text)) text = 'https://' + text;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { error: 'That doesn\'t look like a website address. Example: https://www.yourcompany.com' };
  }
  const local = u.hostname === 'localhost' || u.hostname.startsWith('127.') || u.hostname.endsWith('.local') || u.hostname.endsWith('.test');
  if (u.protocol !== 'https:' && !local) return { error: 'The website must use https://' };
  if (!u.hostname.includes('.') && !local) return { error: 'Type the full address, for example https://www.yourcompany.com' };
  return { origin: `${u.protocol}//${u.host}`.toLowerCase() };
}

/** Both "example.com" and "www.example.com" are usually the same site; suggest the other one too. */
function twinOrigin(origin: string): string | null {
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return null;
    const host = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
    if (host.split('.').length < 2) return null;
    return `${u.protocol}//${host}${u.port ? ':' + u.port : ''}`;
  } catch {
    return null;
  }
}

interface Props {
  tenantKey: string;
  baseUrl: string;
  isEnabled: boolean;
  allowedOrigins: string[];
  stats: { count: number; lastAt: string | null; lastName: string | null };
  statsLoading: boolean;
  onRefresh: () => void;
  /** Saves the new list (and turns website leads on); returns an error message or null. */
  onSaveOrigins: (origins: string[]) => Promise<string | null>;
}

const card = 'bg-white dark:bg-[#121622] border border-slate-200/80 dark:border-[#22293A] rounded-2xl shadow-xs';
const btn = 'inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#2A3042] bg-white dark:bg-[#171D2B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#202738] transition-all cursor-pointer shrink-0 disabled:opacity-50';

function showTime(iso: string | null) {
  if (!iso) return 'None yet';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function WebsiteConnectPanel({
  tenantKey, baseUrl, isEnabled, allowedOrigins, stats, statsLoading, onRefresh, onSaveOrigins,
}: Props) {
  const [site, setSite] = useState('');
  const [siteError, setSiteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [showOther, setShowOther] = useState(false);

  const scriptTag = tenantKey
    ? `<script src="${baseUrl}/lead-capture.js" data-key="${tenantKey}" async></script>`
    : '';
  const webhookUrl = tenantKey ? `${baseUrl}/api/v1/webhooks/website/${tenantKey}` : '';
  const hasSite = allowedOrigins.length > 0;
  const receiving = stats.count > 0;

  const copy = (text: string, id: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(id);
      setTimeout(() => setCopied(null), 2500);
    });
  };

  const addSite = async () => {
    setSiteError(null);
    const res = normalizeWebsiteOrigin(site);
    if (!res.origin) { setSiteError(res.error || 'Check the address.'); return; }
    const next = [...allowedOrigins];
    if (!next.includes(res.origin)) next.push(res.origin);
    const twin = twinOrigin(res.origin);
    if (twin && !next.includes(twin)) next.push(twin);
    if (next.length === allowedOrigins.length) { setSite(''); return; }
    setSaving(true);
    const err = await onSaveOrigins(next);
    setSaving(false);
    if (err) setSiteError(err);
    else setSite('');
  };

  const removeSite = async (o: string) => {
    setSaving(true);
    const err = await onSaveOrigins(allowedOrigins.filter((x) => x !== o));
    setSaving(false);
    if (err) setSiteError(err);
  };

  const stepNum = (n: number, done: boolean) => (
    <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-black shrink-0 ${done ? 'bg-emerald-500 text-white' : 'bg-crm-blue/10 text-crm-blue border border-crm-blue/25'}`}>
      {done ? <Check size={16} /> : n}
    </span>
  );

  return (
    <div className="space-y-6" data-testid="website-connect">
      {/* Numbers */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={`${card} px-4 py-3`}>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Status</p>
          <p className={`text-sm font-black mt-1 ${!isEnabled ? 'text-slate-500' : receiving ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
            {!isEnabled ? 'Turned off' : receiving ? 'Receiving leads' : hasSite ? 'Waiting for the first lead' : 'Not connected yet'}
          </p>
        </div>
        <div className={`${card} px-4 py-3`}>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Website leads received</p>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">{statsLoading ? '…' : stats.count}</p>
        </div>
        <div className={`${card} px-4 py-3`}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Last website lead</p>
            <button type="button" onClick={onRefresh} className="text-slate-400 hover:text-crm-blue cursor-pointer" title="Check again" aria-label="Check again">
              <RefreshCw size={13} className={statsLoading ? 'animate-spin' : ''} />
            </button>
          </div>
          <p className="text-sm font-black text-slate-900 dark:text-white mt-1">{statsLoading ? '…' : showTime(stats.lastAt)}</p>
          {stats.lastName && !statsLoading && <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{stats.lastName}</p>}
        </div>
      </div>

      <div className={`${card} p-5 sm:p-6`}>
        <h2 className="text-base font-black text-slate-900 dark:text-white">Connect your website's enquiry form</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Keep your own website and form. When a visitor sends an enquiry, a copy comes straight into Leads.
        </p>

        <ol className="mt-6 space-y-8">
          {/* Step 1 – website address */}
          <li className="flex gap-4">
            {stepNum(1, hasSite)}
            <div className="min-w-0 flex-1 pt-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Add your website address</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Only enquiries from these websites are accepted, so nobody else can send fake leads.</p>

              <div className="mt-3 flex flex-col sm:flex-row gap-2">
                <label htmlFor="web-site-input" className="sr-only">Website address</label>
                <div className="relative flex-1 min-w-0">
                  <Globe size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="web-site-input"
                    type="text"
                    inputMode="url"
                    value={site}
                    onChange={(e) => { setSite(e.target.value); setSiteError(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSite(); } }}
                    placeholder="www.yourcompany.com"
                    className="w-full text-sm bg-slate-50 dark:bg-[#0B0D13] border border-slate-200 dark:border-[#22293A] rounded-xl pl-9 pr-3 py-2.5 text-slate-800 dark:text-slate-200 outline-none focus:border-crm-blue"
                  />
                </div>
                <button type="button" onClick={addSite} disabled={saving || !site.trim()} className="inline-flex items-center justify-center gap-1.5 text-sm font-bold px-4 py-2.5 rounded-xl bg-crm-blue hover:bg-crm-blue-hover text-white cursor-pointer disabled:opacity-50">
                  <Plus size={15} /> <span>{saving ? 'Saving…' : 'Add website'}</span>
                </button>
              </div>
              {siteError && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5" role="alert"><AlertCircle size={13} /> {siteError}</p>
              )}

              {hasSite && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {allowedOrigins.map((o) => (
                    <li key={o} className="inline-flex items-center gap-2 text-xs font-semibold pl-3 pr-1.5 py-1.5 rounded-full bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 border border-emerald-500/25">
                      <Check size={12} />
                      <span className="font-mono">{o.replace(/^https?:\/\//, '')}</span>
                      <button type="button" onClick={() => removeSite(o)} disabled={saving} className="p-1 rounded-full hover:bg-emerald-500/20 cursor-pointer" title={`Remove ${o}`} aria-label={`Remove ${o}`}>
                        <Trash2 size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>

          {/* Step 2 – script */}
          <li className="flex gap-4">
            {stepNum(2, receiving)}
            <div className="min-w-0 flex-1 pt-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Paste this one line on your website</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Put it just before <code className="text-xs px-1 py-0.5 rounded bg-slate-100 dark:bg-[#1E2536]">&lt;/body&gt;</code> on every page that has your enquiry form.
                Your form keeps working exactly as before.
              </p>
              <div className="mt-3 rounded-xl border border-slate-200 dark:border-[#22293A] bg-slate-900 p-3">
                <code className="block text-xs text-emerald-300 font-mono break-all leading-relaxed" data-testid="web-script-tag">{scriptTag || 'Loading…'}</code>
                <div className="flex justify-end mt-3">
                  <button type="button" onClick={() => scriptTag && copy(scriptTag, 'script')} disabled={!scriptTag} className="inline-flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-xl bg-crm-blue hover:bg-crm-blue-hover text-white cursor-pointer disabled:opacity-50">
                    {copied === 'script' ? <Check size={15} /> : <Copy size={15} />}
                    <span>{copied === 'script' ? 'Copied' : 'Copy code'}</span>
                  </button>
                </div>
              </div>
              <details className="mt-3 text-sm text-slate-600 dark:text-slate-300">
                <summary className="cursor-pointer font-semibold text-crm-blue">Where do I paste it?</summary>
                <ul className="mt-2 space-y-1.5 list-disc pl-5 marker:text-slate-400">
                  <li><strong>WordPress:</strong> a plugin like “WPCode – Insert Headers and Footers” → Footer → paste → Save.</li>
                  <li><strong>Wix:</strong> Settings → Custom code → Add code → Body – end → All pages.</li>
                  <li><strong>Shopify:</strong> Online Store → Themes → Edit code → theme.liquid → paste before &lt;/body&gt;.</li>
                  <li><strong>Hand-made website:</strong> add it before &lt;/body&gt; in the page's HTML (ask your web developer).</li>
                </ul>
              </details>
            </div>
          </li>

          {/* Step 3 – test */}
          <li className="flex gap-4">
            {stepNum(3, receiving)}
            <div className="min-w-0 flex-1 pt-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Send a test enquiry</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {receiving
                  ? 'Done – website enquiries are arriving in Leads with the source "Website".'
                  : 'Open your website, fill in your enquiry form with a phone number or email, and send it. Then press the refresh icon above – the lead appears here and in Leads.'}
              </p>
              {!receiving && (
                <button type="button" onClick={onRefresh} className={`${btn} mt-3`}>
                  <RefreshCw size={13} className={statsLoading ? 'animate-spin' : ''} /> <span>Check for new leads</span>
                </button>
              )}
            </div>
          </li>
        </ol>
      </div>

      {/* Other ways */}
      <div className={card}>
        <button type="button" onClick={() => setShowOther(!showOther)} className="w-full flex items-center justify-between gap-3 p-5 text-left cursor-pointer" aria-expanded={showOther}>
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-slate-500/10 text-slate-600 dark:text-slate-300"><Webhook size={16} /></div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">Other ways to connect</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">For form tools with a “webhook” option, or your web developer.</p>
            </div>
          </div>
          <ChevronDown size={16} className={`text-slate-400 transition-transform ${showOther ? 'rotate-180' : ''}`} />
        </button>
        {showOther && (
          <div className="px-5 pb-5 space-y-4 border-t border-slate-100 dark:border-[#1E2536] pt-4">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Webhook link</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Many form tools (Elementor Pro, WPForms, Zapier, Make) can send each submission to a link. Use this one, method POST.
              </p>
              <div className="mt-2 flex flex-col sm:flex-row gap-2">
                <input readOnly value={webhookUrl || 'Loading…'} onFocus={(e) => e.currentTarget.select()} aria-label="Webhook link" className="flex-1 min-w-0 text-xs font-mono bg-slate-50 dark:bg-[#0B0D13] border border-slate-200 dark:border-[#22293A] rounded-xl px-3 py-2.5 text-crm-blue dark:text-crm-teal outline-none" />
                <button type="button" onClick={() => webhookUrl && copy(webhookUrl, 'hook')} disabled={!webhookUrl} className={btn}>
                  {copied === 'hook' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                  <span>{copied === 'hook' ? 'Copied' : 'Copy link'}</span>
                </button>
              </div>
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2"><Code2 size={14} /> Field names the CRM understands</p>
              <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {[['name', 'Name'], ['phone', 'Phone'], ['email', 'Email'], ['company', 'Company'], ['city', 'City'], ['product', 'Product'], ['quantity', 'Quantity'], ['message', 'Message']].map(([k, l]) => (
                  <div key={k} className="rounded-lg border border-slate-200 dark:border-[#22293A] px-2.5 py-1.5">
                    <code className="font-mono font-bold text-slate-800 dark:text-slate-100">{k}</code>
                    <span className="text-slate-500 dark:text-slate-400"> – {l}</span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">A phone number or email is needed for each lead.</p>
            </div>
          </div>
        )}
      </div>

      <p className="flex items-start gap-2 px-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
        <Info size={14} className="shrink-0 mt-0.5" />
        <span>Don't have a form on your website? Use the <strong>Ready-made form</strong> tab to get a form you can add to any page.</span>
      </p>
    </div>
  );
}
