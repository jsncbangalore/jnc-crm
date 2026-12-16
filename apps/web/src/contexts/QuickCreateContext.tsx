/**
 * Opens a "new ..." form on top of whatever page someone is on. After saving they are still on that page.
 *   const quick = useQuickCreate(); quick.open('quotation', { leadId });
 * A page that lists these things reloads itself with useCreated(['quotation'], reload).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, X } from 'lucide-react';
import { useAuth } from './AuthContext';
import { inventoryApi } from '../services/api';
import CreateLeadModal from '../components/leads/CreateLeadModal';
import CreateQuotationModal from '../components/quotations/CreateQuotationModal';
import CreateOrderModal from '../components/orders/CreateOrderModal';
import CreateDocumentModal, { type DocumentPrefill } from '../components/invoices/CreateDocumentModal';
import InvoiceModal from '../components/invoices/InvoiceModal';
import { ItemFormModal } from '../components/inventory/ItemFormModal';
import { BillFormModal, type BillFormPrefill } from '../components/inventory/BillFormModal';
import { NewCustomerModal } from '../components/customers/NewCustomerModal';
import { NewUserModal } from '../components/users/NewUserModal';

export type CreateKind = 'lead' | 'quotation' | 'order' | 'invoice' | 'item' | 'bill' | 'customer' | 'user';
export interface CreateOptions {
  /** quotation: for this lead */
  leadId?: string;
  invoice?: DocumentPrefill;
  bill?: BillFormPrefill;
  onSaved?: (made: any) => void;
  /** Closed without saving */
  onCancel?: () => void;
}
interface Open extends CreateOptions {
  id: number;
  kind: CreateKind;
}
interface Notice {
  text: string;
  open?: () => void;
}

const EVENT = 'crm-created';
const Context = createContext<{ open: (kind: CreateKind, options?: CreateOptions) => void }>({ open: () => undefined });
export const useQuickCreate = () => useContext(Context);

/** Runs when something of these kinds was made from a shortcut, so the list behind it is up to date */
export function useCreated(kinds: CreateKind[], reload: () => void) {
  const now = useRef({ kinds, reload });
  now.current = { kinds, reload };
  useEffect(() => {
    const heard = (e: Event) => now.current.kinds.includes((e as CustomEvent<CreateKind>).detail) && now.current.reload();
    window.addEventListener(EVENT, heard);
    return () => window.removeEventListener(EVENT, heard);
  }, []);
}

/** The inventory page has these lists already; from another page they are loaded here */
function NewItem({ onClose, onSaved }: { onClose: () => void; onSaved: (message: string, id: string) => void }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    let here = true;
    const none = { mode: 'simple', filters: { categories: [], projects: [], suppliers: [], warehouses: [] } };
    inventoryApi.getItems({ page: 1 }).then((r) => here && setData(r.data)).catch(() => here && setData(none));
    return () => {
      here = false;
    };
  }, []);
  return data && <ItemFormModal isOpen simple={data.mode !== 'full'} lists={data.filters} canSeeCost={Boolean(data.canSeeCost)} onClose={onClose} onSaved={onSaved} />;
}

export function QuickCreateProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [forms, setForms] = useState<Open[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [invoice, setInvoice] = useState<any>(null);
  const saved = useRef(new Set<number>());
  const nextId = useRef(1);

  const open = useCallback((kind: CreateKind, options: CreateOptions = {}) => {
    setNotice(null);
    setForms((now) => [...now, { ...options, kind, id: nextId.current++ }]);
  }, []);

  const signedIn = user?.id;
  useEffect(() => {
    if (signedIn) return;
    setForms([]);
    setNotice(null);
    setInvoice(null);
  }, [signedIn]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(t);
  }, [notice]);

  const close = (f: Open) => {
    setForms((now) => now.filter((x) => x.id !== f.id));
    // A form closes just before or just after it says it saved
    setTimeout(() => !saved.current.has(f.id) && f.onCancel?.(), 0);
  };
  const done = (f: Open, made: any, next: Notice | null) => {
    saved.current.add(f.id);
    setNotice(next);
    f.onSaved?.(made);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: f.kind }));
  };
  const go = (to: string) => () => navigate(to);
  const find = (page: string, text: string) => go(`/${page}?search=${encodeURIComponent(text)}`);

  const show = (f: Open) => {
    const onClose = () => close(f);
    switch (f.kind) {
      case 'lead':
        return <CreateLeadModal isOpen onClose={onClose} onSuccess={(l) => done(f, l, { text: `Lead ${l?.leadNumber || ''} saved`, open: l?.id && go(`/leads?lead=${l.id}`) })} />;
      case 'quotation':
        return <CreateQuotationModal isOpen leadId={f.leadId} onClose={onClose} onSuccess={(q: any) => done(f, q, { text: `Quotation ${q?.quoteNumber || ''} saved`, open: q?.quoteNumber && find('quotations', q.quoteNumber) })} />;
      case 'order':
        return <CreateOrderModal isOpen onClose={onClose} onOrderCreated={(o) => done(f, o, { text: `Order ${o?.orderNumber || ''} saved`, open: o?.orderNumber ? find('orders', o.orderNumber) : undefined })} />;
      case 'invoice':
        return <CreateDocumentModal isOpen prefill={f.invoice} onClose={onClose} onCreated={(d) => done(f, d, { text: `${d?.invoiceNumber || 'Document'} saved`, open: () => setInvoice(d) })} />;
      case 'item':
        return <NewItem onClose={onClose} onSaved={(message, id) => done(f, { id }, { text: message })} />;
      case 'bill':
        return <BillFormModal isOpen prefill={f.bill} onClose={onClose} onSaved={(b) => done(f, b, { text: b?.status === 'draft' ? 'Draft bill saved' : `Bill ${b?.invoiceNumber || ''} saved`, open: b?.id && go(`/bills?billId=${b.id}&open=1`) })} />;
      case 'customer':
        return <NewCustomerModal isOpen onClose={onClose} onSaved={(message, c) => done(f, c, { text: message })} />;
      case 'user':
        return <NewUserModal isOpen onClose={onClose} onSaved={(u) => done(f, u, null)} />;
    }
  };

  const value = useMemo(() => ({ open }), [open]);
  return (
    <Context.Provider value={value}>
      {children}
      {signedIn && forms.map((f) => <React.Fragment key={f.id}>{show(f)}</React.Fragment>)}
      {invoice && <InvoiceModal invoice={invoice} onClose={() => setInvoice(null)} onInvoiceUpdated={() => window.dispatchEvent(new CustomEvent(EVENT, { detail: 'invoice' }))} />}
      {notice && (
        <div role="status" className="fixed bottom-20 left-1/2 z-[80] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 shadow-2xl dark:border-[#2A3042] dark:bg-[#1E2230] dark:text-white md:bottom-8">
          <CheckCircle2 size={17} className="shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span className="min-w-0 break-words">{notice.text}</span>
          {notice.open && <button type="button" onClick={() => { const go = notice.open!; setNotice(null); go(); }} className="rounded-lg px-2 py-1 font-bold text-crm-blue hover:underline">Open</button>}
          <button type="button" aria-label="Close" onClick={() => setNotice(null)} className="rounded p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"><X size={15} /></button>
        </div>
      )}
    </Context.Provider>
  );
}
