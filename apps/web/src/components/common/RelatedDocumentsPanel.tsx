import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  FileText, 
  ShoppingCart, 
  Receipt, 
  CreditCard, 
  BookOpen, 
  ExternalLink, 
  AlertCircle,
  ArrowRight,
  Clock,
  CheckCircle,
  FileSpreadsheet
} from 'lucide-react';
import { paymentsApi } from '../../services/api';
import { useAllowedPages } from '../../hooks/useAllowedPages';

interface RelatedDocumentsPanelProps {
  type: 'lead' | 'quotation' | 'order' | 'invoice';
  id: string;
  className?: string;
  /** One thin line with no title box, for use under a window's buttons */
  compact?: boolean;
}

export default function RelatedDocumentsPanel({ type, id, className = '', compact = false }: RelatedDocumentsPanelProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { hasPage } = useAllowedPages();
  const navigate = useNavigate();

  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let mounted = true;
    if (!id) return;
    
    setLoading(true);
    setError(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, 4000); // 4 second timeout guard

    const fetchRelated = async (attempt: number) => {
      try {
        const res = await paymentsApi.getRelated(type, id, { signal: controller.signal } as any);
        clearTimeout(timeoutId);
        if (mounted) {
          setData(res.data);
          setLoading(false);
        }
      } catch (err: any) {
        if (attempt < 1 && mounted && !controller.signal.aborted) {
          // Automatic 1x retry after 300ms
          setTimeout(() => fetchRelated(attempt + 1), 300);
          return;
        }
        clearTimeout(timeoutId);
        if (mounted) {
          console.warn('Failed to load related documents (timed out or error):', err?.message);
          setError('Unable to load related document chain');
          setLoading(false);
        }
      }
    };

    fetchRelated(0);

    return () => {
      mounted = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [type, id, retryCount]);

  if (loading && compact) {
    return (
      <div className={`flex items-center gap-2 animate-pulse ${className}`}>
        <div className="h-3 w-12 bg-slate-200 dark:bg-slate-700 rounded" />
        <div className="h-6 w-36 bg-slate-200 dark:bg-slate-700 rounded-md" />
        <div className="h-6 w-36 bg-slate-200 dark:bg-slate-700 rounded-md" />
      </div>
    );
  }

  if (error && compact) {
    return (
      <div className={`flex items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300 ${className}`}>
        <span>Could not load the linked documents.</span>
        <button type="button" onClick={() => setRetryCount((c) => c + 1)} className="font-bold underline hover:no-underline">
          Try again
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={`p-4 bg-slate-50 dark:bg-slate-900/40 rounded-xl border border-slate-200 dark:border-slate-800 animate-pulse ${className}`}>
        <div className="h-4 w-40 bg-slate-200 dark:bg-slate-700 rounded mb-3" />
        <div className="flex gap-2 flex-wrap">
          <div className="h-8 w-28 bg-slate-200 dark:bg-slate-700 rounded-lg" />
          <div className="h-8 w-28 bg-slate-200 dark:bg-slate-700 rounded-lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`p-3 bg-amber-50/50 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-800/40 text-xs flex items-center justify-between text-amber-800 dark:text-amber-300 ${className}`}>
        <span>{error}</span>
        <button
          type="button"
          onClick={() => setRetryCount((c) => c + 1)}
          className="px-2.5 py-1 text-[11px] font-bold rounded bg-amber-200 dark:bg-amber-800/60 hover:bg-amber-300 dark:hover:bg-amber-700 transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const formatCurrency = (amt: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(amt || 0);
  };

  const hasQuotes = Boolean(data.quotation && hasPage('quotations'));
  const hasOrder = Boolean(data.order && hasPage('orders'));
  const hasInvoices = Boolean(data.invoices && data.invoices.length > 0 && hasPage('invoices'));
  const hasPayments = Boolean(data.payments && data.payments.length > 0);
  const hasLedger = Boolean(data.ledgerEntries && data.ledgerEntries.length > 0 && hasPage('ledger'));

  const anyRelated = hasQuotes || hasOrder || hasInvoices || hasPayments || hasLedger;

  if (!anyRelated) {
    return null;
  }

  const outer = compact
    ? `flex items-center gap-2 min-w-0 ${className}`
    : `p-4 bg-slate-50/80 dark:bg-slate-900/60 rounded-xl border border-slate-200/80 dark:border-slate-800 backdrop-blur-sm ${className}`;

  return (
    <div className={outer}>
      {compact ? (
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1">
          <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-500" /> Linked
        </span>
      ) : (
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-xs font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <FileSpreadsheet className="w-4 h-4 text-indigo-500" />
          Related Document Chain
        </h4>
        <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
          Unified Flow
        </span>
      </div>
      )}

      <div className={compact ? 'flex items-center gap-1.5 overflow-x-auto flex-1 min-w-0 [&>*]:shrink-0 [&_.group]:px-2 [&_.group]:py-1 [&_.group]:shadow-none' : 'flex flex-wrap items-center gap-2'}>
        {/* Quotation */}
        {hasQuotes && data.quotation && (
          <div
            onClick={() => hasPage('quotations') && navigate('/quotations')}
            className={`group inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
              type === 'quotation'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400 font-semibold'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-amber-400 cursor-pointer shadow-sm'
            }`}
            title="Quotation"
          >
            <FileText className="w-3.5 h-3.5 text-amber-500" />
            <span>{data.quotation.quotationNumber || data.quotation.quoteNumber || 'Quotation'}</span>
            <span className="text-slate-400">({formatCurrency(data.quotation.totalAmount)})</span>
            <span className="px-1.5 py-0.2 rounded text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 uppercase">
              {data.quotation.status}
            </span>
          </div>
        )}

        {/* Order */}
        {hasOrder && data.order && (
          <>
            {hasQuotes && <ArrowRight className="w-3.5 h-3.5 text-slate-400" />}
            <div
              onClick={() => hasPage('orders') && navigate('/orders')}
              className={`group inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                type === 'order'
                  ? 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400 font-semibold'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-blue-400 cursor-pointer shadow-sm'
              }`}
              title="Sales Order"
            >
              <ShoppingCart className="w-3.5 h-3.5 text-blue-500" />
              <span>{data.order.orderNumber}</span>
              <span className="text-slate-400">({formatCurrency(data.order.totalAmount)})</span>
              <span className="px-1.5 py-0.2 rounded text-[10px] bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 uppercase">
                {data.order.status}
              </span>
            </div>
          </>
        )}

        {/* Invoices */}
        {hasInvoices && data.invoices.map((inv: any) => {
          const isDC = inv.docType === 'delivery_challan' || inv.docType?.includes('challan');
          const isProforma = inv.docType === 'proforma_invoice' || inv.docType === 'proforma' || inv.docType?.includes('proforma');
          const isSez = inv.docType === 'sez_invoice' || inv.isSez;

          return (
            <React.Fragment key={inv.id}>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              <div
                onClick={() => hasPage('invoices') && inv.id !== id && navigate(`/invoices?invoiceId=${inv.id}`)}
                className={`group inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                  type === 'invoice' && inv.id === id
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-emerald-400 cursor-pointer shadow-sm'
                }`}
                title={`${inv.docType}: ${inv.invoiceNumber || inv.id}`}
              >
                <Receipt className="w-3.5 h-3.5 text-emerald-500" />
                <span>{inv.invoiceNumber || `INV-${inv.id.slice(0, 8).toUpperCase()}`}</span>
                <span className="text-slate-400">({formatCurrency(inv.totalAmount)})</span>
                {isDC ? (
                  <span className="px-1.5 py-0.2 rounded text-[10px] uppercase font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    Dispatch copy
                  </span>
                ) : isProforma ? (
                  <span className="px-1.5 py-0.2 rounded text-[10px] uppercase font-semibold bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                    Proforma
                  </span>
                ) : isSez ? (
                  <span className="px-1.5 py-0.2 rounded text-[10px] uppercase font-semibold bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">
                    {inv.paymentStatus === 'paid' ? 'PAID' : inv.paymentStatus === 'partial' ? 'PARTIALLY PAID' : 'SEZ / LUT'}
                  </span>
                ) : (
                  <span className={`px-1.5 py-0.2 rounded text-[10px] uppercase font-semibold ${
                    inv.paymentStatus === 'paid' 
                      ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                      : inv.paymentStatus === 'partial'
                      ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                      : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300'
                  }`}>
                    {inv.paymentStatus === 'partial' ? 'PARTIALLY PAID' : (inv.paymentStatus || 'unpaid')}
                  </span>
                )}
              </div>
            </React.Fragment>
          );
        })}

        {/* Payments / Receipts */}
        {hasPayments && data.payments.map((pmt: any) => {
          const isAdvance = pmt.isAdvance || pmt.paymentType === 'advance';
          const isUnallocated = pmt.isUnallocated || (pmt.unallocatedAmount && pmt.unallocatedAmount > 0.01);

          return (
            <React.Fragment key={pmt.id}>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              <div
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800/50 bg-purple-50/60 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 text-xs font-medium shadow-sm"
                title={`Payment: ${pmt.receiptNumber || pmt.transactionRef || pmt.id}`}
              >
                <CreditCard className="w-3.5 h-3.5 text-purple-500" />
                <span>{pmt.receiptNumber || pmt.transactionRef || `PAY-${pmt.id.slice(0, 8).toUpperCase()}`}</span>
                <span className="font-semibold text-purple-900 dark:text-purple-200">
                  +{formatCurrency(pmt.amount)}
                </span>
                {isAdvance && isUnallocated ? (
                  <div className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.2 rounded text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 font-semibold">
                      Advance, not allocated
                    </span>
                    {hasPage('invoices') && (
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const targetInv = data.invoices?.find(
                            (i: any) => i.paymentStatus !== 'paid' && (i.docType === 'tax_invoice' || i.docType === 'sez_invoice')
                          );
                          if (targetInv) {
                            try {
                              await paymentsApi.allocate(pmt.id, { invoiceId: targetInv.id });
                              const res = await paymentsApi.getRelated(type, id);
                              setData(res.data);
                            } catch {
                              navigate('/invoices');
                            }
                          } else {
                            navigate('/invoices');
                          }
                        }}
                        className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-purple-600 text-white hover:bg-purple-700 transition cursor-pointer"
                        title="Allocate payment to invoice"
                      >
                        Allocate
                      </button>
                    )}
                  </div>
                ) : isAdvance ? (
                  <span className="px-1.5 py-0.2 rounded text-[10px] bg-purple-200 dark:bg-purple-800 text-purple-900 dark:text-purple-100 font-semibold">
                    ADVANCE
                  </span>
                ) : null}
              </div>
            </React.Fragment>
          );
        })}

        {/* Ledger */}
        {hasLedger && (
          <div
            onClick={() => hasPage('ledger') && navigate('/ledger')}
            className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-colors"
            title="View in Ledger"
          >
            <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
            <span>Ledger ({data.ledgerEntries.length} entries)</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </div>
        )}
      </div>
    </div>
  );
}
