/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { ProjectSelect } from '../projects/ProjectSelect';
import { PROJECTS_ON } from '../../utils/business';
import React, { useState, useEffect } from 'react';
import { FileText, Plus, Trash2, AlertCircle, AlertTriangle, Check, ShieldAlert } from 'lucide-react';
import { quotationsApi, inventoryApi, leadsApi } from '../../services/api';
import { TypeSelect } from '../common/TypeSelect';
import { useRemembered } from '../../hooks/useRemembered';
import CustomerSelectWithModal, { CustomerData } from '../common/CustomerSelectWithModal';
import { Sku, Quotation, Lead } from '../../types';
import { AccessibleModal } from '../common/AccessibleModal';
import { FormField } from '../common/FormField';
import {
  PhoneField,
  StateCityField,
  ProductField,
  QuantityField,
  MoneyField,
  SelectedProductPayload,
} from '../common/forms';
import {
  calculateDocumentTotals,
  formatIndianCurrency,
  validateEmail,
  validatePersonOrCompanyName,
  sanitizeText,
  toPlainText,
} from '@crm/shared-validation';
import { useAuth } from '../../contexts/AuthContext';

export interface CreateQuotationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (quotation: Quotation, action?: 'close' | 'add_another') => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  /** When opened from a lead: the form loads the lead and prefills customer details. */
  leadId?: string;
}

export interface QuoteLineItem {
  skuId?: string;
  skuCode?: string;
  name: string;
  description?: string;
  hsnCode?: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  taxRate?: number;
  isCustom?: boolean;
  /** BUG-15: catalog price at selection — the rate is locked only when this is > 0 */
  catalogPrice?: number;
}

/** Catalog items with a real price keep that price; ₹0 catalog items let the user enter a rate. */
const isRateLocked = (l: QuoteLineItem) => Boolean(l.skuId) && (Number(l.catalogPrice) || 0) > 0;

const DEFAULT_LINE: QuoteLineItem = {
  skuId: '',
  skuCode: '',
  name: '',
  description: '',
  hsnCode: '',
  unit: 'NOS',
  quantity: 1,
  unitPrice: 0,
  discount: 0,
  taxRate: 18,
  isCustom: false,
};

export const CreateQuotationModal: React.FC<CreateQuotationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  triggerRef,
  leadId,
}) => {
  const { user } = useAuth();
  // Fix 2026-12-03: bumping this key remounts all fields so their internal text (phone, product) is cleared too
  const [formKey, setFormKey] = useState(0);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [deliveryState, setDeliveryState] = useState('Karnataka');
  const [deliveryCity, setDeliveryCity] = useState('Bengaluru');
  const [projectId, setProjectId] = useState('');
  const [taxRate, setTaxRate] = useState<number>(18);
  const remembered = useRemembered(isOpen);
  const [terms, setTerms] = useState(
    'Payment: 50% advance along with Purchase Order, 50% against delivery.\nValidity: 30 days from quotation date.'
  );
  const [lines, setLines] = useState<QuoteLineItem[]>([{ ...DEFAULT_LINE }]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  const resetForm = () => {
    setCustomerId(null);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setCompanyName('');
    setDeliveryState('Karnataka');
    setDeliveryCity('Bengaluru');
    setProjectId('');
    setTaxRate(18);
    setTerms(
      'Payment: 50% advance along with Purchase Order, 50% against delivery.\nValidity: 30 days from quotation date.'
    );
    setLines([{ ...DEFAULT_LINE }]);
    setErrors({});
    setTouched({});
    setFormKey((k) => k + 1);
  };

  useEffect(() => {
    if (isOpen) {
      resetForm();
    }
  }, [isOpen]);

  /**
   * Put the lead's requested product into the first line (only while that line is still empty).
   * A catalog SKU with the same name brings its code, HSN, GST rate and price; otherwise the line is a
   * custom item priced at the lead's estimated value divided by its quantity.
   */
  const prefillLineFromLead = async (lead: Lead, isCancelled: () => boolean) => {
    const productName = (lead.productName || '').trim();
    if (!productName) return;
    const quantity = Number(lead.quantity) > 0 ? Number(lead.quantity) : 1;
    const estimate = Number(lead.estimatedValue) || 0;
    const estimatedRate = estimate > 0 ? Math.round((estimate / quantity) * 100) / 100 : 0;

    let sku: Sku | undefined;
    try {
      const res = await inventoryApi.getSkus();
      const list: Sku[] = Array.isArray(res.data) ? res.data : res.data?.items || [];
      const wanted = productName.toLowerCase();
      sku = list.find((s) => (s.name || '').trim().toLowerCase() === wanted);
    } catch {
      /* catalog unavailable: fall back to a custom line */
    }
    if (isCancelled()) return;

    const catalogPrice = sku ? Number(sku.unitPrice) || 0 : 0;
    const line: QuoteLineItem = {
      ...DEFAULT_LINE,
      skuId: sku?.id || '',
      skuCode: sku?.skuCode || '',
      name: sku?.name || productName,
      hsnCode: sku?.hsnCode || '',
      unit: lead.unit || sku?.packageType || 'NOS',
      quantity,
      unitPrice: catalogPrice > 0 ? catalogPrice : estimatedRate,
      taxRate: sku?.taxRate ?? 18,
      isCustom: !sku,
      catalogPrice,
    };
    setLines((prev) => {
      const untouched = prev.length === 1 && !prev[0].name.trim() && !(Number(prev[0].unitPrice) > 0);
      return untouched ? [line] : prev;
    });
    setFormKey((k) => k + 1);
  };

  // Fix 2026-12-03: prefill from the lead (previously the lead's details were only put in the URL and never used)
  useEffect(() => {
    if (!isOpen || !leadId) return;
    let cancelled = false;
    leadsApi
      .get(leadId)
      .then((res) => {
        if (cancelled) return;
        const lead: Lead = res.data?.data || res.data;
        if (!lead) return;
        if (lead.companyId) setCustomerId(lead.companyId);
        setCustomerName(lead.customerName || '');
        setCustomerPhone(lead.customerPhone || '');
        setCustomerEmail(lead.customerEmail || '');
        setCompanyName(lead.companyName || lead.company?.name || '');
        if (lead.state) setDeliveryState(lead.state);
        if (lead.city) setDeliveryCity(lead.city);
        setFormKey((k) => k + 1);
        prefillLineFromLead(lead, () => cancelled);
      })
      .catch(() => {
        /* lead not found or no access: leave the form empty */
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, leadId]);

  const isDirty = Boolean(
    customerName.trim() ||
    customerPhone.trim() ||
    customerEmail.trim() ||
    companyName.trim() ||
    lines.some((l) => l.name.trim() || l.unitPrice > 0)
  );

  // Calculate live totals
  const calcTotals = calculateDocumentTotals(
    lines.map((l) => ({
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discount,
    })),
    taxRate
  );

  const handleProductSelect = (index: number, payload: SelectedProductPayload) => {
    setLines((prev) => {
      const copy = [...prev];
      copy[index] = {
        ...copy[index],
        skuId: payload.skuId,
        skuCode: payload.skuCode,
        name: payload.name,
        unit: payload.unit || copy[index].unit || 'NOS',
        unitPrice: payload.unitPrice ?? copy[index].unitPrice,
        hsnCode: payload.hsnCode,
        taxRate: payload.taxRate ?? taxRate,
        isCustom: payload.isCustom ?? false,
        catalogPrice: payload.skuId ? Number(payload.unitPrice) || 0 : 0,
      };
      return copy;
    });

    if (errors[`line_${index}_name`]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[`line_${index}_name`];
        return next;
      });
    }
  };

  const handleLineQtyChange = (index: number, qty: number) => {
    setLines((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], quantity: qty };
      return copy;
    });
  };

  const handleLineRateChange = (index: number, rate: number) => {
    const line = lines[index];
    if (isRateLocked(line)) {
      setErrors((prev) => ({
        ...prev,
        [`line_${index}_rate`]: 'Rate is locked to catalog price.',
      }));
      return;
    }

    setErrors((prev) => {
      const next = { ...prev };
      delete next[`line_${index}_rate`];
      return next;
    });

    setLines((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], unitPrice: rate };
      return copy;
    });
  };

  const handleLineUnitChange = (index: number, unitVal: string) => {
    setLines((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], unit: unitVal };
      return copy;
    });
  };

  const addLine = () => {
    setLines((prev) => [...prev, { ...DEFAULT_LINE }]);
  };

  const removeLine = (index: number) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, i) => i !== index));
  };

  const validateAll = (): boolean => {
    const nextErrors: Record<string, string> = {};

    if (!customerId) {
      nextErrors.customerId = 'Customer account is required. Please select an existing customer or click "+ New Customer" to register one.';
    }

    const nameRes = validatePersonOrCompanyName(customerName);
    if (!nameRes.valid) {
      nextErrors.customerName = nameRes.error || 'Customer / client name is required.';
    }

    const cleanPhone = customerPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      nextErrors.customerPhone = 'Enter a 10-digit mobile number.';
    }

    if (customerEmail.trim()) {
      const emailRes = validateEmail(customerEmail, false);
      if (!emailRes.valid) nextErrors.customerEmail = emailRes.error || 'Invalid email';
    }

    lines.forEach((l, idx) => {
      if (!l.name.trim()) {
        nextErrors[`line_${idx}_name`] = 'Product is required';
      }
      if (l.quantity <= 0) {
        nextErrors[`line_${idx}_qty`] = 'Quantity must be > 0';
      }
      if (l.name.trim() && !(Number(l.unitPrice) > 0)) {
        nextErrors[`line_${idx}_rate`] = 'Enter a rate greater than ₹0 for this item.';
      }
    });
    if (Object.keys(nextErrors).length > 0) {
      nextErrors.form = 'Please fix the fields marked in red below.';
    }

    setErrors(nextErrors);
    setTouched({
      customerId: true,
      customerName: true,
      customerPhone: true,
      customerEmail: true,
    });

    if (import.meta.env.DEV) {
      console.log('[CreateQuotationModal] validateAll errors:', nextErrors, { lines, customerId, customerName, customerPhone });
    }

    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent, action: 'close' | 'add_another') => {
    e.preventDefault();
    if (!validateAll()) return;

    try {
      setSubmitting(true);
      const payload: any = {
        leadId: leadId || undefined,
        projectId: projectId || undefined,
        customerId: customerId || undefined,
        customerName: sanitizeText(customerName),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim() || undefined,
        companyName: sanitizeText(companyName) || undefined,
        shippingAddress: `${deliveryCity}, ${deliveryState}`,
        taxRate,
        terms: sanitizeText(terms),
        lines: lines.map((l) => ({
          skuId: l.skuId || undefined,
          name: sanitizeText(l.name),
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          unit: l.unit || 'NOS',
          discount: l.discount || 0,
          hsnCode: l.hsnCode || undefined,
        })),
      };

      const res = await quotationsApi.create(payload);
      const created = res.data;

      if (action === 'add_another') {
        resetForm();
        if (onSuccess) onSuccess(created, 'add_another');
      } else {
        onClose();
        if (onSuccess) onSuccess(created, 'close');
      }
    } catch (err: any) {
      if (import.meta.env.DEV) {
        console.error('[CreateQuotationModal] Submit error:', err);
      }
      const data = err?.response?.data;
      // BUG-15: map the backend's per-field errors onto the form so the fields really get highlighted
      const fe: Array<{ field: string; message: string }> = Array.isArray(data?.fieldErrors)
        ? data.fieldErrors
        : data?.fieldErrors && typeof data.fieldErrors === 'object'
          ? Object.entries(data.fieldErrors).map(([field, message]) => ({ field, message: String(message) }))
          : [];
      if (fe.length > 0) {
        const mapped: Record<string, string> = {};
        fe.forEach(({ field, message }) => {
          const m = /^lines\.(\d+)\.(\w+)/.exec(field || '');
          if (m) {
            const key = m[2] === 'unitPrice' ? 'rate' : m[2] === 'quantity' ? 'qty' : 'name';
            mapped[`line_${m[1]}_${key}`] = message;
          } else if (field) {
            mapped[field] = message;
          }
        });
        setTouched((prev) => ({ ...prev, customerId: true, customerName: true, customerPhone: true, customerEmail: true }));
        setErrors((prev) => ({
          ...prev,
          ...mapped,
          form: `${toPlainText(typeof data?.message === 'string' ? data.message : 'Please correct the highlighted fields.')} ${fe.map((f) => f.message).join(' ')}`.trim(),
        }));
      } else if (Array.isArray(data?.message)) {
        setErrors((prev) => ({ ...prev, form: data.message.join(', ') }));
      } else if (data?.message) {
        setErrors((prev) => ({ ...prev, form: toPlainText(data.message) }));
      } else {
        setErrors((prev) => ({
          ...prev,
          form: toPlainText(err?.message || 'Failed to generate quotation.'),
        }));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccessibleModal
      isOpen={isOpen}
      onClose={onClose}
      title="Create New Quotation"
      subtitle="Generate an official client estimate with catalog products and live GST calculations"
      icon={<FileText size={20} />}
      isDirty={isDirty}
      triggerRef={triggerRef}
      maxWidth="max-w-4xl"
    >
      <form key={formKey} onSubmit={(e) => handleSubmit(e, 'close')} className="p-4 sm:p-6 space-y-4 text-left" noValidate autoComplete="off" data-lpignore="true">
        {errors.form && (
          <div data-testid="quotation-error-banner" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>{toPlainText(errors.form)}</span>
            </div>
            <button
              type="button"
              data-testid="btn-retry-quotation"
              onClick={(e) => handleSubmit(e as any, 'close')}
              className="px-2.5 py-1 text-[11px] font-semibold bg-red-100 hover:bg-red-200 dark:bg-red-900/50 dark:hover:bg-red-900 text-red-700 dark:text-red-300 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Customer Account Selection (Required) */}
        <CustomerSelectWithModal
          selectedCustomerId={customerId}
          onSelectCustomer={(c: CustomerData) => {
            // Fix 2026-12-03: contact name = account's contact person (not the company name);
            // a name typed by the user or filled from the lead is kept. Phone/email from a
            // previously selected account are not carried over.
            const keptName = customerName.trim() && customerName.trim() !== companyName.trim() ? customerName : '';
            const hadAccount = Boolean(customerId);
            setCustomerId(c.id);
            setCustomerName(c.contactPerson?.trim() || keptName || c.name);
            setCustomerPhone(c.phone || (hadAccount ? '' : customerPhone));
            setCustomerEmail(c.email || (hadAccount ? '' : customerEmail));
            if (c.state) setDeliveryState(c.state);
            if (c.city) setDeliveryCity(c.city);
            setCompanyName(c.name);
            if (c.terms) setTerms(c.terms); // what was agreed in the last quotation
            setFormKey((k) => k + 1);
            setErrors((prev) => {
              const next = { ...prev };
              delete next.customerId;
              delete next.customerName;
              delete next.customerPhone;
              return next;
            });
          }}
          required={true}
          label="Customer Account"
          error={touched.customerId ? errors.customerId : null}
        />

        {/* Client Name & Mobile Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField
            id="quoteCustomerName"
            label="Client / Customer Name"
            required
            value={customerName}
            onChange={(e) => {
              setCustomerName(e.target.value);
              if (touched.customerName) {
                const res = validatePersonOrCompanyName(e.target.value);
                setErrors((prev) => ({ ...prev, customerName: res.valid ? '' : res.error || '' }));
              }
            }}
            onBlur={() => {
              if (!customerName.trim()) return; // named when it is saved; a red line now would move the button someone is clicking
              setTouched((prev) => ({ ...prev, customerName: true }));
              const res = validatePersonOrCompanyName(customerName);
              setErrors((prev) => ({ ...prev, customerName: res.valid ? '' : res.error || '' }));
            }}
            error={touched.customerName ? errors.customerName : null}
            placeholder="e.g. Rahul Sharma or Zenith Infra Ltd"
            maxLength={100}
          />

          <PhoneField
            id="quoteCustomerPhone"
            label="Mobile Number"
            required
            value={customerPhone}
            onChange={(e164) => setCustomerPhone(e164)}
            error={touched.customerPhone ? errors.customerPhone : null}
            placeholder="10-digit mobile number"
          />
        </div>

        {/* Company & Email Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField
            id="quoteCompanyName"
            label="Company / Organization"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="e.g. Zenith Infra Ltd"
            maxLength={100}
          />

          <FormField
            id="quoteCustomerEmail"
            label="Email Address"
            type="email"
            inputMode="email"
            value={customerEmail}
            onChange={(e) => setCustomerEmail(e.target.value)}
            error={errors.customerEmail}
            placeholder="client@company.com"
            maxLength={254}
          />
        </div>

        {/* Delivery Location via Shared StateCityField */}
        <StateCityField
          stateValue={deliveryState}
          cityValue={deliveryCity}
          onStateChange={(st) => setDeliveryState(st)}
          onCityChange={(ct) => setDeliveryCity(ct)}
          stateLabel="Delivery State"
          cityLabel="Delivery City / Location"
        />

        {PROJECTS_ON && <div>
          <label htmlFor="quoteProject" className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Project (optional)</label>
          <ProjectSelect id="quoteProject" value={projectId} onChange={setProjectId} emptyLabel={leadId ? 'Same as the lead' : 'No project'} className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 outline-none focus:border-crm-blue dark:border-[#2A3042] dark:bg-[#1E2230] dark:text-white" />
        </div>}

        {/* GST Rate */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField
            id="quoteGstRate"
            label="Default GST Rate (%)"
            as="select"
            value={taxRate}
            onChange={(e) => setTaxRate(Number(e.target.value) || 18)}
            options={[
              { label: '18% GST (Standard Equipment)', value: 18 },
              { label: '12% GST', value: 12 },
              { label: '28% GST', value: 28 },
              { label: '5% GST', value: 5 },
              { label: '0% (Exempt)', value: 0 },
            ]}
          />

          <div className="flex items-end pb-1.5">
            <span className="text-xs text-slate-500 font-medium">
              Tax Region: {deliveryState === 'Karnataka' ? `Intra-State (CGST ${taxRate / 2}% + SGST ${taxRate / 2}%)` : `Inter-State (IGST ${taxRate}%)`}
            </span>
          </div>
        </div>

        {/* Line Items Builder with Shared ProductField & QuantityField */}
        <div className="pt-2">
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Quotation Line Items <span className="text-red-500">*</span>
            </label>
            <button
              type="button"
              onClick={addLine}
              className="btn-ghost text-xs text-crm-amber hover:bg-crm-amber/10 gap-1 font-semibold cursor-pointer"
            >
              <Plus size={13} /> Add Product Row
            </button>
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="p-3 bg-slate-50 dark:bg-[#141722] rounded-xl border border-slate-200 dark:border-[#2A3042] space-y-2.5"
              >
                {/* All start at the top: a note under one box must not push that box up */}
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-start">
                  {/* Product Field */}
                  <div className="col-span-2 sm:col-span-4">
                    <ProductField
                      value={line.name}
                      selectedSkuCode={line.skuCode}
                      onChange={(p) => handleProductSelect(idx, p)}
                      error={errors[`line_${idx}_name`]}
                      placeholder="Select SKU catalog or type custom..."
                    />
                  </div>

                  {/* Quantity Field */}
                  <div className="sm:col-span-2">
                    <QuantityField
                      label="Quantity"
                      value={line.quantity}
                      onChange={(q) => handleLineQtyChange(idx, q)}
                      min={1}
                      max={100000}
                    />
                  </div>

                  {/* Unit Field */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 select-none mb-1.5">
                      Unit
                    </label>
                    <input
                      type="text"
                      list="quotation-units"
                      data-testid={`line-unit-${idx}`}
                      value={line.unit}
                      onChange={(e) => handleLineUnitChange(idx, e.target.value.toUpperCase())}
                      placeholder="NOS"
                      maxLength={20}
                      className="h-10 text-center font-bold text-xs w-full bg-white dark:bg-[#1E2230] text-slate-900 dark:text-white border border-slate-300 dark:border-[#2A3042] rounded-xl focus:border-crm-blue outline-none transition-all"
                    />
                  </div>

                  {/* Rate Field */}
                  <div className="sm:col-span-2">
                    <MoneyField
                      label={`Rate (${line.unit || 'NOS'})`}
                      value={line.unitPrice}
                      onChange={(r) => handleLineRateChange(idx, r)}
                      disabled={isRateLocked(line)}
                      helperText={isRateLocked(line) ? 'Catalog price' : line.skuId ? 'No catalog price — enter rate' : undefined}
                      error={errors[`line_${idx}_rate`]}
                    />
                  </div>

                  {/* Row Total & Delete */}
                  <div className="sm:col-span-2">
                    <span className="mb-1.5 block text-right text-xs font-semibold text-slate-700 dark:text-slate-300">Total</span>
                    <div className="flex h-10 items-center justify-end gap-1">
                    <div className="text-right font-mono font-bold text-xs text-crm-amber">
                      {formatIndianCurrency(calcTotals.lineTotals[idx] || 0)}
                    </div>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLine(idx)}
                        className="text-slate-400 hover:text-red-500 p-1.5 transition cursor-pointer"
                        title="Remove Line Item"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    </div>
                  </div>
                </div>

                {errors[`line_${idx}_rate`] && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1 font-medium">
                    <ShieldAlert size={12} />
                    <span>{errors[`line_${idx}_rate`]}</span>
                  </p>
                )}
              </div>
            ))}
          </div>

          <datalist id="quotation-units">
            <option value="NOS" />
            <option value="MTR" />
            <option value="KG" />
            <option value="SET" />
            <option value="HOUR" />
            <option value="SQFT" />
            <option value="BOX" />
            <option value="PKT" />
          </datalist>
        </div>

        {/* Live Quotation Summary Box */}
        <div className="bg-slate-50 dark:bg-[#141722] p-4 rounded-xl border border-slate-200 dark:border-[#2A3042] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="space-y-1 text-xs text-slate-500">
            <p>Subtotal: <strong className="text-slate-900 dark:text-white font-mono">{formatIndianCurrency(calcTotals.taxableSubtotal)}</strong></p>
            <p>Total GST ({taxRate}%): <strong className="text-slate-900 dark:text-white font-mono">{formatIndianCurrency(calcTotals.gstAmount)}</strong></p>
          </div>
          <div className="text-right">
            <span className="text-xs text-slate-500 font-medium">Total Quotation Value:</span>
            <p className="text-xl font-black font-mono text-crm-amber">
              {formatIndianCurrency(calcTotals.grandTotal)}
            </p>
          </div>
        </div>

        {/* Commercial Terms & Conditions */}
        <FormField
          id="quoteTerms"
          label="Commercial Terms & Conditions"
          as="textarea"
          value={terms}
          onChange={(e) => setTerms(e.target.value)}
          rows={2}
          maxLength={500}
        />
        {remembered.terms.length > 0 && (
          <TypeSelect label="Terms used before" placeholder="Use terms from an earlier quotation..." className="input w-full text-xs" options={remembered.terms.map((t) => ({ value: t, label: t }))} value="" onChange={(t) => t && setTerms(t)} />
        )}

        {/* Modal Actions */}
        <div className="sticky bottom-0 bg-white dark:bg-[#181B26] p-4 -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 border-t border-slate-200 dark:border-[#2A3042] flex flex-col-reverse sm:flex-row items-center justify-between gap-3 z-10 shadow-xs">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto btn-ghost text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              disabled={submitting}
              onClick={(e) => handleSubmit(e, 'add_another')}
              className="w-full sm:w-auto btn-outline text-xs px-3 py-2 font-semibold disabled:opacity-50 cursor-pointer"
            >
              Save & Add Another
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto btn-primary text-xs px-4 py-2 font-bold shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Generating Quote...</span>
                </>
              ) : (
                <>
                  <Check size={14} />
                  <span>Generate Quotation</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </AccessibleModal>
  );
};

export default CreateQuotationModal;
