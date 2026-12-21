/** Errors people saw in the CRM, newest first: when, which company, who, which page, and the support code they saw */
import { PageHeader } from '../components/platform/PageHeader';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { control, plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { systemErrorsApi } from '../services/api';
import FailedDeliveries from '../components/platform/FailedDeliveries';

interface Item {
  id: string; route: string; page: string; message: string; componentStack: string | null; createdAt: string;
  user: { name: string; code: string } | null; tenant: { id: string; name: string; code: string } | null;
}
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const code = (s: string | null) => s?.match(/SupportCode:\s*([\w-]+)/)?.[1] || '';
const status = (s: string | null) => s?.match(/Status:\s*(\d{3})/)?.[1] || '';

export default function PlatformErrorsPage() {
  const [params, setParams] = useSearchParams();
  const company = params.get('company') || '';
  const [search, setSearch] = useState(() => params.get('search') || '');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Item[]; total: number; totalPages: number } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    systemErrorsApi.getErrors({ search: search.trim() || undefined, page, limit: 25, tenantId: company || undefined })
      .then((r) => { setData(r.data); setError(''); })
      .catch((e) => setError(serverMessage(e, 'The errors could not be loaded.')));
  }, [search, page, company]);
  useEffect(() => { const t = setTimeout(load, search ? 300 : 0); return () => clearTimeout(t); }, [load, search]);
  useEffect(() => setPage(1), [search, company]);
  const name = company && data?.items.find((i) => i.tenant?.id === company)?.tenant;

  return (
    <div className="space-y-5">
      <PageHeader title="Errors" text="Problems people saw in the CRM. When someone calls with a support code, search for it here." />
      <FailedDeliveries />
      <div className="relative max-w-md">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a support code, page or words" aria-label="Find" className={`${control} w-full pl-9`} />
      </div>
      {company && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
          Only {name ? `${name.name} (${name.code})` : 'one company'}.
          <button type="button" onClick={() => setParams({}, { replace: true })} className="font-semibold text-crm-blue hover:underline">Show all companies</button>
        </p>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#141722]">
        <table className="stack-table w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-700 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-300">
            <tr><th className="px-4 py-2.5">What went wrong</th><th className="px-4 py-2.5">Company</th><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5">Page</th><th className="px-4 py-2.5">When</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100">
            {data === null ? <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-600 dark:text-slate-400">Loading</td></tr>
              : data.items.length === 0 ? <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-600 dark:text-slate-400">{search || company ? 'Nothing matches.' : 'No errors. Good.'}</td></tr>
              : data.items.map((e) => (
                <tr key={e.id}>
                  <td data-label="What went wrong" className="px-4 py-3">
                    <span className="block break-words">{e.message}</span>
                    <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{[code(e.componentStack) && `Support code ${code(e.componentStack)}`, status(e.componentStack) && `answer ${status(e.componentStack)}`, e.route].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td data-label="Company" className="px-4 py-3">{e.tenant ? <Link to={`/platform/companies/${e.tenant.id}`} className="text-crm-blue hover:underline">{e.tenant.name}</Link> : <span className="text-slate-500 dark:text-slate-400">Not signed in</span>}</td>
                  <td data-label="Person" className="px-4 py-3">{e.user?.name || '-'}</td>
                  <td data-label="Page" className="break-all px-4 py-3">{e.page}</td>
                  <td data-label="When" className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-400">{when(e.createdAt)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 text-sm text-slate-700 dark:text-slate-300">
          <span>{data.total} in all</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={plainBtn}>Back</button>
            <span className="self-center">Page {page} of {data.totalPages}</span>
            <button type="button" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)} className={plainBtn}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
