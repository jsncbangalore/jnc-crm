import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Layers, RefreshCw } from 'lucide-react';
import { getPublicWebhookBaseUrl, webhooksApi } from '../../services/api';
import { askConfirm } from '../common/ConfirmDialog';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, Loading, countOf, mainBtn, plainBtn, serverMessage, timeOf } from '../inventory/inventoryUi';
import { CopyField, HowStep, StatusBar, card, iconBtn } from '../settings/DetailParts';

/** Old builds kept these in the browser; they were never used by the server. */
const OLD_BROWSER_KEYS = ['crm_im_api_key', 'crm_im_mobile', 'crm_im_interval'];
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
  const [how, setHow] = useState(false);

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
  if (loading && !link.key && !error) return <Loading label="Loading..." />;
  return (
    <div className="space-y-4" data-testid="indiamart-tab">
      <ErrorNote>{error}</ErrorNote>
      <section className={`${card} space-y-5 p-4 sm:p-5`}>
        <StatusBar
          testId="im-status" good={receiving} title={receiving ? 'IndiaMART is connected' : 'IndiaMART is not connected yet'}
          text={receiving ? `${countOf(count, 'lead')}${last ? ` · last one ${timeOf(last)}` : ''}` : 'No lead has arrived.'}
        >
          <button type="button" onClick={() => void load()} disabled={loading} aria-label="Check again" title="Check again" className={iconBtn}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" /></button>
          <button type="button" onClick={() => setHow(true)} className={receiving ? plainBtn : mainBtn}>How to connect</button>
        </StatusBar>
        <CopyField label="Your private link" value={url} secret={link.token} onError={setError} />
      </section>

      <AccessibleModal isOpen={how} onClose={() => setHow(false)} title="Connect IndiaMART" icon={<Layers size={18} />} maxWidth="max-w-lg">
        <div className="space-y-5 p-4 sm:p-5">
          <ErrorNote>{error}</ErrorNote>
          <ol className="space-y-4">
            <HowStep n={1} title="Copy your link"><CopyField label="Your private link" value={url} secret={link.token} onError={setError} /></HowStep>
            <HowStep n={2} title="Paste it into IndiaMART">
              <p>Open <b>Lead Manager, Settings, CRM integration (Push API)</b>. Paste it into <b>Push URL</b>, turn it on and save.</p>
              <a href="https://seller.indiamart.com" target="_blank" rel="noopener noreferrer" className={plainBtn}>Open IndiaMART <ExternalLink size={14} aria-hidden="true" /></a>
            </HowStep>
            <HowStep n={3} title="Wait for the next enquiry"><p>It shows in Leads within a minute.</p></HowStep>
          </ol>
          <p className="border-t border-slate-200 pt-3 text-sm text-slate-600 dark:border-[#2A3042] dark:text-slate-400">
            Link shared by mistake? <button type="button" onClick={() => void makeNew()} disabled={!url} className="font-bold text-crm-blue hover:underline">Make a new one</button>
          </p>
        </div>
      </AccessibleModal>
    </div>
  );
}
