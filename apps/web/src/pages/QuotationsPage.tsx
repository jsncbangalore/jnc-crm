import { useCreated } from '../contexts/QuickCreateContext';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileText, Plus, Search, RefreshCw, X, Check, Printer, ShoppingCart,
  DollarSign, Receipt, Building2, Phone, Mail, MapPin, Calendar, Clock, Download,
  ArrowRight, CheckCircle2, ChevronRight, ChevronDown, Tag, Trash2, Eye
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { quotationsApi } from '../services/api';

export const QUOTATION_STATUSES = [
  { value: 'draft', label: 'Draft', color: 'bg-slate-100 text-slate-800 dark:bg-slate-700/40 dark:text-slate-300 border-slate-300 dark:border-slate-600/40' },
  { value: 'sent', label: 'Sent', color: 'bg-blue-100 text-blue-800 dark:bg-crm-blue/20 dark:text-crm-blue-light border-blue-300 dark:border-crm-blue/30' },
  { value: 'approved', label: 'Approved', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-400 border-emerald-300 dark:border-emerald-500/30' },
  { value: 'converted', label: 'Converted', color: 'bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-400 border-purple-300 dark:border-purple-500/30' },
  { value: 'rejected', label: 'Rejected', color: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-400 border-rose-300 dark:border-rose-500/30' },
  { value: 'expired', label: 'Expired', color: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-400 border-amber-300 dark:border-amber-500/30' },
];
import { useAuth } from '../contexts/AuthContext';
import { useBranding } from '../contexts/BrandingContext';
import { BRAND_CONFIG } from '../config/brand';
import { format } from 'date-fns';
import { safeStatus } from '../utils/safeFormat';
import { executeDirectPrint, escapePrintHtml } from '../utils/directPrint';
import { openDedicatedPrintTab, POPUP_BLOCKED_MESSAGE } from '../utils/printHelper';
import { ErrorStateCard, parseApiError } from '../components/common/ErrorStateCard';
import CreateQuotationModal from '../components/quotations/CreateQuotationModal';
import CreateDocumentModal, { DocumentPrefill } from '../components/invoices/CreateDocumentModal';
import CustomerAccountModal from '../components/common/CustomerAccountModal';
import RelatedDocumentsPanel from '../components/common/RelatedDocumentsPanel';
import QuotationViewModal from '../components/quotations/QuotationViewModal';
import { useAllowedPages } from '../hooks/useAllowedPages';
import DataTable, { ColumnDef } from '../components/common/DataTable';

export default function QuotationsPage() {
  const { user } = useAuth();
  const { branding } = useBranding();
  const { hasPage, canCreateEdit } = useAllowedPages();
  const canManage = canCreateEdit('quotations');
  // A company without orders bills an approved quotation straight away
  const canInvoice = !hasPage('orders') && hasPage('invoices') && canCreateEdit('invoices');
  const [invoicePrefill, setInvoicePrefill] = useState<DocumentPrefill | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const [quotations, setQuotations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status?: number; message: string; isNetworkError: boolean; referenceId?: string; supportCode?: string } | null>(null);
  const [search, setSearch] = useState(() => searchParams.get('search') || ''); // BUG-08: global search deep link
  const [statusFilter, setStatusFilter] = useState(() => {
    return searchParams.get('filter') === 'pending' ? 'draft' : 'all';
  });

  // Customer Account Modal State
  const [accountCustomerId, setAccountCustomerId] = useState<string | null>(null);
  const [accountCustomerName, setAccountCustomerName] = useState<string | null>(null);
  const [expandedQuoteId, setExpandedQuoteId] = useState<string | null>(null);

  // Create Quotation Modal
  const [showCreateModal, setShowCreateModal] = useState(false);

  // View / Print Modal
  const [selectedQuote, setSelectedQuote] = useState<any | null>(null);

  // In-App Popup Feedback State (Replaces native browser alert & confirm)
  const [inAppPopup, setInAppPopup] = useState<{
    show: boolean;
    type: 'success' | 'error' | 'confirm';
    title: string;
    message: string;
    onConfirm?: () => void;
  }>({
    show: false,
    type: 'success',
    title: '',
    message: '',
  });

  useCreated(['quotation'], () => void fetchQuotations());
  const fetchQuotations = async () => {
    try {
      setLoading(true);
      const params: Record<string, any> = { limit: 100 };
      if (search.trim()) params.search = search.trim();
      if (statusFilter !== 'all') params.status = statusFilter;
      const { data } = await quotationsApi.list(params);
      setQuotations(data.items || []);
      setError(null);
    } catch (err: any) {
      console.error('Failed to load quotations', err);
      setError(parseApiError(err));
      setQuotations([]);
    } finally {
      setLoading(false);
    }
  };

  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const handleStatusChange = async (quoteId: string, newStatus: string) => {
    const prevQuote = quotations.find((q) => q.id === quoteId);
    if (!prevQuote || prevQuote.status === newStatus) return;

    // Optimistic UI update
    setQuotations((prev) =>
      prev.map((q) => (q.id === quoteId ? { ...q, status: newStatus } : q))
    );
    setUpdatingStatusId(quoteId);

    try {
      await quotationsApi.updateStatus(quoteId, newStatus);
      setInAppPopup({
        show: true,
        type: 'success',
        title: 'Status Updated',
        message: `Quotation ${prevQuote.quoteNumber} status has been updated to ${newStatus.toUpperCase()}.`,
      });
    } catch (err: any) {
      // Revert on error
      setQuotations((prev) =>
        prev.map((q) => (q.id === quoteId ? { ...q, status: prevQuote.status } : q))
      );
      setInAppPopup({
        show: true,
        type: 'error',
        title: 'Failed to Update Status',
        message: err?.response?.data?.message || err.message || 'Status could not be updated.',
      });
    } finally {
      setUpdatingStatusId(null);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      fetchQuotations();
    }, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [search, statusFilter]);

  // Check URL params from Lead "Quote" button or Quick Menu
  useEffect(() => {
    const urlLeadId = searchParams.get('leadId');
    const urlName = searchParams.get('name');
    const action = searchParams.get('action');
    const filter = searchParams.get('filter');

    if (urlLeadId || urlName || action === 'create') {
      setShowCreateModal(true);
    }
    if (filter === 'pending') {
      setStatusFilter('draft');
    } else if (!filter && !urlLeadId && !urlName && !action) {
      setStatusFilter('all');
    }

    if (action || searchParams.has('_t')) {
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      next.delete('_t');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleDeleteDraftQuote = (quoteId: string, quoteNumber: string) => {
    setInAppPopup({
      show: true,
      type: 'confirm',
      title: 'Delete Draft Quotation?',
      message: `Delete draft quotation ${quoteNumber}? This cannot be undone.`,
      onConfirm: async () => {
        try {
          await quotationsApi.remove(quoteId);
          setQuotations((prev) => prev.filter((q) => q.id !== quoteId));
          setInAppPopup({
            show: true,
            type: 'success',
            title: 'Deleted',
            message: `Draft quotation ${quoteNumber} deleted.`,
          });
        } catch (err: any) {
          setInAppPopup({
            show: true,
            type: 'error',
            title: 'Delete Failed',
            message: err?.response?.data?.message || err.message || 'Failed to delete quotation',
          });
        }
      },
    });
  };

  const handleMakeInvoice = (q: any) =>
    setInvoicePrefill({
      docType: 'tax_invoice',
      quotationId: q.id,
      projectId: q.projectId || undefined,
      customerId: q.customerId,
      customerName: q.customerName || q.lead?.companyName || q.lead?.customerName || q.contact?.name || '',
      customerPhone: q.customerPhone || q.lead?.customerPhone || q.contact?.phone || '',
      customerEmail: q.customerEmail || q.lead?.customerEmail || q.contact?.email || '',
      customerGstin: q.customerGstin || '',
      customerState: q.customerState || undefined,
      billingAddress: q.customerAddress || '',
      deliveryAddress: q.shippingAddress || '',
      notes: q.notes || '',
      lines: (q.lines || []).map((l: any) => {
        // The discount is money off the whole line. When it does not divide evenly, the line is billed as one
        const net = Math.round(l.quantity * l.unitPrice * 100 - (l.discount || 0) * 100);
        const even = net % l.quantity === 0;
        const name = l.description || l.sku?.name || '';
        return {
          // No stock to take from when the company has no Inventory page
          skuId: hasPage('inventory') ? l.skuId : undefined,
          description: even ? name : `${name} (${l.quantity} ${l.unit || 'Nos'})`,
          hsnCode: l.hsnCode || l.sku?.hsnCode || '',
          unit: l.unit || 'Nos',
          quantity: even ? l.quantity : 1,
          unitPrice: net / 100 / (even ? l.quantity : 1),
          taxRate: l.gstRate ?? 18,
        };
      }),
    });

  const handleConvertToOrder = async (quoteId: string) => {
    setInAppPopup({
      show: true,
      type: 'confirm',
      title: 'Convert Quotation to Order?',
      message: 'This will convert this quotation into a live confirmed Order, allocate stock, and allow generating a Tax Invoice.',
      onConfirm: async () => {
        try {
          await quotationsApi.convertToOrder(quoteId);
          await fetchQuotations();
          setInAppPopup({
            show: true,
            type: 'success',
            title: 'Order Confirmed!',
            message: 'Quotation has been successfully converted into an active Order.',
          });
        } catch (err: any) {
          setInAppPopup({
            show: true,
            type: 'error',
            title: 'Failed to Convert',
            message: err?.response?.data?.message || err.message,
          });
        }
      },
    });
  };

  // The quotation sheet: shown in the view window and printed as it is
  const buildQuoteHtml = (q: any) => {
    const sub = q.subtotal || 0;
    const tax = q.taxAmount || 0;
    const tot = q.totalAmount || 0;

    const contentHtml = `
      <div class="print-sheet" style="padding: 16px; border: 1.5px solid #2E5EFF;">
        <div class="header" style="display: flex; justify-content: space-between; border-bottom: 2px solid #2E5EFF; padding-bottom: 12px; margin-bottom: 16px;">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
              ${(() => {
                const rawQLogo = q.tenant?.logoUrl || branding?.companyLogoUrl;
                const isProdLogo = typeof rawQLogo === 'string' && (rawQLogo === '/logo.png' || rawQLogo === 'logo.png' || rawQLogo.endsWith('/logo.png'));
                if (rawQLogo && !isProdLogo) {
                  return `<img src="${rawQLogo}" alt="Logo" style="max-height: 32px !important; max-width: 140px !important; width: auto !important; height: auto !important; object-fit: contain !important;" />`;
                }
                return '';
              })()}
              <h1 style="font-size: 18px; font-weight: 900; color: #2E5EFF; margin: 0;">${escapePrintHtml((q.tenant?.name || branding?.companyDisplayName || BRAND_CONFIG.displayName).toUpperCase())}</h1>
            </div>
            ${(q.tenant?.email || q.tenant?.website) ? `
              <div style="font-size: 11px; color: #555;">${q.tenant?.email ? `Email: ${escapePrintHtml(q.tenant.email)}` : ''}${q.tenant?.email && q.tenant?.website ? ' | ' : ''}${q.tenant?.website ? `Web: ${escapePrintHtml(q.tenant.website)}` : ''}</div>
            ` : ''}
          </div>
          <div style="text-align: right;">
            <h2 style="margin: 0; font-size: 16px; color: #333;">PRICE QUOTATION</h2>
            <div style="font-weight: bold; color: #2E5EFF; margin-top: 4px;">${escapePrintHtml(q.quoteNumber)}</div>
            <div style="font-size: 11px; color: #666;">Date: ${format(new Date(q.createdAt), 'dd/MM/yyyy')}</div>
          </div>
        </div>

        <div style="display: flex; justify-content: space-between; margin-bottom: 16px; background: #f8fafc; padding: 10px; border-radius: 6px; border: 1px solid #e2e8f0;">
          <div>
            <strong>Quotation For:</strong>
            <div style="font-size: 13px; font-weight: bold; margin-top: 2px;">${escapePrintHtml(q.customerName || q.lead?.customerName || q.contact?.name || 'Unassigned')}</div>
            <div>${escapePrintHtml(q.lead?.company?.name || q.lead?.companyName || '')}</div>
            <div>Phone: ${escapePrintHtml(q.lead?.customerPhone || q.contact?.phone || '—')}</div>
            <div>Email: ${escapePrintHtml(q.lead?.customerEmail || q.contact?.email || '—')}</div>
          </div>
          <div style="text-align: right;">
            <div><strong>Status:</strong> ${escapePrintHtml(safeStatus(q.status))}</div>
            <div><strong>Valid Until:</strong> ${format(new Date(q.validUntil), 'dd/MM/yyyy')}</div>
            <div><strong>Prepared By:</strong> ${escapePrintHtml(q.createdBy?.name || 'Sales Team')}</div>
          </div>
        </div>

        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
          <thead>
            <tr style="background: #f1f5f9;">
              <th style="width: 30px; border: 1px solid #cbd5e1; padding: 7px 9px;">#</th>
              <th style="border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left;">Item Description / Equipment Specification</th>
              <th style="width: 50px; border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right;">Qty</th>
              <th style="width: 90px; border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right;">Unit Price (₹)</th>
              <th style="width: 70px; border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right;">Discount</th>
              <th style="width: 100px; border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right;">Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${(q.lines || []).map((l: any, i: number) => `
              <tr>
                <td style="border: 1px solid #cbd5e1; padding: 7px 9px; text-align: center;">${i + 1}</td>
                <td style="border: 1px solid #cbd5e1; padding: 7px 9px;"><strong>${escapePrintHtml(l.sku?.skuCode || '')}</strong> - ${escapePrintHtml(l.sku?.name || l.description || 'Item')}</td>
                <td style="border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right;">${l.quantity} ${escapePrintHtml(l.unit || 'NOS')}</td>
                <td style="border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right;">${Number(l.unitPrice).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                <td style="border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right;">${Number(l.discount || 0).toLocaleString('en-IN')}</td>
                <td style="border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right; font-weight: bold;">${Number(l.totalPrice).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div style="width: 280px; margin-left: auto; margin-bottom: 20px;">
          <div style="display: flex; justify-content: space-between; padding: 4px 0;"><span>Subtotal:</span><span>₹${sub.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
          <div style="display: flex; justify-content: space-between; padding: 4px 0;"><span>GST (${q.taxRate}%):</span><span>₹${tax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
          <div style="display: flex; justify-content: space-between; padding: 4px 0; font-weight: 900; font-size: 14px; color: #2E5EFF; border-top: 2px solid #2E5EFF; padding-top: 4px;">
            <span>Total Quotation:</span><span>₹${tot.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
        </div>

        ${q.terms ? `
          <div style="background: #fafafa; border: 1px solid #e2e8f0; padding: 10px; border-radius: 6px; font-size: 11px; color: #444; margin-bottom: 20px;">
            <strong>Terms & Conditions:</strong>
            <div style="white-space: pre-line; margin-top: 4px;">${escapePrintHtml(q.terms)}</div>
          </div>
        ` : ''}

        <div style="margin-top: 40px; text-align: right;">
          <div style="font-size: 11px; color: #555;">For ${escapePrintHtml(BRAND_CONFIG.displayName)}</div>
          <div style="margin-top: 40px; font-weight: bold; border-top: 1px solid #cbd5e1; display: inline-block; padding-top: 4px;">
            Authorized Signatory
          </div>
        </div>
      </div>
    `;
    return contentHtml;
  };

  const handlePrintQuote = (q: any) => {
    // Direct in-frame print without popups or navigation
    executeDirectPrint(buildQuoteHtml(q), {
      title: `Quotation_${q.quoteNumber}`,
      paperSize: 'A4',
    });
  };

  if (error && quotations.length === 0) {
    return (
      <div className="space-y-6 select-none">
        <ErrorStateCard
          message={error.message}
          status={error.status}
          isNetworkError={error.isNetworkError}
          referenceId={error.referenceId}
          supportCode={error.supportCode}
          onRetry={fetchQuotations}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* ─── HEADER ────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-950 dark:text-white">Quotations & Estimates</h1>
          <p className="text-slate-700 dark:text-slate-400 font-medium text-sm mt-0.5">
            {hasPage('orders') ? 'Create GST price estimates and convert them into confirmed orders.' : 'Create GST price estimates and turn the approved ones into invoices.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canManage && (
            <button type="button"
              onClick={() => setShowCreateModal(true)}
              className="btn bg-crm-amber hover:bg-crm-amber-hover text-black font-bold text-xs gap-1.5 shadow-glow-amber"
            >
              <Plus size={15} /> Create Quotation
            </button>
          )}

          <button type="button" onClick={fetchQuotations} className="btn-ghost text-xs gap-1" title="Refresh">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* ─── CONTROLS & FILTER ─────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex flex-wrap items-center gap-3 flex-1 max-w-xl min-w-0">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              className="input pl-9 text-xs"
              placeholder="Search quote number, client name, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-950 dark:hover:text-white"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#141722] p-1 rounded-xl border border-slate-200 dark:border-[#2A3042] max-w-full overflow-x-auto">
            {['all', 'draft', 'sent', 'approved', 'rejected'].map((st) => (
              <button type="button"
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-all ${
                  statusFilter === st
                    ? 'bg-crm-amber text-black font-bold shadow-glow-amber'
                    : 'text-slate-700 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 font-bold'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {(search || statusFilter !== 'all') && (
            <button type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
              }}
              className="btn-ghost text-xs text-crm-coral hover:bg-crm-coral/10 border border-crm-coral/30 px-2.5 py-1.5 flex items-center gap-1 font-semibold"
              title="Reset all filters"
            >
              <X size={13} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* ─── SHARED DATATABLE ──────────────────────────────────────────────── */}
      {(() => {
        const quotationColumns: ColumnDef<any>[] = [
          {
            id: 'quote',
            header: 'Quote # & Date',
            width: '18%',
            minWidth: '150px',
            priority: 'p1',
            disableHiding: true,
            isSticky: 'left',
            sortable: true,
            sortAccessor: (q) => q.quoteNumber,
            cell: (q) => (
              <div className="flex flex-col">
                <button type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedQuote(q);
                  }}
                  className="font-mono text-xs font-bold text-amber-600 dark:text-crm-amber hover:underline text-left inline-flex items-center gap-1 whitespace-nowrap"
                  title={`Open quotation ${q.quoteNumber}`}
                >
                  <Eye className="w-3 h-3" />
                  <span className="whitespace-nowrap">{q.quoteNumber}</span>
                </button>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono pl-4 whitespace-nowrap">
                  {format(new Date(q.createdAt), 'dd MMM yyyy')}
                </span>
              </div>
            ),
          },
          {
            id: 'client',
            header: 'Client',
            grow: true,
            width: '40%',
            minWidth: '180px',
            priority: 'p1',
            sortable: true,
            sortAccessor: (q) => q.customerName || q.lead?.customerName || '',
            cell: (q) => {
              const clientName = q.customerName || q.lead?.customerName || q.contact?.name || 'Unassigned';
              const clientEmail = q.customerEmail || q.lead?.customerEmail || q.contact?.email;
              const clientPhone = q.customerPhone || q.lead?.customerPhone || q.contact?.phone || '—';
              const cid = q.customerId || q.lead?.companyId || q.lead?.company?.id;

              return (
                <div className="flex flex-col min-w-0">
                  <button type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (cid) {
                        setAccountCustomerId(cid);
                        setAccountCustomerName(clientName);
                      }
                    }}
                    className={`text-left font-bold text-xs truncate ${
                      cid ? 'text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer' : 'text-slate-900 dark:text-white'
                    }`}
                    title={clientName}
                  >
                    {clientName}
                  </button>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                    <span className="font-mono shrink-0">{clientPhone}</span>
                    {clientEmail && (
                      <>
                        <span>•</span>
                        <span className="truncate max-w-[140px]" title={clientEmail}>
                          {clientEmail}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              );
            },
          },
          {
            id: 'items',
            header: 'Items',
            width: '12%',
            minWidth: '100px',
            priority: 'p2',
            sortable: true,
            sortAccessor: (q) => q.lines?.length || 0,
            cell: (q) => {
              const count = q.lines?.length || 0;
              if (count === 0) {
                return (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-300 dark:border-amber-700">
                    No item lines
                  </span>
                );
              }
              return (
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {count} {count === 1 ? 'item' : 'items'}
                </span>
              );
            },
          },
          {
            id: 'total',
            header: 'Total',
            width: '18%',
            minWidth: '130px',
            priority: 'p1',
            align: 'right',
            isMoney: true,
            sortable: true,
            sortAccessor: (q) => Number(q.totalAmount || 0),
            cell: (q) => (
              <div className="flex flex-col items-end">
                <span className="text-xs font-mono font-bold text-amber-700 dark:text-crm-amber whitespace-nowrap">
                  ₹{Number(q.totalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Sub: ₹{Number(q.subtotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            ),
          },
          {
            id: 'status',
            header: 'Status',
            width: '12%',
            minWidth: '95px',
            priority: 'p1',
            cell: (q) => {
              const currentStatus = (q.status || 'draft').toLowerCase();
              const normalizedStatus = currentStatus === 'accepted' ? 'approved' : currentStatus;
              const isConverted = normalizedStatus === 'converted' || Boolean(q.order || q.invoice);

              const statusObj = QUOTATION_STATUSES.find((s) => s.value === normalizedStatus) || QUOTATION_STATUSES[0];

              if (!canManage || isConverted) {
                return (
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border shadow-sm whitespace-nowrap ${isConverted ? 'bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-400 border-purple-300 dark:border-purple-500/30' : statusObj.color}`}>
                    {isConverted ? 'Converted' : statusObj.label}
                  </span>
                );
              }
              const isUpdating = updatingStatusId === q.id;

              return (
                <div className="relative inline-flex items-center" onClick={(e) => e.stopPropagation()}>
                  <select
                    value={normalizedStatus}
                    disabled={isUpdating}
                    onChange={(e) => handleStatusChange(q.id, e.target.value)}
                    className={`appearance-none cursor-pointer pl-2.5 pr-6 py-0.5 rounded-full text-[11px] font-bold border transition-all outline-none focus:ring-2 focus:ring-crm-blue/30 disabled:opacity-60 shadow-sm ${statusObj.color}`}
                    title="Click to change quotation status"
                  >
                    {QUOTATION_STATUSES.filter((st) => st.value !== 'converted').map((st) => (
                      <option
                        key={st.value}
                        value={st.value}
                        className="bg-white dark:bg-[#181B26] text-slate-900 dark:text-white font-semibold py-1"
                      >
                        {st.label}
                      </option>
                    ))}
                  </select>
                  <div className="absolute right-2 pointer-events-none flex items-center">
                    {isUpdating ? (
                      <RefreshCw size={10} className="animate-spin text-current opacity-80" />
                    ) : (
                      <ChevronDown size={10} className="opacity-70" />
                    )}
                  </div>
                </div>
              );
            },
          },
          {
            id: 'createdBy',
            header: 'Created By',
            width: '12%',
            minWidth: '110px',
            priority: 'p2',
            cell: (q) => {
              const creatorName = q.createdBy?.name || 'System';
              const initial = (creatorName || 'S')[0].toUpperCase();
              return (
                <div className="flex items-center gap-1.5 min-w-0" title={creatorName}>
                  <div className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[10px] flex items-center justify-center shrink-0">
                    {initial}
                  </div>
                  <span className="text-xs text-slate-700 dark:text-slate-300 font-medium truncate">
                    {creatorName}
                  </span>
                </div>
              );
            },
          },
          {
            id: 'actions',
            header: 'Actions',
            width: '10%',
            minWidth: '95px',
            priority: 'p1',
            align: 'right',
            disableHiding: true,
            isSticky: 'right',
            cell: (q) => {
              const isApproved = (q.status || '').toLowerCase() === 'approved';
              return (
                <div className="flex items-center justify-end gap-1">
                  <button type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedQuote(q);
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    title="Open quotation"
                    aria-label={`Open quotation ${q.quoteNumber}`}
                  >
                    <Eye size={13} />
                  </button>
                  <button type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePrintQuote(q);
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    title="Print Quotation PDF"
                  >
                    <Printer size={13} />
                  </button>

                  {canManage && isApproved && !q.order && !q.invoice && hasPage('orders') && (
                    <button type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleConvertToOrder(q.id);
                      }}
                      className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                      title="Convert to Confirmed Order"
                    >
                      <ShoppingCart size={13} />
                    </button>
                  )}

                  {canInvoice && isApproved && !q.order && !q.invoice && (
                    <button type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMakeInvoice(q);
                      }}
                      className="p-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white transition-colors"
                      title="Make invoice"
                      aria-label={`Make invoice for ${q.quoteNumber}`}
                    >
                      <Receipt size={13} />
                    </button>
                  )}

                  {canManage && (q.status || '').toLowerCase() === 'draft' && !q.order && (
                    <button type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteDraftQuote(q.id, q.quoteNumber);
                      }}
                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
                      title="Delete Draft Quotation"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}

                  <button type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedQuoteId(expandedQuoteId === q.id ? null : q.id);
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    title="Related documents"
                  >
                    <ChevronRight size={13} className={expandedQuoteId === q.id ? 'rotate-90' : ''} />
                  </button>
                </div>
              );
            },
          },
        ];

        const renderQuotationCard = (q: any) => {
          const isApproved = (q.status || '').toLowerCase() === 'approved';
          return (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#181B26] p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="font-mono text-xs font-bold text-amber-600 dark:text-crm-amber">
                    {q.quoteNumber}
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {format(new Date(q.createdAt), 'dd MMM yyyy')}
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-amber-700 dark:text-crm-amber">
                  ₹{Number(q.totalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
                <span className="font-medium text-slate-900 dark:text-white truncate">
                  {q.customerName || q.lead?.customerName || 'Unassigned'}
                </span>
                <span className="text-[11px] text-slate-500 font-mono">
                  {q.lines?.length || 0} {q.lines?.length === 1 ? 'item' : 'items'}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                {(() => {
                  const currentStatus = (q.status || 'draft').toLowerCase();
                  const normalizedStatus = currentStatus === 'accepted' ? 'approved' : currentStatus;
                  const isConverted = normalizedStatus === 'converted' || Boolean(q.order || q.invoice);
                  const statusObj = QUOTATION_STATUSES.find((s) => s.value === (isConverted ? 'converted' : normalizedStatus)) || QUOTATION_STATUSES[0];
                  return (
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border shadow-xs ${statusObj.color}`}>
                      {statusObj.label}
                    </span>
                  );
                })()}
                <div className="flex items-center gap-1.5">
                  <button type="button"
                    onClick={() => setSelectedQuote(q)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    title="Open quotation"
                  >
                    <Eye size={13} />
                  </button>
                  <button type="button"
                    onClick={() => handlePrintQuote(q)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    title="Print"
                  >
                    <Printer size={13} />
                  </button>
                  {canInvoice && isApproved && !q.order && !q.invoice && (
                    <button type="button" onClick={() => handleMakeInvoice(q)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white">
                      <Receipt size={13} /> Make invoice
                    </button>
                  )}
                  {canManage && isApproved && !q.order && !q.invoice && hasPage('orders') && (
                    <button type="button"
                      onClick={() => handleConvertToOrder(q.id)}
                      className="p-1.5 rounded-lg bg-emerald-600 text-white"
                      title="Convert to Order"
                    >
                      <ShoppingCart size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        };

        return (
          <>
            <DataTable
              pageKey="quotations"
              data={quotations}
              columns={quotationColumns}
              loading={loading}
              error={error}
              onRetry={fetchQuotations}
              userId={user?.id}
              emptyTitle="No quotations found"
              emptySubtitle="No quotations match your current search or status filter."
              cardRenderer={renderQuotationCard}
            />

            {/* Related Documents Drawer/Panel */}
            {/* BUG-24: fixed side panel (always in view, not at the bottom of a long list), and re-keyed on
                status/updatedAt so it reloads after the quotation is approved/converted */}
            {expandedQuoteId && (
              <div
                className="fixed right-4 top-24 z-40 w-[min(560px,calc(100vw-2rem))] max-h-[70vh] overflow-y-auto p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#181B26] shadow-2xl"
                role="dialog"
                aria-label="Related documents"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
                  <span className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                    Related Documents for {quotations.find((q) => q.id === expandedQuoteId)?.quoteNumber}
                  </span>
                  <button type="button"
                    onClick={() => setExpandedQuoteId(null)}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs flex items-center gap-1 font-semibold"
                  >
                    <X size={13} /> Close
                  </button>
                </div>
                {(() => {
                  const eq: any = quotations.find((q) => q.id === expandedQuoteId);
                  return (
                    <RelatedDocumentsPanel
                      key={`${expandedQuoteId}-${eq?.status || ''}-${eq?.updatedAt || ''}`}
                      type="quotation"
                      id={expandedQuoteId}
                    />
                  );
                })()}
              </div>
            )}
          </>
        );
      })()}

      {selectedQuote && (() => {
        const q = quotations.find((x) => x.id === selectedQuote.id) || selectedQuote;
        const st = (q.status || 'draft').toLowerCase();
        const isConverted = st === 'converted' || Boolean(q.order || q.invoice);
        const statusObj = QUOTATION_STATUSES.find((s) => s.value === (isConverted ? 'converted' : st === 'accepted' ? 'approved' : st)) || QUOTATION_STATUSES[0];
        const open = st === 'approved' && !q.order && !q.invoice;
        const actions = [
          ...(canInvoice && open ? [{ label: 'Make invoice', icon: <Receipt size={14} />, primary: true, onClick: () => { setSelectedQuote(null); handleMakeInvoice(q); } }] : []),
          ...(canManage && open && hasPage('orders') ? [{ label: 'Convert to order', icon: <ShoppingCart size={14} />, primary: true, title: 'Make a confirmed order from this quotation', onClick: () => { setSelectedQuote(null); void handleConvertToOrder(q.id); } }] : []),
        ];
        return (
          <QuotationViewModal
            quote={q}
            sheetHtml={buildQuoteHtml(q)}
            statusLabel={statusObj.label}
            statusClass={statusObj.color}
            onPrint={() => handlePrintQuote(q)}
            actions={actions}
            onClose={() => setSelectedQuote(null)}
          />
        );
      })()}

      {invoicePrefill && (
        <CreateDocumentModal
          isOpen
          prefill={invoicePrefill}
          onClose={() => setInvoicePrefill(null)}
          onCreated={(doc: any) => {
            setInAppPopup({ show: true, type: 'success', title: 'Invoice made', message: `${doc?.invoiceNumber || 'The invoice'} was made from the quotation. You find it on the Invoices page.` });
            void fetchQuotations();
          }}
        />
      )}

      {/* ─── MODAL: Create Quotation (Shared component) ───────────────────── */}
      <CreateQuotationModal
        isOpen={showCreateModal}
        leadId={searchParams.get('leadId') || undefined}
        onClose={() => {
          setShowCreateModal(false);
          // Fix 2026-12-03: drop lead prefill params once the form is closed
          if (searchParams.has('leadId') || searchParams.has('name')) {
            const next = new URLSearchParams(searchParams);
            next.delete('leadId');
            next.delete('name');
            setSearchParams(next, { replace: true });
          }
        }}
        onSuccess={() => {
          fetchQuotations();
        }}
      />


      {/* ─── IN-APP NOTIFICATION & CONFIRMATION MODAL ───────────────────────── */}
      <AnimatePresence>
        {inAppPopup.show && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden p-6 text-center space-y-4"
            >
              <div className="flex justify-center">
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                    inAppPopup.type === 'success'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : inAppPopup.type === 'confirm'
                      ? 'bg-crm-amber/15 text-crm-amber border border-crm-amber/30'
                      : 'bg-red-500/15 text-crm-coral border border-red-500/30'
                  }`}
                >
                  {inAppPopup.type === 'success' ? (
                    <CheckCircle2 size={32} />
                  ) : inAppPopup.type === 'confirm' ? (
                    <ShoppingCart size={28} />
                  ) : (
                    <X size={32} />
                  )}
                </div>
              </div>

              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-white">{inAppPopup.title}</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">{inAppPopup.message}</p>
              </div>

              <div className="flex items-center justify-center gap-2 pt-2">
                {inAppPopup.type === 'confirm' ? (
                  <>
                    <button type="button"
                      onClick={() => setInAppPopup({ ...inAppPopup, show: false })}
                      className="btn-ghost text-xs px-4"
                    >
                      Cancel
                    </button>
                    <button type="button"
                      onClick={() => {
                        const cb = inAppPopup.onConfirm;
                        setInAppPopup({ ...inAppPopup, show: false });
                        if (cb) cb();
                      }}
                      className="btn bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-5 shadow-glow-emerald"
                    >
                      Yes, Convert to Order
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setInAppPopup({ ...inAppPopup, show: false })}
                    className={`btn text-xs font-bold px-7 py-2.5 rounded-xl shadow-md transition-all ${
                      inAppPopup.type === 'success'
                        ? 'bg-crm-amber hover:bg-crm-amber-hover text-black shadow-glow-amber'
                        : 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-500/20'
                    }`}
                  >
                    Got It
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Customer Account View Modal */}
      {accountCustomerId && (
        <CustomerAccountModal
          customerId={accountCustomerId}
          customerName={accountCustomerName || undefined}
          onClose={() => {
            setAccountCustomerId(null);
            setAccountCustomerName(null);
          }}
        />
      )}
    </div>
  );
}
