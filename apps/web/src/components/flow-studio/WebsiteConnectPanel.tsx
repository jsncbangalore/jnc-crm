import React, { useState } from 'react';
import { Check, Globe, RefreshCw, X } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, control, mainBtn, plainBtn } from '../inventory/inventoryUi';
import { CopyField, HowStep, card } from '../settings/DetailParts';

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
  allowedOrigins: string[];
  receiving: boolean;
  checking: boolean;
  onRefresh: () => void;
  onNewKey: () => void;
  makingKey: boolean;
  /** Saves the new list (and turns website leads on); returns an error message or null. */
  onSaveOrigins: (origins: string[]) => Promise<string | null>;
}

const WHERE = [
  ['WordPress', 'plugin "WPCode", then Footer.'],
  ['Wix', 'Settings, Custom code, Body - end, All pages.'],
  ['Shopify', 'Themes, Edit code, theme.liquid, before </body>.'],
  ['Other', 'before </body> on each page with your form.'],
];

export default function WebsiteConnectPanel({
  tenantKey, baseUrl, allowedOrigins, receiving, checking, onRefresh, onNewKey, makingKey, onSaveOrigins,
}: Props) {
  const [site, setSite] = useState('');
  const [siteError, setSiteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [other, setOther] = useState(false);

  const scriptTag = tenantKey
    ? `<script src="${baseUrl}/lead-capture.js" data-key="${tenantKey}" async></script>`
    : '';
  const webhookUrl = tenantKey ? `${baseUrl}/api/v1/webhooks/website/${tenantKey}` : '';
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

  return (
    <section className={`${card} p-4 sm:p-5`} data-testid="website-connect">
      <ol className="space-y-6">
        <HowStep n={1} title="Your website address">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void addSite(); }}>
            <input id="web-site-input" type="text" inputMode="url" aria-label="Website address" value={site} onChange={(e) => { setSite(e.target.value); setSiteError(null); }} placeholder="www.yourcompany.com" className={`${control} min-w-0 max-w-md flex-1`} />
            <button type="submit" disabled={saving || !site.trim()} className={mainBtn}>{saving ? 'Saving' : 'Add'}</button>
          </form>
          <ErrorNote>{siteError}</ErrorNote>
          {allowedOrigins.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {allowedOrigins.map((o) => (
                <li key={o} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-sm text-slate-800 dark:bg-white/10 dark:text-slate-200">
                  <Check size={13} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> {o.replace(/^https?:\/\//, '')}
                  <button type="button" onClick={() => void removeSite(o)} disabled={saving} aria-label={`Remove ${o}`} title="Remove" className="rounded-full p-1.5 hover:bg-slate-200 dark:hover:bg-white/10"><X size={13} aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
        </HowStep>
        <HowStep n={2} title="Paste this code on your website">
          <CopyField label="Your own form stays as it is." value={scriptTag} onError={setSiteError} />
          <details>
            <summary className="cursor-pointer font-semibold text-crm-blue">Where do I paste it?</summary>
            <dl className="mt-2 space-y-1">{WHERE.map(([name, text]) => <div key={name} className="flex gap-3"><dt className="w-24 shrink-0 font-semibold text-slate-900 dark:text-white">{name}</dt><dd>{text}</dd></div>)}</dl>
          </details>
        </HowStep>
        {!receiving && (
          <HowStep n={3} title="Send a test from your website">
            <button type="button" onClick={onRefresh} disabled={checking} className={plainBtn}><RefreshCw size={14} className={checking ? 'animate-spin' : ''} aria-hidden="true" /> Did it arrive?</button>
          </HowStep>
        )}
      </ol>
      <p className="mt-5 border-t border-slate-200 pt-3 text-sm dark:border-[#2A3042]"><button type="button" onClick={() => setOther(true)} className="font-semibold text-crm-blue hover:underline">Other ways to connect</button></p>

      <AccessibleModal isOpen={other} onClose={() => setOther(false)} title="Other ways to connect" icon={<Globe size={18} />} maxWidth="max-w-lg">
        <div className="space-y-4 p-4 text-sm text-slate-700 dark:text-slate-300 sm:p-5">
          <CopyField label="Link for form tools (Elementor, WPForms, Zapier). Method: POST" value={webhookUrl} onError={setSiteError} />
          <p>Field names: <span className="font-mono text-xs">name, phone, email, company, city, product, quantity, message</span>. A phone number or an email is needed.</p>
          <p className="border-t border-slate-200 pt-3 dark:border-[#2A3042]">Key shared by mistake? <button type="button" onClick={onNewKey} disabled={makingKey} className="font-bold text-crm-blue hover:underline">{makingKey ? 'Making it' : 'Make a new key'}</button></p>
        </div>
      </AccessibleModal>
    </section>
  );
}
