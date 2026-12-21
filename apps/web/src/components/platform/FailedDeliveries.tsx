/**
 * Platform Errors: deliveries from Meta (WhatsApp, Lead Ads), IndiaMART or websites that failed every try.
 * Nothing is lost: each can be tried again with Retry once the cause is fixed.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useCompanyPanel } from './CompanyPanel';
import { plainBtn } from '../inventory/inventoryUi';
import { serverMessage } from '../../utils/billTotals';
import api from '../../services/api';

interface Row { id: string; provider: string; attempts: number; lastError: string | null; createdAt: string; updatedAt: string; tenant: { id: string; name: string; code: string } }
const NAME: Record<string, string> = { whatsapp: 'WhatsApp', meta: 'Meta Lead Ads', indiamart: 'IndiaMART', website: 'Website form' };

export default function FailedDeliveries() {
  const panel = useCompanyPanel();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { api.get('/platform/webhook-failures').then((r) => setRows(r.data.items)).catch(() => setRows([])); }, []);
  useEffect(load, [load]);
  const retry = async (r: Row) => {
    setMsg('');
    try {
      const { data } = await api.post(`/platform/webhook-failures/${r.id}/retry`);
      setMsg(data.status === 'PROCESSED' ? `${NAME[r.provider] || r.provider} delivery of ${r.tenant.name} worked this time.` : `Tried again: ${data.lastError || 'it failed again'}. The CRM keeps trying a few more times.`);
      load();
    } catch (e) { setMsg(serverMessage(e, 'It could not be tried again.')); }
  };
  if (!rows || !rows.length) return null;
  return (
    <section aria-label="Failed deliveries" className="rounded-2xl border border-red-200 bg-white p-4 dark:border-red-500/30 dark:bg-[#181B26]">
      <h2 className="text-base font-bold text-slate-900 dark:text-white">Failed deliveries <span className="ml-1 rounded-full bg-red-600 px-2 text-xs text-white">{rows.length}</span></h2>
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">Messages and leads from outside that failed every try in the last 30 days. Fix the cause, then press Retry.</p>
      {msg && <p role="status" className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">{msg}</p>}
      <ul className="divide-y divide-slate-100 text-sm dark:divide-[#2A3042]">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="font-semibold text-slate-900 dark:text-white">{NAME[r.provider] || r.provider}</span>
            <button type="button" onClick={() => panel.open(r.tenant.id)} className="font-semibold text-crm-blue hover:underline">{r.tenant.name}</button>
            <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-400" title={r.lastError || ''}>{r.lastError || 'No reason saved'}</span>
            <span className="text-xs text-slate-500">{new Date(r.updatedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })} · {r.attempts} tries</span>
            <button type="button" onClick={() => void retry(r)} className={plainBtn}><RotateCcw size={14} aria-hidden="true" /> Retry</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
