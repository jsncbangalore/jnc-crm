/** Leads from the company's own website: connect a form that is there, or make one here and put it on the website. */
import React, { useEffect, useState } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { getPublicWebhookBaseUrl, webFormApi } from '../../services/api';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, Field, Loading, control, countOf, mainBtn, plainBtn, serverMessage, timeOf } from '../inventory/inventoryUi';
import { CopyField, GoodNote, Segments, StatusBar, Switch, card, iconBtn } from '../settings/DetailParts';
import WebsiteConnectPanel from './WebsiteConnectPanel';

interface ProductItem {
  name: string;
  category?: string;
}

interface FieldConfigItem {
  show: boolean;
  required: boolean;
}

interface WebFormSettingsState {
  isEnabled: boolean;
  brandColor: string;
  headline: string;
  description: string;
  submitButtonText: string;
  thankYouTitle: string;
  thankYouMessage: string;
  redirectUrl: string;
  products: ProductItem[];
  fields: Record<string, FieldConfigItem>;
  allowedOrigins: string[];
}

const DEFAULT_FIELDS: Record<string, FieldConfigItem> = {
  name: { show: true, required: true },
  phone: { show: true, required: true },
  email: { show: true, required: false },
  company: { show: true, required: false },
  city: { show: true, required: false },
  product: { show: true, required: false },
  quantity: { show: true, required: false },
  urgency: { show: true, required: false },
  message: { show: true, required: false },
};

const FIELD_LABELS: Record<string, string> = {
  name: 'Name', phone: 'Phone', email: 'Email', company: 'Company', city: 'City', product: 'Product', quantity: 'Quantity', urgency: 'How soon', message: 'Message',
};
const SHADOWS: Record<string, string> = { none: 'none', soft: '0 4px 15px rgba(0,0,0,0.04)', medium: '0 8px 30px rgba(0,0,0,0.06)', deep: '0 15px 40px rgba(0,0,0,0.12)' };
const BORDERS: Record<string, string> = { none: 'none', subtle: '1px solid #e2e8f0', dark: '1px solid #334155' };
const LOOK: [key: 'height' | 'width' | 'radius' | 'shadow' | 'border', label: string, options: [string, string][]][] = [
  ['height', 'Height', [['600px', 'Small'], ['700px', 'Normal'], ['800px', 'Tall'], ['900px', 'Taller'], ['1000px', 'Full']]],
  ['width', 'Width', [['100%', 'Full width'], ['800px', '800 px'], ['640px', '640 px'], ['500px', '500 px']]],
  ['radius', 'Corners', [['0px', 'Square'], ['8px', 'A little round'], ['16px', 'Round'], ['24px', 'Very round']]],
  ['shadow', 'Shadow', [['none', 'None'], ['soft', 'Soft'], ['medium', 'Medium'], ['deep', 'Deep']]],
  ['border', 'Border', [['none', 'None'], ['subtle', 'Light'], ['dark', 'Dark']]],
];

export default function WebsiteLeadsTab() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [tenantKey, setTenantKey] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'connect' | 'form' | 'share'>('connect');
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const [webStats, setWebStats] = useState<{ count: number; lastAt: string | null; lastName: string | null }>({ count: 0, lastAt: null, lastName: null });
  const [statsLoading, setStatsLoading] = useState(false);
  const [switchSaving, setSwitchSaving] = useState(false);

  const [settings, setSettings] = useState<WebFormSettingsState>({
    isEnabled: false,
    brandColor: '#2563EB',
    headline: 'Request a Quote',
    description: 'Please submit your inquiry below and our team will get in touch shortly.',
    submitButtonText: 'Submit Inquiry',
    thankYouTitle: 'Thank You!',
    thankYouMessage: 'Your inquiry has been received. Our team will contact you soon.',
    redirectUrl: '',
    products: [],
    fields: { ...DEFAULT_FIELDS },
    allowedOrigins: [],
  });

  const [regeneratingKey, setRegeneratingKey] = useState(false);
  const [look, setLook] = useState({ height: '700px', width: '100%', radius: '16px', shadow: 'medium', border: 'none', grow: false }); // how the form sits in their page

  const applyStats = (d: any) => {
    setPublicBaseUrl(d.publicBaseUrl || '');
    setWebStats({
      count: d.stats?.websiteCount || 0,
      lastAt: d.stats?.lastWebsiteAt || null,
      lastName: d.stats?.lastWebsiteName || null,
    });
  };

  const refreshStats = async () => {
    setStatsLoading(true);
    try {
      const res = await webFormApi.getWebhookConfig();
      if (res?.data) applyStats(res.data);
    } catch { /* keep the last numbers */ } finally {
      setStatsLoading(false);
    }
  };

  // Load tenant webhook key and web form settings
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const [configRes, settingsRes] = await Promise.all([
          webFormApi.getWebhookConfig().catch(() => null),
          webFormApi.getSettings().catch(() => null),
        ]);

        if (configRes?.data) applyStats(configRes.data);
        if (configRes?.data?.webhookKey) {
          setTenantKey(configRes.data.webhookKey);
          localStorage.setItem('crm_tenant_webhook_key', configRes.data.webhookKey);
        } else {
          const cached = localStorage.getItem('crm_tenant_webhook_key');
          if (cached) setTenantKey(cached);
        }

        if (settingsRes?.data) {
          const d = settingsRes.data;
          setSettings({
            isEnabled: Boolean(d.isEnabled),
            brandColor: d.brandColor || '#2563EB',
            headline: d.headline || 'Request a Quote',
            description: d.description || '',
            submitButtonText: d.submitButtonText || 'Submit Inquiry',
            thankYouTitle: d.thankYouTitle || 'Thank You!',
            thankYouMessage: d.thankYouMessage || 'Your inquiry has been received. Our team will contact you soon.',
            redirectUrl: d.redirectUrl || '',
            products: Array.isArray(d.products) ? d.products : [],
            fields: d.fields && typeof d.fields === 'object' ? { ...DEFAULT_FIELDS, ...d.fields } : { ...DEFAULT_FIELDS },
            allowedOrigins: Array.isArray(d.allowedOrigins) ? d.allowedOrigins : [],
          });
        }
      } catch (err: any) {
        console.error('Failed to load web form configuration:', err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  const publicBase = getPublicWebhookBaseUrl();
  const hostedFormUrl = `${window.location.origin}/inquiry?key=${tenantKey || ''}`;

  const embedCode = `<iframe
  id="crm-inquiry-iframe"
  src="${hostedFormUrl}"
  width="${look.width}"
  height="${look.height}"
  frameborder="0"
  style="border:${BORDERS[look.border]};border-radius:${look.radius};box-shadow:${SHADOWS[look.shadow]};max-width:100%;transition:height 0.25s ease;"
  title="Website Inquiry Form"
  loading="lazy"
></iframe>${look.grow ? `\n\n<script>
window.addEventListener('message', function(e) {
  if (e.data && e.data.type === 'CRM_FORM_RESIZE' && e.data.height) {
    var iframe = document.getElementById('crm-inquiry-iframe');
    if (iframe) iframe.style.height = (e.data.height + 20) + 'px';
  }
});
</script>` : ''}`;

  const buildPayload = (st: WebFormSettingsState) => ({
    isEnabled: st.isEnabled,
    brandColor: st.brandColor,
    headline: st.headline,
    description: st.description,
    submitButtonText: st.submitButtonText,
    thankYouTitle: st.thankYouTitle,
    thankYouMessage: st.thankYouMessage,
    redirectUrl: st.redirectUrl.trim() ? st.redirectUrl.trim() : null,
    products: st.products.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), category: p.category?.trim() || 'General' })),
    fields: st.fields,
    allowedOrigins: st.allowedOrigins,
  });

  /** Saves a change straight away (used by the on/off switch and the website list). */
  const persist = async (patch: Partial<WebFormSettingsState>): Promise<string | null> => {
    const next = { ...settings, ...patch };
    try {
      await webFormApi.updateSettings(buildPayload(next));
      setSettings(next);
      return null;
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      return Array.isArray(msg) ? msg.join(', ') : msg || 'Could not save. Try again.';
    }
  };

  const toggleEnabled = async () => {
    setSwitchSaving(true);
    setSaveError(null);
    const err = await persist({ isEnabled: !settings.isEnabled });
    if (err) setSaveError(err);
    setSwitchSaving(false);
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    setSaveSuccess(false);
    setSaveError(null);

    try {
      const payload = buildPayload(settings);

      const res = await webFormApi.updateSettings(payload);
      if (res.data) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3500);
      }
    } catch (err: any) {
      setSaveError(serverMessage(err, 'The form could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerateKey = async () => {
    if (!(await askConfirm({ title: 'Make a new key?', text: 'All links with the old key stop working at once: the website code and form, IndiaMART, and Facebook and WhatsApp. You must paste each of them again.', yes: 'Make new key', danger: true }))) {
      return;
    }
    setRegeneratingKey(true);
    try {
      const res = await webFormApi.regenerateKey();
      if (res.data?.webhookKey) {
        setTenantKey(res.data.webhookKey);
        localStorage.setItem('crm_tenant_webhook_key', res.data.webhookKey);
      }
    } catch (err: any) {
      setSaveError(serverMessage(err, 'A new key could not be made.'));
    } finally {
      setRegeneratingKey(false);
    }
  };

  const setProducts = (products: ProductItem[]) => setSettings((prev) => ({ ...prev, products }));
  const set = (patch: Partial<WebFormSettingsState>) => setSettings((prev) => ({ ...prev, ...patch }));

  const handleFieldToggle = (fieldName: string, key: 'show' | 'required') => {
    setSettings((prev) => {
      const current = prev.fields[fieldName] || { show: true, required: false };
      const updated = { ...current, [key]: !current[key] };
      if (key === 'show' && !updated.show) {
        updated.required = false;
      }
      return {
        ...prev,
        fields: {
          ...prev.fields,
          [fieldName]: updated,
        },
      };
    });
  };

  if (loading) return <Loading label="Loading..." />;

  const receiving = settings.isEnabled && webStats.count > 0;
  const full = `${control} w-full`;
  const title = 'text-sm font-bold text-slate-900 dark:text-white';
  return (
    <div className="space-y-4">
      <section className={`${card} p-4 sm:p-5`}>
        <StatusBar
          good={receiving}
          title={!settings.isEnabled ? 'Website leads are off' : receiving ? 'Your website is connected' : settings.allowedOrigins.length ? 'Waiting for the first lead' : 'Your website is not connected yet'}
          text={webStats.count ? `${countOf(webStats.count, 'lead')}${webStats.lastAt ? ` · last one ${timeOf(webStats.lastAt)}` : ''}` : 'No lead has arrived.'}
        >
          <Switch on={settings.isEnabled} label="Accept website leads" disabled={switchSaving} onClick={() => void toggleEnabled()} testId="web-enabled-switch" />
        </StatusBar>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segments label="Website" now={activeTab} items={[['connect', 'Connect'], ['form', 'Form'], ['share', 'Share']]} onChange={setActiveTab} />
        {activeTab !== 'connect' && (
          <div className="flex gap-2">
            <a href={hostedFormUrl} target="_blank" rel="noopener noreferrer" className={plainBtn}>See the form <ExternalLink size={14} aria-hidden="true" /></a>
            {activeTab === 'form' && <button type="button" onClick={() => void handleSaveSettings()} disabled={saving} className={mainBtn}>{saving ? 'Saving' : 'Save'}</button>}
          </div>
        )}
      </div>
      <ErrorNote>{saveError}</ErrorNote>
      <GoodNote>{saveSuccess && 'The form is saved.'}</GoodNote>

      {activeTab === 'connect' && (
        <WebsiteConnectPanel
          tenantKey={tenantKey}
          baseUrl={publicBaseUrl || publicBase}
          allowedOrigins={settings.allowedOrigins}
          receiving={webStats.count > 0}
          checking={statsLoading}
          onRefresh={refreshStats}
          onNewKey={handleRegenerateKey}
          makingKey={regeneratingKey}
          onSaveOrigins={(origins) => persist({ allowedOrigins: origins, isEnabled: origins.length > 0 ? true : settings.isEnabled })}
        />
      )}

      {activeTab === 'form' && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <section className={`${card} space-y-4 p-4 sm:p-5`}>
            <h2 className={title}>Text and colour</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Title"><input className={full} value={settings.headline} onChange={(e) => set({ headline: e.target.value })} /></Field>
              <Field label="Colour">
                <span className="flex gap-2">
                  <input type="color" aria-label="Choose a colour" value={/^#[0-9a-f]{6}$/i.test(settings.brandColor) ? settings.brandColor : '#2563EB'} onChange={(e) => set({ brandColor: e.target.value })} className="h-[38px] w-11 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1 dark:border-[#2A3042] dark:bg-[#141722]" />
                  <input aria-label="Colour code" className={full} value={settings.brandColor} onChange={(e) => set({ brandColor: e.target.value })} />
                </span>
              </Field>
            </div>
            <Field label="Text under the title"><textarea rows={2} className={full} value={settings.description} onChange={(e) => set({ description: e.target.value })} /></Field>
            <Field label="Button"><input className={full} value={settings.submitButtonText} onChange={(e) => set({ submitButtonText: e.target.value })} /></Field>
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-crm-blue">After the customer sends it</summary>
              <div className="mt-3 space-y-4">
                <Field label="Thank you title"><input className={full} value={settings.thankYouTitle} onChange={(e) => set({ thankYouTitle: e.target.value })} /></Field>
                <Field label="Thank you message"><textarea rows={2} className={full} value={settings.thankYouMessage} onChange={(e) => set({ thankYouMessage: e.target.value })} /></Field>
                <Field label="Then open this page (if you want)"><input type="url" className={full} placeholder="https://" value={settings.redirectUrl} onChange={(e) => set({ redirectUrl: e.target.value })} /></Field>
              </div>
            </details>
          </section>

          <div className="space-y-4">
            <section className={`${card} p-4 sm:p-5`}>
              <table className="w-full text-sm text-slate-800 dark:text-slate-200">
                <thead><tr><th className={`pb-2 text-left ${title}`}>Questions</th><th className="w-16 pb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Ask</th><th className="w-16 pb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Must</th></tr></thead>
                <tbody>
                  {Object.keys(DEFAULT_FIELDS).map((key) => {
                    const f = settings.fields[key] || { show: true, required: false };
                    return (
                      <tr key={key}>
                        <td className="py-1.5">{FIELD_LABELS[key]}</td>
                        <td className="text-center"><input type="checkbox" aria-label={`Ask: ${FIELD_LABELS[key]}`} checked={f.show} onChange={() => handleFieldToggle(key, 'show')} className="h-4 w-4 align-middle accent-crm-blue" /></td>
                        <td className="text-center"><input type="checkbox" aria-label={`Must be filled in: ${FIELD_LABELS[key]}`} checked={f.required} disabled={!f.show} onChange={() => handleFieldToggle(key, 'required')} className="h-4 w-4 align-middle accent-crm-blue disabled:opacity-40" /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            <section className={`${card} space-y-2 p-4 sm:p-5`}>
              <div className="flex items-center justify-between">
                <h2 className={title}>Products to choose from</h2>
                <button type="button" onClick={() => setProducts([...settings.products, { name: '', category: '' }])} className={plainBtn}><Plus size={14} aria-hidden="true" /> Add</button>
              </div>
              {!settings.products.length && <p className="text-sm text-slate-600 dark:text-slate-400">None. The customer types what they need.</p>}
              {settings.products.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input aria-label={`Product ${i + 1}`} placeholder="Product" autoFocus={!p.name} className={`${control} min-w-0 flex-[2]`} value={p.name} onChange={(e) => setProducts(settings.products.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)))} />
                  <input aria-label={`Category of product ${i + 1}`} placeholder="Category" className={`${control} min-w-0 flex-1`} value={p.category || ''} onChange={(e) => setProducts(settings.products.map((x, n) => (n === i ? { ...x, category: e.target.value } : x)))} />
                  <button type="button" onClick={() => setProducts(settings.products.filter((_, n) => n !== i))} aria-label={`Remove product ${i + 1}`} title="Remove" className={iconBtn}><Trash2 size={15} aria-hidden="true" /></button>
                </div>
              ))}
            </section>
          </div>
        </div>
      )}

      {activeTab === 'share' && (
        <section className={`${card} space-y-5 p-4 sm:p-5`}>
          <CopyField label="Link to send to customers" value={hostedFormUrl} onError={setSaveError} />
          <div className="space-y-3">
            <CopyField label="Code to put the form on your website" value={embedCode} onError={setSaveError} />
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-crm-blue">Size and look</summary>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {LOOK.map(([key, label, options]) => (
                  <Field key={key} label={label}>
                    <select className={full} value={look[key]} onChange={(e) => setLook({ ...look, [key]: e.target.value })}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  </Field>
                ))}
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200"><input type="checkbox" checked={look.grow} onChange={(e) => setLook({ ...look, grow: e.target.checked })} className="h-4 w-4 accent-crm-blue" /> Let the form grow to its full height</label>
            </details>
          </div>
        </section>
      )}
    </div>
  );
}
