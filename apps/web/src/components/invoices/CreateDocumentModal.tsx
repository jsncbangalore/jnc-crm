import { NumberBox } from '../common/NumberBox';
import { askConfirm } from '../common/ConfirmDialog';
import { ProjectSelect } from '../projects/ProjectSelect';
import { PROJECTS_ON } from '../../utils/business';
import React, { useState, useEffect, useRef } from 'react';
import { GstinInput } from '../common/GstinInput';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, Plus, Trash2, FileText, Truck, FileSpreadsheet, ShieldAlert, ShieldCheck,
  Building2, User, Phone, Mail, MapPin, Hash, DollarSign, Calculator,
  Calendar, Check, Sparkles, AlertCircle, AlertTriangle, Loader2
} from 'lucide-react';
import { DocumentType, Invoice } from '../../types';
import { invoicesApi, inventoryApi, companiesApi, paymentsApi, bankAccountsApi, notificationsApi } from '../../services/api';
import { withStockConfirm } from '../inventory/inventoryUi';
import CustomerSelectWithModal, { CustomerData } from '../common/CustomerSelectWithModal';
import { numberToIndianWords } from './InvoiceModal';
import { validateLutStatus } from '../../utils/lut-validator';
import { validateGstin, cleanGstin, toPlainText } from '@crm/shared-validation';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { useAuth } from '../../contexts/AuthContext';
import FullCalendarPicker from '../common/FullCalendarPicker';
import FormFeedback from '../common/FormFeedback';
import { PhoneField, QuantityField } from '../common/forms';

import indiaStatesCities from '../../data/indiaStatesCities.json';
import { TypeSelect } from '../common/TypeSelect';
import { CustomerNameBox } from '../common/CustomerNameBox';
import { useRemembered } from '../../hooks/useRemembered';

const firstLine = (text: string) => text.split('\n')[0];
const STANDARD_UNITS = ['Nos', 'Kg', 'Mtr', 'Set', 'Box', 'Ltr', 'Hrs', 'Sqft', 'Pair'];
const INDIAN_STATES_FOR_GST: string[] = Object.keys(indiaStatesCities as Record<string, string[]>);

const stripLeadingZeroes = (val: string | number): string => {
  if (typeof val === 'number') return String(val);
  if (!val) return '';
  const trimmed = String(val).trim();
  if (/^0+(\d.*)$/.test(trimmed)) {
    return trimmed.replace(/^0+(?=\d)/, '');
  }
  return trimmed;
};

const PAYMENT_TERMS_OPTIONS = [
  'Due on Receipt / Immediate',
  'NET 15',
  'NET 30',
  'NET 45',
  'NET 60',
  '100% Advance',
  '50% Advance & 50% Against Dispatch',
  'Against Delivery / COD',
];

export const calculateDueDateFromTerms = (terms: string, docDate: string): string => {
  if (!docDate || !terms) return '';
  const dateObj = new Date(docDate);
  if (isNaN(dateObj.getTime())) return '';
  const cleanTerms = terms.trim().toLowerCase();
  let daysToAdd: number | null = null;
  if (cleanTerms.includes('immediate') || cleanTerms.includes('due on receipt') || cleanTerms.includes('cod') || cleanTerms.includes('against delivery')) {
    daysToAdd = 0;
  } else if (cleanTerms.includes('15')) {
    daysToAdd = 15;
  } else if (cleanTerms.includes('30')) {
    daysToAdd = 30;
  } else if (cleanTerms.includes('45')) {
    daysToAdd = 45;
  } else if (cleanTerms.includes('60')) {
    daysToAdd = 60;
  } else if (cleanTerms.includes('90')) {
    daysToAdd = 90;
  }
  if (daysToAdd === null) return '';
  const due = new Date(dateObj.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
  return due.toISOString().split('T')[0];
};

/** Starting values for a new document made from a sales order (e.g. from Create Shipment) or for a project. */
export interface DocumentPrefill {
  docType: DocumentType;
  /** Made from a saved document (the Convert page) */
  convertFromId?: string;
  convertFromNumber?: string;
  /** Paid on the proforma; the server takes it over */
  paid?: number;
  /** The document that already took these goods out of stock */
  stockTakenBy?: string;
  /** It was the converted document itself, so this one never takes them */
  stockDone?: boolean;
  referenceNo?: string;
  poDate?: string | null;
  paymentTerms?: string | null;
  lutBondNo?: string | null;
  lutValidity?: string | null;
  advancePercent?: number | null;
  deliverySchedule?: string | null;
  orderId?: string;
  quotationId?: string;
  projectId?: string;
  customerId?: string | null;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerGstin?: string;
  customerState?: string;
  billingAddress?: string;
  deliveryAddress?: string;
  buyerOrderNo?: string;
  notes?: string;
  lines: Array<{ skuId?: string | null; description: string; hsnCode?: string | null; unit?: string; quantity: number; unitPrice: number; taxRate: number; sourceKey?: string }>;
}

interface CreateDocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** savedSkuIds: the inventory items on the lines that were saved. */
  onCreated: (newDoc: any, savedSkuIds?: string[]) => void;
  editInvoice?: Invoice | null;
  prefill?: DocumentPrefill | null;
}

/** The items without their screen ids, to see whether someone changed them */
const linesKey = (lines: FormLineItem[]) => JSON.stringify(lines.map(({ id: _id, ...l }) => ({ ...l, skuId: l.skuId || null, quantity: String(l.quantity), unitPrice: String(l.unitPrice) })));

interface FormLineItem {
  id: string;
  skuId?: string;
  description: string;
  hsnCode: string;
  unit: string;
  quantity: number | string;
  unitPrice: number | string;
  taxRate: number;
  /** The item of the converted document this line takes from */
  sourceKey?: string;
}

const COMMON_HSN = [
  { code: '85312000', label: '85312000 - Fire Alarm & Detection Panels / Indicators' },
  { code: '85311020', label: '85311020 - Smoke Detectors & Heat Sensors' },
  { code: '85319000', label: '85319000 - Call Points & Sounders / Flashers' },
  { code: '85219090', label: '85219090 - Video Recording Equipment / NVRs' },
  { code: '83014090', label: '83014090 - Enterprise Storage & Access Hardware' },
  { code: '85184000', label: '85184000 - Public Address Systems & Amplifiers' },
  { code: '85447090', label: '85447090 - Optical Fiber Cables & Patch Cords' },
  { code: '9965',     label: '9965 - Transportation & Freight Charges' },
  { code: '9987',     label: '9987 - Installation, Testing & Commissioning Services' },
];

export default function CreateDocumentModal({ isOpen, onClose, onCreated, editInvoice, prefill }: CreateDocumentModalProps) {
  const { hasPage } = useAllowedPages();
  const { user } = useAuth();
  const isAdmin = Boolean(user && ['platform_super_admin', 'platform_admin', 'administrator', 'tenant_admin', 'admin'].includes((user.role || '').toLowerCase()));
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const [adminNotifiedMsg, setAdminNotifiedMsg] = useState<string | null>(null);
  const [docType, setDocType] = useState<DocumentType>('tax_invoice');
  const [loadingNumber, setLoadingNumber] = useState(false);
  /** null = the usual choice for this kind of document */
  const [moveStockChoice, setMoveStockChoice] = useState<boolean | null>(null);
  const [isManualNumber, setIsManualNumber] = useState(false);
  // Read inside fetchNextNumber: a slow auto-number reply must never overwrite a number typed with Manual Override.
  const isManualNumberRef = useRef(false);
  isManualNumberRef.current = isManualNumber;
  // Only the latest auto-number request may set the field (switching document type quickly starts several).
  const numberRequestRef = useRef(0);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [skus, setSkus] = useState<any[]>([]);
  const [companyProfile, setCompanyProfile] = useState<any>(null);
  const [missingCompanyFields, setMissingCompanyFields] = useState<string[]>([]);

  useEffect(() => {
    if (isOpen) {
      invoicesApi
        .getCompanyProfileCompleteness({ isSez: docType === 'sez_invoice', docType })
        .then((res) => {
          if (res?.data?.missing && Array.isArray(res.data.missing)) {
            setMissingCompanyFields(res.data.missing);
          } else {
            setMissingCompanyFields([]);
          }
        })
        .catch((err) => console.warn('Failed to load profile completeness:', err));

      invoicesApi
        .getCompanyProfile()
        .then((res) => setCompanyProfile(res.data))
        .catch((err) => console.warn('Failed to load company profile for document check:', err));
    }
  }, [isOpen, docType]);

  // Form State
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [dueDate, setDueDate] = useState('');
  const [poDate, setPoDate] = useState('');
  const [buyerOrderNo, setBuyerOrderNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [projectId, setProjectId] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('Due on Receipt / Immediate');
  const [isCustomPaymentTerms, setIsCustomPaymentTerms] = useState(false);
  const paymentTermsInputRef = useRef<HTMLInputElement>(null);
  // advance % the edited document was saved with; its terms are only re-worded once the user changes it
  const loadedAdvanceRef = useRef<number | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'unpaid' | 'paid' | 'partial'>('unpaid');
  const [deliverySchedule, setDeliverySchedule] = useState('');

  // Advance Application & Record Payment Now State
  const [customerAdvance, setCustomerAdvance] = useState<number>(0);
  const [applyAdvance, setApplyAdvance] = useState<boolean>(false);
  const [recordPaymentNow, setRecordPaymentNow] = useState<boolean>(false);
  const [payNowAmount, setPayNowAmount] = useState<string>('');
  const [payNowMode, setPayNowMode] = useState<string>('Cash');
  const [payNowRef, setPayNowRef] = useState<string>('');
  const [payNowBankId, setPayNowBankId] = useState<string>('');
  const [bankAccountsList, setBankAccountsList] = useState<any[]>([]);

  // SEZ LUT State
  const [lutBondNo, setLutBondNo] = useState('');
  const [lutValidity, setLutValidity] = useState('');
  const [lutAcknowledged, setLutAcknowledged] = useState(false);
  const [sezTaxTreatment, setSezTaxTreatment] = useState<'lut' | 'igst'>('lut');

  // Large Amount Guard State (> Rs. 10,00,000)
  const [showLargeAmountPrompt, setShowLargeAmountPrompt] = useState(false);
  const [largeAmountConfirmed, setLargeAmountConfirmed] = useState(false);

  // Customer State
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const customerGstinInputRef = useRef<HTMLDivElement>(null);
  const [customerState, setCustomerState] = useState('Karnataka');
  const [billingAddress, setBillingAddress] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');

  // Proforma State
  const [advancePercent, setAdvancePercent] = useState<number>(50);

  // Tax Invoice Advance Deduction State
  const [advanceAdjusted, setAdvanceAdjusted] = useState<number>(0);
  const [advanceRef, setAdvanceRef] = useState<string>('');

  const [notes, setNotes] = useState('');

  // Line items state (Clean & empty by default)
  const [lines, setLines] = useState<FormLineItem[]>([
    {
      id: '1',
      description: '',
      hsnCode: '',
      unit: '',
      quantity: 1, // Fix 2026-12-03: was '' (shown as 1 but counted as 0)
      unitPrice: '',
      taxRate: 18,
    },
  ]);

  const loadedLinesRef = useRef('');
  const remembered = useRemembered(isOpen);

  // Load next number or populate existing invoice
  useEffect(() => {
    if (isOpen) {
      fetchSkus();
      // Start clean every time: an error or payment choice from the last document must not carry over
      setFormError(null);
      setFieldErrors({});
      setShowLargeAmountPrompt(false);
      setLargeAmountConfirmed(false);
      setIsManualNumber(false);
      isManualNumberRef.current = false;
      setSezTaxTreatment('lut');
      setLutAcknowledged(false);
      setApplyAdvance(false);
      setRecordPaymentNow(false);
      setPayNowAmount('');
      setPayNowMode('Cash');
      setPayNowRef('');
      setPayNowBankId('');
      if (editInvoice) {
        setDocType(editInvoice.docType || 'tax_invoice');
        setInvoiceNumber(editInvoice.invoiceNumber || '');
        setInvoiceDate(editInvoice.invoiceDate ? new Date(editInvoice.invoiceDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
        setDueDate(editInvoice.dueDate ? new Date(editInvoice.dueDate).toISOString().split('T')[0] : '');
        setPoDate(editInvoice.poDate ? new Date(editInvoice.poDate).toISOString().split('T')[0] : '');
        setBuyerOrderNo(editInvoice.buyerOrderNo || '');
        setReferenceNo(editInvoice.referenceNo || '');
        setProjectId(editInvoice.projectId || '');
        const terms = editInvoice.paymentTerms || '';
        setPaymentTerms(terms);
        setIsCustomPaymentTerms(!!terms && !PAYMENT_TERMS_OPTIONS.includes(terms));
        setPaymentStatus((editInvoice.paymentStatus as any) || 'unpaid');
        setDeliverySchedule(editInvoice.deliverySchedule || '');
        setLutBondNo(editInvoice.lutBondNo || '');
        setLutValidity(editInvoice.lutValidity || '');
        setCustomerId((editInvoice as any).customerId || (editInvoice as any).companyId || null);
        setCustomerName(editInvoice.customerName || '');
        setCustomerPhone(editInvoice.customerPhone || '');
        setCustomerEmail(editInvoice.customerEmail || '');
        setCustomerGstin(editInvoice.customerGstin || '');
        setCustomerState(editInvoice.customerState || 'Karnataka');
        setBillingAddress(editInvoice.billingAddress || '');
        setDeliveryAddress(editInvoice.deliveryAddress || editInvoice.billingAddress || '');
        setAdvancePercent(editInvoice.advancePercent ?? 50);
        loadedAdvanceRef.current = Number(editInvoice.advancePercent ?? 50);
        setAdvanceAdjusted(editInvoice.advanceAdjusted || 0);
        setAdvanceRef(editInvoice.transactionRef || '');
        setNotes(editInvoice.notes || '');
        if (editInvoice.lines && editInvoice.lines.length > 0) {
          const loaded: FormLineItem[] = editInvoice.lines.map((l: any, idx: number) => ({
            id: l.id || String(idx + 1),
            skuId: l.skuId,
            description: l.description || '',
            hsnCode: l.hsnCode || '',
            unit: l.unit || '',
            quantity: l.quantity !== undefined ? l.quantity : '',
            unitPrice: l.unitPrice !== undefined ? l.unitPrice : '',
            taxRate: l.taxRate !== undefined ? Number(l.taxRate) : 18,
          }));
          loadedLinesRef.current = linesKey(loaded);
          setLines(loaded);
        }
      } else {
        setProjectId('');
        if (prefill) setDocType(prefill.docType);
        fetchNextNumber(prefill ? prefill.docType : docType);
        setLutBondNo('');
        setLutValidity('');
        setInvoiceDate(new Date().toISOString().split('T')[0]);
        setDueDate('');
        setPoDate('');
        setBuyerOrderNo('');
        setReferenceNo('');
        setPaymentTerms('Due on Receipt / Immediate');
        setIsCustomPaymentTerms(false);
        setPaymentStatus('unpaid');
        setDeliverySchedule('');
        setCustomerId(null);
        setCustomerName('');
        setCustomerPhone('');
        setCustomerEmail('');
        setCustomerGstin('');
        setCustomerState('Karnataka');
        setBillingAddress('');
        setDeliveryAddress('');
        setAdvancePercent(50);
        setAdvanceAdjusted(0);
        setAdvanceRef('');
        setNotes('');
        setMoveStockChoice(null);
        setLines([
          {
            id: '1',
            description: '',
            hsnCode: '',
            unit: 'Nos',
            quantity: 1, // Fix 2026-12-03: was '' (shown as 1 but counted as 0)
            unitPrice: '',
            taxRate: 18,
          },
        ]);
        if (prefill) {
          setCustomerId(prefill.customerId || null);
          if (prefill.projectId) setProjectId(prefill.projectId);
          setCustomerName(prefill.customerName || '');
          setCustomerPhone(prefill.customerPhone || '');
          setCustomerEmail(prefill.customerEmail || '');
          setCustomerGstin(prefill.customerGstin || '');
          if (prefill.customerState) setCustomerState(prefill.customerState);
          setBillingAddress(prefill.billingAddress || '');
          setDeliveryAddress(prefill.deliveryAddress || prefill.billingAddress || '');
          setBuyerOrderNo(prefill.buyerOrderNo || '');
          setNotes(prefill.notes || '');
          if (prefill.referenceNo) setReferenceNo(prefill.referenceNo);
          if (prefill.poDate) setPoDate(new Date(prefill.poDate).toISOString().split('T')[0]);
          if (prefill.lutBondNo) setLutBondNo(prefill.lutBondNo);
          if (prefill.lutValidity) setLutValidity(prefill.lutValidity);
          if (prefill.advancePercent) setAdvancePercent(prefill.advancePercent);
          if (prefill.deliverySchedule) setDeliverySchedule(prefill.deliverySchedule);
          if (prefill.paymentTerms) {
            setPaymentTerms(prefill.paymentTerms);
            setIsCustomPaymentTerms(!PAYMENT_TERMS_OPTIONS.includes(prefill.paymentTerms));
            const due = calculateDueDateFromTerms(prefill.paymentTerms, new Date().toISOString().split('T')[0]);
            if (due) setDueDate(due);
          }
          if (prefill.stockTakenBy) setMoveStockChoice(false);
          if (prefill.lines.length > 0) {
            setLines(
              prefill.lines.map((l, idx) => ({
                id: String(idx + 1),
                skuId: l.skuId || undefined,
                description: l.description,
                hsnCode: l.hsnCode || '',
                unit: l.unit || 'Nos',
                quantity: l.quantity,
                unitPrice: l.unitPrice,
                taxRate: l.taxRate,
                sourceKey: l.sourceKey,
              }))
            );
          }
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editInvoice, prefill]);

  useEffect(() => {
    if (isOpen) {
      bankAccountsApi.getAll()
        .then((res) => setBankAccountsList(res.data || []))
        .catch(() => {});
    }
  }, [isOpen]);

  // BUG-22: a proforma prints an advance/balance split, so its default terms must say the same thing
  // (it used to print "Due on Receipt" next to a 50/50 milestone). Only touches untouched default terms.
  useEffect(() => {
    if (isCustomPaymentTerms) return;
    if (editInvoice && (docType !== 'proforma_invoice' || Number(advancePercent) === loadedAdvanceRef.current)) return;
    const DEFAULT_TERMS = 'Due on Receipt / Immediate';
    const pct = Number(advancePercent) || 50;
    // Any other percentage gets matching words, so the printed terms never disagree with the advance split
    const proformaTerms = pct >= 100 ? '100% Advance' : pct === 50 ? '50% Advance & 50% Against Dispatch' : `${pct}% Advance & ${100 - pct}% Against Dispatch`;
    const isAutoTerms = (t: string) => t === '100% Advance' || /^\d+(\.\d+)?% Advance & \d+(\.\d+)?% Against Dispatch$/.test(t);
    if (docType === 'proforma_invoice') {
      if (paymentTerms === DEFAULT_TERMS || isAutoTerms(paymentTerms)) {
        setPaymentTerms(proformaTerms);
      }
    } else if (isAutoTerms(paymentTerms) && paymentTerms === proformaTerms) {
      setPaymentTerms(DEFAULT_TERMS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docType, advancePercent]);

  useEffect(() => {
    if (customerId) {
      paymentsApi.getCustomerAccountSummary(customerId)
        .then((res) => {
          const adv = res.data?.advanceAmount || res.data?.summary?.advanceAmount || 0;
          setCustomerAdvance(adv);
        })
        .catch(() => setCustomerAdvance(0));
    } else {
      setCustomerAdvance(0);
      setApplyAdvance(false);
    }
  }, [customerId]);

  const fetchNextNumber = async (type: DocumentType) => {
    if (editInvoice) return;
    const requestId = ++numberRequestRef.current;
    try {
      setLoadingNumber(true);
      const { data } = await invoicesApi.getNextNumber(type);
      if (data?.number && requestId === numberRequestRef.current && !isManualNumberRef.current) {
        setInvoiceNumber(data.number);
      }
    } catch (err) {
      console.error('Failed to get sequential number', err);
    } finally {
      if (requestId === numberRequestRef.current) setLoadingNumber(false);
    }
  };

  const fetchSkus = async () => {
    try {
      const { data } = await inventoryApi.getSkus();
      setSkus(data.items || data || []);
    } catch (err) {
      console.error('Failed to load SKUs', err);
    }
  };

  // Add new blank line
  const handleAddLine = () => {
    setLines([
      ...lines,
      {
        id: String(Date.now()),
        description: '',
        hsnCode: '',
        unit: 'Nos',
        quantity: 1, // Fix 2026-12-03: was '' (shown as 1 but counted as 0)
        unitPrice: '',
        taxRate: docType === 'delivery_challan' ? 0 : 18,
      },
    ]);
  };

  // Remove Line
  const handleRemoveLine = (id: string) => {
    if (lines.length === 1) return;
    setLines(lines.filter((l) => l.id !== id));
  };

  // Update Line
  const handleUpdateLine = (id: string, field: keyof FormLineItem, val: any) => {
    setLines(
      lines.map((l) => {
        if (l.id !== id) return l;
        const updated = { ...l, [field]: val };
        return updated;
      })
    );
  };

  // Select SKU preset
  const handleSelectSku = (id: string, skuId: string) => {
    // An item that was typed on an earlier invoice
    const own = skuId.startsWith('own:') ? remembered.items[Number(skuId.slice(4))] : undefined;
    if (own) {
      return setLines((prev) =>
        prev.map((l) => (l.id === id ? { ...l, sourceKey: undefined, skuId: undefined, description: own.description, hsnCode: own.hsnCode, unit: own.unit, unitPrice: own.unitPrice || '', taxRate: isDC ? l.taxRate : own.taxRate } : l)),
      );
    }
    const sku = skus.find((s) => s.id === skuId);
    if (!sku) return setLines(lines.map((l) => (l.id === id ? { ...l, skuId: undefined } : l)));
    setLines(
      lines.map((l) => {
        if (l.id !== id) return l;
        return {
          ...l,
          sourceKey: undefined, // another item than the one it was made from
          skuId: sku.id,
          description: sku.name,
          hsnCode: sku.hsnCode || '',
          unit: sku.unit || l.unit,
          unitPrice: sku.unitPrice ? sku.unitPrice : '',
          taxRate: sku.taxRate ?? 18,
        };
      })
    );
  };

  /** Everything known of a customer goes into the form. Nothing of the customer chosen before may stay behind. */
  const fillCustomer = (c: { id?: string | null; name: string; phone?: string; email?: string; gstin?: string; state?: string; address?: string; deliveryAddress?: string; paymentTerms?: string }) => {
    setCustomerId(c.id || null);
    setCustomerName(c.name || '');
    setCustomerPhone(c.phone || '');
    setCustomerEmail(c.email || '');
    setCustomerGstin(c.gstin || '');
    if (c.state) setCustomerState(c.state);
    setBillingAddress(c.address || '');
    setDeliveryAddress(c.deliveryAddress || c.address || '');
    if (c.paymentTerms && !isDC) {
      setPaymentTerms(c.paymentTerms);
      setIsCustomPaymentTerms(!PAYMENT_TERMS_OPTIONS.includes(c.paymentTerms));
      const computedDue = calculateDueDateFromTerms(c.paymentTerms, invoiceDate);
      if (computedDue) setDueDate(computedDue);
    }
  };

  // The item box shows the first line of the description, so both always say the same
  const handleItemText = (id: string, text: string) =>
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, skuId: undefined, description: [text, ...l.description.split('\n').slice(1)].join('\n') } : l)));

  // 100% Accurate GST calculation
  const isCreditNote = docType === 'credit_note';
  const isPO = docType === 'purchase_order';
  const isSEZ = docType === 'sez_invoice';
  const isDC = docType === 'delivery_challan';
  const isProforma = docType === 'proforma_invoice';
  // An order takes its own stock when it is dispatched. Without an order, this document can do it.
  const movesStock = !editInvoice && !prefill?.orderId && !prefill?.stockDone && (docType === 'tax_invoice' || isSEZ || isDC || isCreditNote);
  const hasStockLines = movesStock && lines.some((l) => l.skuId && !(skus.find((s) => s.id === l.skuId) as any)?.isService);
  const moveStock = hasStockLines && (moveStockChoice ?? (docType === 'tax_invoice' || isSEZ));
  // A credit note is tied to its invoice, so its items stay as they are. Every other document can be corrected.
  const itemsLocked = Boolean(editInvoice) && isCreditNote;
  const isIssuedEdit = Boolean(editInvoice) && !isProforma && !isDC && !isPO;
  const itemsTouched = !itemsLocked && (!isIssuedEdit || linesKey(lines) !== loadedLinesRef.current);
  const lutStatus = validateLutStatus(lutBondNo, lutValidity, invoiceDate);

  const isInterState =
    customerState?.toLowerCase() !== 'karnataka' &&
    customerState?.toLowerCase() !== 'ka' &&
    customerState?.toLowerCase() !== '29';

  const itemOptions = [
    ...skus.map((s) => ({ value: s.id, label: s.name, hint: s.skuCode })),
    ...remembered.items.map((i, n) => ({ value: `own:${n}`, label: i.name, hint: `Used before · ₹${i.unitPrice.toLocaleString('en-IN')}` })),
  ];
  const unitOptions = [...STANDARD_UNITS, ...remembered.units.filter((u) => u.length <= 10 && !STANDARD_UNITS.some((s) => s.toLowerCase() === u.toLowerCase()))].map((u) => ({ value: u, label: u }));

  let subtotal = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  // Fix 2026-12-03: per-rate taxable amounts so mixed GST rates are shown separately (not one "18%" line)
  const taxableByRate = new Map<number, number>();

  lines.forEach((l) => {
    const lineAmt = (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0);
    subtotal += lineAmt;

    if (!isDC) {
      const rate = Number(l.taxRate) || 0;
      taxableByRate.set(rate, (taxableByRate.get(rate) || 0) + lineAmt);
      if (isSEZ) {
        if (sezTaxTreatment === 'igst') {
          // SEZ with payment of IGST: always charge IGST directly, NEVER CGST+SGST
          totalIgst += (lineAmt * rate) / 100;
        }
        // if zero-rated under LUT, tax collected is 0
      } else if (isInterState) {
        totalIgst += (lineAmt * rate) / 100;
      } else {
        totalCgst += (lineAmt * (rate / 2)) / 100;
        totalSgst += (lineAmt * (rate / 2)) / 100;
      }
    }
  });

  subtotal = Number(subtotal.toFixed(2));
  totalCgst = Number(totalCgst.toFixed(2));
  totalSgst = Number(totalSgst.toFixed(2));
  totalIgst = Number(totalIgst.toFixed(2));

  const taxRows = Array.from(taxableByRate.entries())
    .filter(([rate, amt]) => rate > 0 && amt > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([rate, amt]) => ({ rate, tax: Number(((amt * rate) / 100).toFixed(2)) }));
  const fmtInr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const isZeroTax = isDC || (isSEZ && sezTaxTreatment === 'lut');
  const totalTax = isZeroTax ? 0 : Number((isInterState || isSEZ ? totalIgst : (totalCgst + totalSgst)).toFixed(2));
  // Matches the backend: document totals (except delivery challans) are rounded to the rupee
  const rawGrandTotal = isZeroTax ? subtotal : Number((subtotal + totalTax).toFixed(2));
  const grandTotal = isDC ? rawGrandTotal : Math.round(rawGrandTotal);
  const roundOffAmount = Number((grandTotal - rawGrandTotal).toFixed(2));
  const highValueThreshold = Number(companyProfile?.highValueThreshold) || 10000000;
  const appliedAdvanceAmount = applyAdvance ? Math.min(customerAdvance, grandTotal) : 0;
  const payNowVal = recordPaymentNow ? (Number(payNowAmount) || 0) : 0;
  const advanceAmount = isProforma ? Number(((grandTotal * (advancePercent || 50)) / 100).toFixed(2)) : 0;
  const totalSettled = editInvoice
    ? (paymentStatus === 'unpaid' ? 0 : Math.max(0, Number(((editInvoice.totalAmount || 0) - (editInvoice.balanceDue || 0)).toFixed(2))))
    : Number(((recordPaymentNow ? payNowVal : 0) + (applyAdvance ? appliedAdvanceAmount : 0) + (advanceAdjusted || 0)).toFixed(2));
  const balanceDue = editInvoice && itemsLocked
    ? Number(editInvoice.balanceDue || 0)
    : Math.max(0, Number((grandTotal - totalSettled).toFixed(2)));
  const derivedPaymentStatus: 'unpaid' | 'paid' | 'partial' = editInvoice
    ? paymentStatus // editing never changes payments, so show the real saved status
    : grandTotal > 0 && totalSettled >= (grandTotal - 0.01)
      ? 'paid'
      : totalSettled > 0.01
        ? 'partial'
        : 'unpaid';
  const amountWords = grandTotal > 0 ? numberToIndianWords(grandTotal) : '';
  const scrollAndFocusGstin = () => {
    setTimeout(() => {
      if (customerGstinInputRef.current) {
        customerGstinInputRef.current.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
        customerGstinInputRef.current.focus({ preventScroll: true });
      }
    }, 50);
  };

  const handleSubmit = async (e?: React.FormEvent, confirmedHigh = false) => {
    if (e) e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    if (import.meta.env.DEV) {
      console.log('[CreateDocumentModal] handleSubmit check:', {
        missingCompanyFields,
        invoiceNumber,
        invoiceDate,
        dueDate,
        poDate,
        customerName,
        customerGstin,
        lines,
      });
    }

    if (missingCompanyFields.length > 0) {
      setFormError(
        `Company GST / Bank setup is incomplete (Missing: ${missingCompanyFields.join(', ')}). ${
          hasPage('branding')
            ? 'Open Branding & GST Profile to fill in your company details.'
            : 'Click "Notify Administrator" below so your admin can complete Company Setup.'
        }`,
      );
      return;
    }

    if (!invoiceNumber.trim()) {
      setFormError('Please enter document number.');
      setFieldErrors({ invoiceNumber: 'Document number is required' });
      return;
    }
    if (!invoiceDate) {
      setFormError('Please select document date.');
      setFieldErrors({ invoiceDate: 'Document date is required' });
      return;
    }
    if (dueDate && invoiceDate && dueDate < invoiceDate) {
      setFormError('Due date cannot be earlier than invoice date.');
      setFieldErrors({ dueDate: 'Due date cannot be earlier than document date' });
      return;
    }
    if (!customerName.trim()) {
      setFormError('Please enter customer or company name.');
      setFieldErrors({ customerName: 'Customer name is required' });
      return;
    }
    if (customerGstin.trim()) {
      const gstinRes = validateGstin(customerGstin);
      if (!gstinRes.valid) {
        setFormError('Please fix the highlighted errors before saving');
        setFieldErrors({ customerGstin: gstinRes.error || 'Invalid GSTIN.' });
        scrollAndFocusGstin();
        return;
      }
    }

    const lineItemErrors: Record<string, string> = {};
    (itemsTouched ? lines : []).forEach((l, idx) => {
      if (!l.description.trim()) {
        lineItemErrors[`line_${idx}_desc`] = 'Description is required';
      }
      if (!isDC && (l.unitPrice === '' || Number(l.unitPrice) <= 0)) {
        lineItemErrors[`line_${idx}_rate`] = 'Rate must be positive with at most 2 decimal places';
      }
      if (l.quantity === '' || Number(l.quantity) <= 0) {
        lineItemErrors[`line_${idx}_qty`] = 'Quantity must be > 0';
      }
    });

    if (Object.keys(lineItemErrors).length > 0) {
      setFormError('Please correct the highlighted fields and try again.');
      setFieldErrors(lineItemErrors);
      return;
    }

    if (!isDC && (grandTotal <= 0)) {
      setFormError('Document total must be greater than zero.');
      setFieldErrors({ grandTotal: 'Total amount must be greater than zero' });
      return;
    }

    if (isSEZ && sezTaxTreatment === 'lut' && (lutStatus.isExpired || lutStatus.isExpiringSoon) && !lutAcknowledged) {
      setFormError(`LUT Compliance Acknowledgment Required: ${lutStatus.warningMessage}. Please check the confirmation box below.`);
      return;
    }

    // Payment validation: Advance + Pay Now cannot exceed invoice grand total
    const totalPaymentsReceived = (applyAdvance ? appliedAdvanceAmount : 0) + (recordPaymentNow ? payNowVal : 0);
    if (!isDC && grandTotal > 0 && totalPaymentsReceived > grandTotal) {
      setFormError(`Total payments (₹${totalPaymentsReceived.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) cannot exceed document total of ₹${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`);
      setFieldErrors({ payments: 'Total payments cannot exceed invoice total' });
      return;
    }

    // High Value Guard: If invoice > highValueThreshold, ask user to confirm before submit
    if (itemsTouched && grandTotal > highValueThreshold && !largeAmountConfirmed && !confirmedHigh) {
      setShowLargeAmountPrompt(true);
      return;
    }

    if (recordPaymentNow && payNowMode !== 'Cash' && !payNowRef.trim()) {
      setFormError(`Payment reference / UTR is required when recording ${payNowMode} payment.`);
      setFieldErrors({ payNowRef: 'Payment reference / UTR is required' });
      return;
    }

    let payload: any;
    try {
      setSubmitting(true);
      payload = {
        docType,
        convertFromId: !editInvoice && prefill ? prefill.convertFromId : undefined,
        orderId: !editInvoice && prefill ? prefill.orderId : undefined,
        quotationId: !editInvoice && prefill && ['tax_invoice', 'sez_invoice'].includes(docType) ? prefill.quotationId : undefined,
        invoiceNumber: invoiceNumber.trim(),
        isManualNumber: isManualNumber || undefined,
        invoiceDate,
        dueDate: dueDate || undefined,
        poDate: poDate || undefined,
        buyerOrderNo: buyerOrderNo.trim() || undefined,
        referenceNo: referenceNo.trim() || undefined,
        projectId: projectId || undefined,
        paymentTerms: paymentTerms.trim(),
        paymentStatus: derivedPaymentStatus,
        applyAdvance: isCreditNote ? false : applyAdvance,
        confirmedHighAmount: (confirmedHigh || largeAmountConfirmed) ? true : undefined,
        recordPaymentNow: (!isDC && !isCreditNote && recordPaymentNow) ? {
          amount: Number(payNowAmount) || grandTotal,
          paymentMethod: payNowMode,
          reference: payNowRef.trim() || undefined,
          bankAccountId: payNowMode === 'Cash' ? undefined : (payNowBankId || undefined),
        } : undefined,
        deliverySchedule: docType === 'purchase_order' ? deliverySchedule.trim() : undefined,
        customerId: customerId || undefined,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim() || '',
        customerEmail: customerEmail.trim() || undefined,
        customerGstin: customerGstin.trim() || undefined,
        customerState,
        billingAddress: billingAddress.trim() || `${customerState}, India`,
        deliveryAddress: deliveryAddress.trim() || billingAddress.trim() || `${customerState}, India`,
        lutBondNo: isSEZ && sezTaxTreatment === 'lut' ? lutBondNo : undefined,
        lutValidity: isSEZ && sezTaxTreatment === 'lut' ? lutValidity : undefined,
        lutAcknowledged: isSEZ && sezTaxTreatment === 'lut' ? lutAcknowledged : undefined,
        isSez: isSEZ,
        sezType: isSEZ ? sezTaxTreatment : undefined,
        advancePercent: isProforma ? advancePercent : undefined,
        advanceAdjusted: (!isProforma && !isDC && advanceAdjusted > 0) ? advanceAdjusted : undefined,
        balanceDue: (!isProforma && !isDC && advanceAdjusted > 0) ? balanceDue : undefined,
        transactionRef: (!isProforma && !isDC && advanceRef.trim()) ? advanceRef.trim() : undefined,
        notes: notes.trim() || undefined,
        lines: lines.map((l) => ({
          skuId: l.skuId,
          hsnCode: l.hsnCode,
          description: l.description,
          unit: l.unit.trim() || 'Nos',
          quantity: Number(l.quantity) || 1,
          unitPrice: Number(l.unitPrice) || 0,
          taxRate: isDC ? 0 : Number.isFinite(Number(l.taxRate)) ? Number(l.taxRate) : 18,
          isNilRated: !isDC && Number(l.taxRate) === 0 ? true : undefined,
          sourceKey: !editInvoice && prefill?.convertFromId ? l.sourceKey : undefined,
        })),
      };

      let data;
      if (editInvoice?.id) {
        // Only send what can be edited. Empty text is sent as '' so a field can also be cleared.
        const changes: any = {
          ...payload,
          dueDate,
          poDate,
          buyerOrderNo: buyerOrderNo.trim(),
          referenceNo: referenceNo.trim(),
          projectId: projectId !== (editInvoice.projectId || '') ? projectId : undefined,
          customerEmail: customerEmail.trim(),
          customerGstin: customerGstin.trim(),
          notes: notes.trim(),
        };
        for (const key of ['docType', 'isManualNumber', 'isSez', 'sezType', 'paymentStatus', 'applyAdvance', 'recordPaymentNow', 'advanceAdjusted', 'balanceDue', 'transactionRef']) {
          delete changes[key];
        }
        if (!itemsTouched) delete changes.lines;
        const res = await withStockConfirm((extra) => invoicesApi.update(editInvoice.id, { ...changes, ...extra }));
        if (!res) return;
        data = res.data;
      } else {
        const create = (again?: boolean) => withStockConfirm((extra) => invoicesApi.createDirect({ ...payload, moveStock: moveStock || undefined, ...(again ? { convertAgain: true } : {}), ...extra }));
        const res = await create().catch(async (err) => {
          if (err?.response?.data?.code !== 'ALREADY_CONVERTED') throw err;
          const yes = await askConfirm({ title: 'This was made already', text: `${toPlainText(err.response.data.message)}\n\nMake it anyway?`, yes: 'Make it anyway', danger: true });
          return yes ? create(true) : null;
        });
        if (!res) return; // not enough stock, and the administrator chose not to go on
        data = res.data;
      }
      onCreated(data, lines.map((l) => l.skuId).filter((x): x is string => !!x));
      onClose();
    } catch (err: any) {
      if (import.meta.env.DEV) {
        console.error('[InvoiceSave] Submit error:', {
          status: err?.response?.status,
          data: err?.response?.data,
          payload,
          error: err,
        });
      }
      const respData = err?.response?.data;
      const msg = toPlainText(respData?.message || err.message || 'Failed to process document');

      // If the error is company profile completeness, show ONCE in the amber banner without duplicate toast or form error box
      if (msg.toLowerCase().includes('company profile in settings is incomplete')) {
        const match = msg.match(/Missing:\s*([^.]+)/i);
        if (match && match[1]) {
          const fields = match[1].split(',').map((s) => s.trim()).filter(Boolean);
          if (fields.length > 0) {
            setMissingCompanyFields(fields);
          }
        }
        setFormError(null);
        return;
      }

      const fErrors = respData?.fieldErrors || {};
      const normalizedErrors: Record<string, string> = {};

      if (Array.isArray(fErrors)) {
        for (const item of fErrors) {
          if (item && item.field) {
            normalizedErrors[String(item.field)] = toPlainText(item.message || item);
          }
        }
      } else if (typeof fErrors === 'object' && fErrors !== null) {
        for (const [k, v] of Object.entries(fErrors)) {
          normalizedErrors[k] = toPlainText(v);
        }
      }

      if (Array.isArray(respData?.message)) {
        for (const m of respData.message) {
          const mStr = String(m);
          if (mStr.toLowerCase().includes('gstin')) {
            normalizedErrors.customerGstin = mStr;
          }
        }
      }

      if (normalizedErrors.customerGstin || (msg.toLowerCase().includes('gstin') && !msg.toLowerCase().includes('company profile'))) {
        const gstinError = normalizedErrors.customerGstin || msg;
        setFormError('Please fix the highlighted errors before saving');
        setFieldErrors((prev) => ({ ...prev, ...normalizedErrors, customerGstin: gstinError }));
        scrollAndFocusGstin();
        return;
      }

      setFormError(`Failed to ${editInvoice ? 'update' : 'create'} document: ${msg}`);
      setFieldErrors(normalizedErrors);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  // Rendered on the body: the page's spacing and z-order otherwise left a strip uncovered at the top
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl w-full max-w-4xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden my-auto"
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-[#2A3042] bg-slate-50 dark:bg-[#1E2230] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-crm-blue/20 text-crm-blue border border-blue-200 dark:border-crm-blue/30 flex items-center justify-center font-bold">
              <FileText size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                {editInvoice ? `Edit Official Document: ${editInvoice.invoiceNumber}` : prefill?.convertFromNumber ? `New document from ${prefill.convertFromNumber}` : 'Create Official GST / Dispatch Document'}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                100% Precise GST Calculations • Tax Invoices, SEZ (LUT), Proforma & Delivery Challans
              </p>
            </div>
          </div>
          <button aria-label="Close" type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* In-app Error Banner */}
        {formError && (
          <div className="mx-4 sm:mx-6 mt-4 p-3.5 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs flex flex-col gap-1.5 font-medium">
            <div className="flex items-center gap-2.5">
              <AlertCircle size={16} className="shrink-0 text-red-600 dark:text-red-400" />
              <span className="flex-1 font-bold">{toPlainText(formError)}</span>
              <button aria-label="Close"
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFieldErrors({});
                }}
                className="p-1 hover:bg-red-200/50 dark:hover:bg-red-500/20 rounded"
              >
                <X size={14} />
              </button>
            </div>
            {Object.keys(fieldErrors).length > 0 && (
              <ul className="list-disc list-inside pl-6 space-y-0.5 text-[11px] text-red-600 dark:text-red-300">
                {Object.entries(fieldErrors).map(([k, v]) => (
                  <li key={k}>{toPlainText(v)}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Missing Company Profile Banner - shown once before submit */}
        {missingCompanyFields.length > 0 && (
          <div
            role="alert"
            className="mx-4 sm:mx-6 mt-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs"
          >
            <div className="flex items-start sm:items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5 sm:mt-0" />
              <div>
                <span className="font-bold">Company profile is incomplete:</span>{' '}
                <span className="text-amber-800 dark:text-amber-300">
                  Missing {missingCompanyFields.join(', ')}.
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {hasPage('branding') ? (
                <button
                  type="button"
                  onClick={() => {
                    window.open('/settings/branding', '_blank');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs shadow-xs transition-all whitespace-nowrap cursor-pointer"
                >
                  Open Branding & GST Profile
                </button>
              ) : (
                <button
                  type="button"
                  disabled={notifyingAdmin}
                  onClick={async () => {
                    setNotifyingAdmin(true);
                    setAdminNotifiedMsg(null);
                    try {
                      const res = await notificationsApi.requestCompanySetup({
                        documentType: docType === 'tax_invoice' ? 'Tax Invoice' : docType,
                        missingFields: missingCompanyFields,
                      });
                      setAdminNotifiedMsg(res.data?.message || 'Administrator notified to complete Company Setup!');
                    } catch {
                      setAdminNotifiedMsg('Notification logged for your Company Administrator.');
                    } finally {
                      setNotifyingAdmin(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-xs shadow-xs transition-all whitespace-nowrap cursor-pointer"
                >
                  {notifyingAdmin ? 'Notifying Admin...' : 'Notify Administrator to Complete Setup'}
                </button>
              )}
              {adminNotifiedMsg && (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {adminNotifiedMsg}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Modal Body Container (Div container to prevent Chromium identity/license autofill hijacking) */}
        <div
          className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1 text-xs"
          data-lpignore="true"
          data-1p-ignore="true"
          data-form-type="other"
        >
          {/* 1. DOCUMENT TYPE SELECTOR */}
          <div>
            <label className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider mb-2 block">
              {editInvoice ? 'Step 1: Document Type (cannot be changed)' : 'Step 1: Select Document Type'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                {
                  id: 'tax_invoice',
                  title: 'Tax Invoice',
                  sub: 'Standard GST Invoice',
                  color: 'border-crm-blue text-crm-blue bg-blue-50 dark:bg-crm-blue/10',
                },
                {
                  id: 'sez_invoice',
                  title: 'SEZ / LUT (0%)',
                  sub: 'Export under LUT Bond',
                  color: 'border-purple-500 text-purple-700 dark:text-purple-400 bg-purple-50 dark:bg-purple-500/10',
                },
                {
                  id: 'proforma_invoice',
                  title: 'Proforma Invoice',
                  sub: 'Advance Milestone Quote',
                  color: 'border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10',
                },
                {
                  id: 'delivery_challan',
                  title: 'Delivery Challan',
                  sub: 'Material Dispatch Copy',
                  color: 'border-teal-500 text-teal-700 dark:text-crm-teal bg-teal-50 dark:bg-crm-teal/10',
                },
                {
                  id: 'credit_note',
                  title: 'Credit Note (CN)',
                  sub: 'GST Credit Note',
                  color: 'border-rose-500 text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10',
                },
                {
                  id: 'purchase_order',
                  title: 'Purchase Order (PO)',
                  sub: 'Vendor Procurement PO',
                  color: 'border-amber-500 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10',
                },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  disabled={Boolean(editInvoice || prefill?.convertFromId) && docType !== t.id}
                  onClick={() => {
                    if (editInvoice || prefill?.convertFromId) return;
                    setDocType(t.id as DocumentType);
                    setMoveStockChoice(null);
                    fetchNextNumber(t.id as DocumentType);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between disabled:opacity-40 disabled:cursor-not-allowed ${
                    docType === t.id
                      ? `${t.color} ring-1 ring-crm-blue/30 font-bold shadow-sm`
                      : 'border-slate-200 dark:border-[#2A3042] bg-slate-50 dark:bg-[#141722] text-slate-600 dark:text-slate-400 hover:border-slate-400 dark:hover:border-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold text-slate-950 dark:text-white block">{t.title}</span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-medium">{t.sub}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 2. DOCUMENT METADATA */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-[#2A3042] space-y-4 shadow-sm dark:shadow-none">
            <h4 className="text-xs font-bold text-teal-700 dark:text-crm-teal uppercase tracking-wider">
              Step 2: Document Numbers & Dates
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="label mb-0">
                    {isDC ? 'DC Number' : isCreditNote ? 'CN Number' : isPO ? 'PO Number' : 'Invoice Number'} *
                  </label>
                  {isAdmin && !editInvoice && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextManual = !isManualNumber;
                        isManualNumberRef.current = nextManual;
                        setIsManualNumber(nextManual);
                        // Back to auto: show the number the server will assign, not the typed one.
                        if (!nextManual) fetchNextNumber(docType);
                      }}
                      className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {isManualNumber ? 'Use Auto Number' : 'Manual Override'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    name="inv_seq_code"
                    autoComplete="one-time-code"
                    autoCorrect="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    required
                    readOnly={editInvoice ? !isAdmin : !isManualNumber}
                    className={`input text-xs font-mono ${
                      (editInvoice ? !isAdmin : !isManualNumber)
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 cursor-not-allowed'
                        : ''
                    } ${fieldErrors.invoiceNumber ? 'border-red-500' : ''}`}
                    placeholder={isDC ? 'e.g. DC-001' : isCreditNote ? 'e.g. CN-001' : isPO ? 'e.g. PO-001' : 'e.g. INV-001'}
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                  />
                  {!isManualNumber && !editInvoice && (
                    <span className="absolute right-2 top-2 text-[10px] font-medium text-slate-400 dark:text-slate-500 pointer-events-none">
                      (Auto-assigned)
                    </span>
                  )}
                </div>
                {fieldErrors.invoiceNumber && (
                  <p className="text-red-500 text-[11px] mt-1 font-semibold">{fieldErrors.invoiceNumber}</p>
                )}
              </div>

              <FullCalendarPicker
                label="Document Date"
                required
                name="doc_date"
                value={invoiceDate}
                onChange={(val) => {
                  setInvoiceDate(val);
                  if (paymentTerms) {
                    const computedDue = calculateDueDateFromTerms(paymentTerms, val);
                    if (computedDue) setDueDate(computedDue);
                  }
                }}
                placeholder="YYYY-MM-DD"
                minYear={1990}
                maxYear={3000}
                error={fieldErrors.invoiceDate}
              />

              {!isDC && (
                <div>
                  <label className="label font-bold flex items-center justify-between">
                    <span>Payment Status</span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                        derivedPaymentStatus === 'paid'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-green-500/15 dark:text-green-400 border-emerald-300 dark:border-green-500/30'
                          : derivedPaymentStatus === 'partial'
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400 border-amber-300 dark:border-amber-500/30'
                          : 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400 border-blue-300 dark:border-blue-500/30'
                      }`}
                    >
                      {derivedPaymentStatus}
                    </span>
                  </label>
                  <div className="input text-xs font-bold bg-slate-50 dark:bg-[#141722] text-slate-700 dark:text-slate-300 flex items-center justify-between pointer-events-none">
                    <span>
                      {derivedPaymentStatus === 'paid'
                        ? 'Paid (Fully Settled)'
                        : derivedPaymentStatus === 'partial'
                        ? `Partial (₹${totalSettled.toLocaleString('en-IN', { minimumFractionDigits: 2 })} Settled)`
                        : 'Unpaid (Pending)'}
                    </span>
                    <span className="text-[10px] font-normal text-slate-400">Automatic</span>
                  </div>
                </div>
              )}

              <div>
                <label className="label">
                  <span className="font-semibold">Payment Terms</span>
                </label>
                <select
                  name="paymentTerms"
                  aria-label="Payment Terms"
                  className="input text-xs font-semibold cursor-pointer w-full"
                  value={paymentTerms}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPaymentTerms(val);
                    const computedDue = calculateDueDateFromTerms(val, invoiceDate);
                    if (computedDue) setDueDate(computedDue);
                  }}
                >
                  <option value="">Select payment terms</option>
                  {paymentTerms && !PAYMENT_TERMS_OPTIONS.includes(paymentTerms) && (
                    <option value={paymentTerms}>{paymentTerms}</option>
                  )}
                  {PAYMENT_TERMS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <FullCalendarPicker
                label="Due Date (Optional)"
                name="doc_duedate"
                value={dueDate}
                onChange={(val) => setDueDate(val)}
                placeholder="Optional due date"
                minYear={1990}
                maxYear={3000}
                error={fieldErrors.dueDate}
              />

              <div>
                <label className="label">{isDC ? 'PO Order No.' : isCreditNote ? 'Buyer PO Ref' : isPO ? 'Internal Ref' : "Buyer's Order No. / PO"}</label>
                <input
                  type="text"
                  name="inv_order_ref"
                  autoComplete="one-time-code"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  className="input text-xs font-mono"
                  placeholder="e.g. PO-001"
                  value={buyerOrderNo}
                  onChange={(e) => setBuyerOrderNo(e.target.value)}
                />
              </div>

              <FullCalendarPicker
                label={isDC ? 'Order-Dated' : 'PO-Dated'}
                name="inv_podate"
                value={poDate}
                onChange={(val) => setPoDate(val)}
                placeholder="Optional PO date"
                minYear={1990}
                maxYear={3000}
                error={fieldErrors.poDate}
              />

              <div>
                <label className="label">{isCreditNote ? 'Original Invoice No. & Date *' : 'Reference No. & Date'}</label>
                <input
                  type="text"
                  name="inv_audit_ref"
                  autoComplete="one-time-code"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  className="input text-xs"
                  placeholder={isCreditNote ? 'e.g. INV-001 01-01-2026' : 'Optional internal ref'}
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  // the server refuses a new original invoice on a saved credit note, so lock the box here too
                  disabled={isCreditNote && Boolean(editInvoice)}
                  title={isCreditNote && editInvoice ? 'The original invoice of a saved credit note cannot be changed' : undefined}
                />
              </div>

              {PROJECTS_ON && <div>
                <label className="label" htmlFor="docProject">Project (optional)</label>
                <ProjectSelect id="docProject" value={projectId} onChange={setProjectId} emptyLabel={!editInvoice && prefill?.orderId ? 'Same as the order' : 'No project'} className="input text-xs" />
              </div>}

              {isPO && (
                <div className="sm:col-span-3">
                  <label className="label text-amber-700 dark:text-amber-400 font-bold">Delivery Schedule (PO Term 2) *</label>
                  <input
                    type="text"
                    required
                    className="input text-xs"
                    placeholder="Enter delivery schedule"
                    value={deliverySchedule}
                    onChange={(e) => setDeliverySchedule(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* SEZ Tax Treatment Selection & Compliance */}
            {isSEZ && (
              <div className="space-y-3 mt-2">
                <div className="p-3 rounded-xl bg-purple-50/60 dark:bg-purple-900/10 border border-purple-200 dark:border-purple-800/40 space-y-2">
                  <label className="text-xs font-bold text-purple-950 dark:text-purple-300 block">
                    SEZ Supply Tax Treatment (Statutory Selection):
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label
                      className={`p-3 rounded-lg border text-left cursor-pointer transition-all flex items-start gap-2.5 ${
                        sezTaxTreatment === 'lut'
                          ? 'border-purple-600 bg-white dark:bg-purple-950/40 text-purple-950 dark:text-purple-200 shadow-xs ring-1 ring-purple-500/20'
                          : 'border-purple-200 dark:border-purple-800/30 bg-purple-50/30 dark:bg-transparent text-slate-700 dark:text-slate-400'
                      }`}
                    >
                      <input
                        type="radio"
                        name="sezTaxOption"
                        checked={sezTaxTreatment === 'lut'}
                        onChange={() => setSezTaxTreatment('lut')}
                        className="mt-0.5 text-purple-600 focus:ring-purple-500"
                      />
                      <div className="space-y-0.5">
                        <span className="text-xs font-bold block">1. Zero-Rated under LUT / Bond (0% Billed)</span>
                        <span className="text-[10.5px] leading-tight block text-slate-500 dark:text-slate-400">
                          Supply under Letter of Undertaking without payment of IGST.
                        </span>
                      </div>
                    </label>

                    <label
                      className={`p-3 rounded-lg border text-left cursor-not-allowed opacity-50 transition-all flex items-start gap-2.5 ${
                        sezTaxTreatment === 'igst'
                          ? 'border-purple-600 bg-white dark:bg-purple-950/40 text-purple-950 dark:text-purple-200 shadow-xs ring-1 ring-purple-500/20'
                          : 'border-purple-200 dark:border-purple-800/30 bg-purple-50/30 dark:bg-transparent text-slate-700 dark:text-slate-400'
                      }`}
                    >
                      <input
                        type="radio"
                        name="sezTaxOption"
                        checked={sezTaxTreatment === 'igst'}
                        disabled
                        onChange={() => setSezTaxTreatment('igst')}
                        className="mt-0.5 text-purple-600 focus:ring-purple-500"
                      />
                      <div className="space-y-0.5">
                        <span className="text-xs font-bold block">2. Payment of Integrated Tax (IGST 18%)</span>
                        <span className="text-[10.5px] leading-tight block text-slate-500 dark:text-slate-400">
                          Not available yet.
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                {sezTaxTreatment === 'lut' ? (
                  <div className="p-3 rounded-lg bg-purple-50 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/30 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="label text-purple-900 dark:text-purple-300">LUT / Bond Number *</label>
                      <input
                        type="text"
                        required
                        className="input text-xs font-mono"
                        value={lutBondNo}
                        onChange={(e) => setLutBondNo(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label text-purple-900 dark:text-purple-300">LUT Validity Period *</label>
                      <input
                        type="text"
                        required
                        className="input text-xs"
                        value={lutValidity}
                        onChange={(e) => setLutValidity(e.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-purple-50/40 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-800/30 text-xs text-purple-900 dark:text-purple-300 flex items-center gap-2">
                    <ShieldCheck size={16} className="text-purple-600 shrink-0" />
                    <span>Under Section 16(3)(b) of the IGST Act, this invoice will be issued on payment of 18% Integrated Tax.</span>
                  </div>
                )}

                {/* Automated Expiry Warning Banner (for LUT) */}
                {sezTaxTreatment === 'lut' && (lutStatus.isExpired || lutStatus.isExpiringSoon) && (
                  <div className={`p-3.5 rounded-xl border ${lutStatus.isExpired ? 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-800 dark:text-red-400' : 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-400'} space-y-2`}>
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert size={18} className={`shrink-0 mt-0.5 ${lutStatus.isExpired ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`} />
                      <div className="space-y-1 text-xs">
                        <p className="font-bold text-slate-950 dark:text-white">
                          {lutStatus.isExpired ? 'Compliance Warning: LUT Bond Has Expired' : 'Notice: LUT Bond Expiring Soon'}
                        </p>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                          {lutStatus.warningMessage}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          Under Rule 96A of CGST Rules, zero-rated supply without payment of IGST requires an active Letter of Undertaking. If this bond has been renewed with the GST department, confirm below to proceed.
                        </p>
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10 cursor-pointer select-none text-xs text-slate-800 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={lutAcknowledged}
                        onChange={(e) => setLutAcknowledged(e.target.checked)}
                        className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-purple-600 focus:ring-purple-500/30 h-4 w-4"
                      />
                      <span className="font-bold text-slate-950 dark:text-white">
                        I confirm LUT renewal or CA authorization for issuing this SEZ invoice
                      </span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* Proforma Advance % */}
            {isProforma && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex items-center gap-3">
                <div className="flex-1">
                  <label className="label text-emerald-800 dark:text-emerald-300">Advance Payment Percentage (%)</label>
                  <NumberBox
                    whole min={1} max={100} fallback={50}
                    className="input text-xs w-32 font-bold"
                    value={advancePercent}
                    onChange={setAdvancePercent}
                  />
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400 block font-medium">Advance Payable:</span>
                  <span className="text-base font-bold text-emerald-700 dark:text-emerald-400 font-mono">
                    ₹{advanceAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* 3. CUSTOMER / VENDOR DETAILS */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-[#2A3042] space-y-4 shadow-sm dark:shadow-none">
            <h4 className="text-xs font-bold text-blue-700 dark:text-crm-blue-light uppercase tracking-wider">
              {isPO ? 'Step 3: Vendor & Delivery Details' : 'Step 3: Customer Billing & Delivery Info'}
            </h4>

            {!isPO && (
              <div className="mb-2">
                <CustomerSelectWithModal
                  selectedCustomerId={customerId}
                  onSelectCustomer={(c: CustomerData) => fillCustomer(c)}
                  required={false}
                  label="Select or Register Customer Master Account"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <CustomerNameBox
                  id="cust_company_name" required className="input w-full text-xs" labelClassName="label" maxLength={200}
                  label={isPO ? 'Vendor / Supplier Name' : 'Customer / Company Name'} placeholder={isPO ? 'Enter vendor / supplier name' : 'Enter customer or company name'}
                  value={customerName} onText={setCustomerName} people={isPO ? remembered.vendors : remembered.customers}
                  onPick={(c) => fillCustomer({ ...c, address: c.billingAddress })} error={fieldErrors.customerName}
                />
              </div>

              <div>
                <PhoneField
                  label="Customer Phone"
                  value={customerPhone}
                  onChange={(val) => setCustomerPhone(val)}
                  error={fieldErrors.customerPhone}
                  placeholder="Enter phone number"
                />
              </div>

              <div>
                <label className="label">Customer Email (For Invoice Dispatch)</label>
                <input
                  type="email"
                  name="cust_company_email"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  className="input text-xs font-mono"
                  placeholder="billing@company.com"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="label">
                  GST Number (GSTIN) <span className="text-[10px] text-slate-400 font-normal">(Optional for unregistered / B2C)</span>
                </label>
                <GstinInput
                  ref={customerGstinInputRef}
                  id="customerGstinInput"
                  label="GST Number (GSTIN)"
                  className={`input text-xs font-mono uppercase ${
                    fieldErrors.customerGstin ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''
                  }`}
                  invalid={Boolean(fieldErrors.customerGstin)}
                  placeholder="Enter 15 letters and digits, for example 29AAAAA0000A1ZY"
                  clean={cleanGstin}
                  value={customerGstin}
                  onChange={(val) => {
                    setCustomerGstin(val);
                    const res = val ? validateGstin(val) : null;
                    setFieldErrors((prev) => {
                      const copy = { ...prev };
                      if (res && !res.valid) copy.customerGstin = res.error || 'Invalid GSTIN';
                      else delete copy.customerGstin;
                      return copy;
                    });
                  }}
                />
                {fieldErrors.customerGstin && (
                  <p data-testid="error-customer-gstin" className="text-red-500 text-[11px] mt-1 font-semibold">{fieldErrors.customerGstin}</p>
                )}
              </div>

              <div>
                <label className="label">Customer State (Determines CGST+SGST vs IGST) *</label>
                <select
                  className="input text-xs"
                  value={customerState}
                  onChange={(e) => setCustomerState(e.target.value)}
                >
                  {/* Fix 2026-12-03: full list of states/UTs (was 9 + "Other State") so place of supply is correct */}
                  <option value="Karnataka">Karnataka (Home State - CGST + SGST)</option>
                  {INDIAN_STATES_FOR_GST.filter((s) => s !== 'Karnataka').map((s) => (
                    <option key={s} value={s}>{s} (IGST)</option>
                  ))}
                  {customerState && customerState !== 'Karnataka' && !INDIAN_STATES_FOR_GST.includes(customerState) && (
                    <option value={customerState}>{customerState} (IGST)</option>
                  )}
                </select>
              </div>

              <div className="flex items-center pt-5">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Tax Region: {isSEZ ? <strong className="text-purple-700 dark:text-purple-400">SEZ Export (0% LUT)</strong> : isInterState ? <strong className="text-amber-700 dark:text-crm-amber">Inter-State (IGST)</strong> : <strong className="text-blue-700 dark:text-crm-blue">Intra-State (CGST + SGST)</strong>}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Billing Address</label>
                <textarea
                  rows={2}
                  className="input text-xs resize-none"
                  placeholder="Street, City, Pincode, State"
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                />
              </div>

              <div>
                <label className="label">Delivery Address</label>
                <textarea
                  rows={2}
                  className="input text-xs resize-none"
                  placeholder="Leave empty to use billing address"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* 4. LINE ITEMS TABLE */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-[#2A3042] space-y-3 shadow-sm dark:shadow-none">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-amber-700 dark:text-crm-amber uppercase tracking-wider">
                Step 4: Items, Rates & Descriptions ({lines.length})
              </h4>
              {!itemsLocked && (
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="btn-primary text-xs py-1 px-3 gap-1 shadow-glow-blue"
                >
                  <Plus size={13} /> Add Line
                </button>
              )}
            </div>

            {itemsLocked && (
              <p className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px] font-medium text-amber-900 dark:text-amber-200">
                The items of a credit note cannot be changed. To correct it, void it and make a new one.
              </p>
            )}
            {isIssuedEdit && !itemsLocked && (
              <p className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs font-medium text-amber-900 dark:text-amber-200">
                This invoice is already issued. If it is already in your GST return, do not change the items here: make a credit note instead. After a change, send the new copy to the customer.
              </p>
            )}

            {fieldErrors.lines && (
              <p className="text-red-500 text-[11px] font-semibold">{fieldErrors.lines}</p>
            )}

            <fieldset disabled={itemsLocked} className={`space-y-3 min-w-0 ${itemsLocked ? 'opacity-70' : ''}`}>
              {lines.map((line, idx) => (
                <div
                  key={line.id}
                  className="p-3 rounded-lg bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] space-y-2 relative shadow-sm dark:shadow-none"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Item #{idx + 1}</span>
                    {lines.length > 1 && !itemsLocked && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.id)}
                        aria-label={`Remove item ${idx + 1}`}
                        className="text-slate-500 hover:text-red-600 p-1 rounded"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>

                  {!itemsLocked && (
                    <div>
                      <span className="text-[10px] font-bold text-slate-700 dark:text-slate-400 mb-1 block">Item: type a name, or pick from inventory</span>
                      <TypeSelect
                        label={`Item ${idx + 1}`} placeholder="Type an item name" className="input w-full text-xs" maxLength={200}
                        options={itemOptions}
                        value={line.skuId || ''} onChange={(id) => handleSelectSku(line.id, id)}
                        text={firstLine(line.description)} onText={(text) => handleItemText(line.id, text)}
                      />
                      <span className="mt-1 block text-[11px] text-slate-600 dark:text-slate-400">{line.skuId ? `From inventory: ${skus.find((s) => s.id === line.skuId)?.skuCode || ''}` : firstLine(line.description) ? 'Your own text, remembered for next time' : '\u00a0'}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    {/* Description (Multi-line friendly) */}
                    <div className="sm:col-span-5">
                      <label className="text-[10px] font-bold text-slate-700 dark:text-slate-400 mb-1 block">Description of Goods / Scope *</label>
                      <textarea
                        rows={Math.min(6, Math.max(2, line.description.split('\n').length))}
                        required
                        maxLength={1000}
                        className={`input text-xs resize-none w-full ${
                          fieldErrors[`line_${idx}_desc`] ? 'border-red-500 ring-1 ring-red-500 bg-red-50/20' : ''
                        }`}
                        placeholder="Item name, serial numbers or bullet specs..."
                        value={line.description}
                        onChange={(e) => handleUpdateLine(line.id, 'description', e.target.value)}
                      />
                      {fieldErrors[`line_${idx}_desc`] && (
                        <p className="text-red-500 text-[10px] font-semibold mt-0.5">{fieldErrors[`line_${idx}_desc`]}</p>
                      )}
                    </div>

                    {!isDC && (
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-700 dark:text-slate-400 mb-1 block">HSN / SAC</label>
                        <input
                          type="text"
                          className="input text-xs font-mono placeholder:text-slate-400/50 dark:placeholder:text-slate-500/50"
                          placeholder="e.g. 85312000"
                          value={line.hsnCode}
                          onChange={(e) => handleUpdateLine(line.id, 'hsnCode', e.target.value)}
                        />
                      </div>
                    )}

                    <div className="sm:col-span-1">
                      <label className="text-[10px] font-bold text-slate-700 dark:text-slate-400 mb-1 block">Unit</label>
                      <TypeSelect
                        label={`Unit ${idx + 1}`} placeholder="Nos" className="input w-full text-xs font-semibold" maxLength={10} tight
                        options={unitOptions} value={unitOptions.some((u) => u.value === line.unit) ? line.unit : ''}
                        onChange={(u) => handleUpdateLine(line.id, 'unit', u)} text={line.unit} onText={(u) => handleUpdateLine(line.id, 'unit', u.slice(0, 10))}
                      />
                    </div>

                    <div className="sm:col-span-1">
                      <QuantityField
                        label="Qty"
                        disabled={itemsLocked}
                        value={Number(line.quantity) || 0}
                        onChange={(val) => handleUpdateLine(line.id, 'quantity', val)}
                      />
                      {fieldErrors[`line_${idx}_qty`] && (
                        <p className="text-red-500 text-[10px] font-semibold mt-0.5">{fieldErrors[`line_${idx}_qty`]}</p>
                      )}
                    </div>

                    {!isDC && (
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-700 dark:text-slate-400 mb-1 block">Unit Rate (₹)</label>
                        <input
                          type="number"
                          step="any"
                          required
                          className={`input text-xs text-right font-mono font-bold ${
                            fieldErrors[`line_${idx}_rate`] ? 'border-red-500 ring-1 ring-red-500 bg-red-50/20' : ''
                          }`}
                          placeholder="0.00"
                          value={line.unitPrice === 0 || line.unitPrice === '' ? '' : line.unitPrice}
                          onChange={(e) => handleUpdateLine(line.id, 'unitPrice', e.target.value === '' ? '' : (Number(e.target.value) || e.target.value))}
                          onBlur={(e) => {
                            const val = stripLeadingZeroes(e.target.value);
                            handleUpdateLine(line.id, 'unitPrice', val === '' ? '' : Number(val));
                          }}
                        />
                        {fieldErrors[`line_${idx}_rate`] && (
                          <p className="text-red-500 text-[10px] font-semibold mt-0.5">{fieldErrors[`line_${idx}_rate`]}</p>
                        )}
                      </div>
                    )}

                    {!isDC && (
                      <div className="sm:col-span-1">
                        <label className="text-[10px] font-bold text-slate-700 dark:text-slate-400 mb-1 block">GST %</label>
                        <select
                          className="input text-xs text-center p-1 font-bold"
                          value={line.taxRate}
                          onChange={(e) => handleUpdateLine(line.id, 'taxRate', Number(e.target.value))}
                        >
                          <option value="18">18%</option>
                          <option value="12">12%</option>
                          <option value="28">28%</option>
                          <option value="5">5%</option>
                          <option value="0">0% (Exempt / Nil)</option>
                          {![0, 5, 12, 18, 28].includes(Number(line.taxRate)) && <option value={line.taxRate}>{line.taxRate}%</option>}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </fieldset>
          </div>

          {prefill?.stockTakenBy && (
            <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-200">
              {prefill.stockDone ? <><strong>Stock:</strong> the goods already left with {prefill.stockTakenBy}. They are not taken out again.</> : <><strong>Stock:</strong> {prefill.stockTakenBy} already took goods out of stock. Tick "Reduce stock" only for goods that did not leave yet.</>}
            </p>
          )}

          {hasStockLines && (
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-200">
              <input type="checkbox" checked={moveStock} onChange={(e) => setMoveStockChoice(e.target.checked)} className="mt-0.5" />
              <span>
                <strong>{isCreditNote ? 'Put the goods back in stock' : 'Reduce stock'}</strong>
                <span className="block text-slate-600 dark:text-slate-400">
                  {isCreditNote ? 'Tick this when the customer returned the goods.' : isDC ? 'Tick this when the goods leave with this challan. Then untick it on the invoice.' : 'Untick this if the goods already left with a delivery challan.'}
                </span>
              </span>
            </label>
          )}

          {Boolean(prefill?.paid) && (
            <p className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
              ₹{fmtInr(Math.min(prefill!.paid!, grandTotal))} of the money paid on {prefill!.convertFromNumber} is used for this invoice. The customer still owes ₹{fmtInr(Math.max(0, grandTotal - prefill!.paid!))}.
            </p>
          )}

          {/* 5. CONSOLIDATED PAYMENT RECEIVED SECTION */}
          {editInvoice && !isDC && (
            <p className="p-3 rounded-xl bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-[#2A3042] text-[11px] text-slate-600 dark:text-slate-400">
              Received a payment? Save or close this form, then use <strong>Record Payment</strong> on the document.
            </p>
          )}
          {!isDC && !isCreditNote && !editInvoice && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-[#2A3042] space-y-3 shadow-sm dark:shadow-none">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">
                  Step 5: Payment received (Optional)
                </h4>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  Deduct customer advance or record immediate payment receipt
                </span>
              </div>

              {/* Option A: Customer Unallocated Advance */}
              {customerAdvance > 0 && (
                <div className="p-3 bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-purple-900 dark:text-purple-200">
                      💡 Unallocated customer advance available: ₹{customerAdvance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                    <label className="flex items-center gap-1.5 cursor-pointer font-bold text-purple-800 dark:text-purple-300">
                      <input
                        type="checkbox"
                        checked={applyAdvance}
                        onChange={(e) => setApplyAdvance(e.target.checked)}
                        className="rounded border-purple-300 text-purple-600 focus:ring-purple-500"
                      />
                      Use existing advance (₹{appliedAdvanceAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })})
                    </label>
                  </div>
                  {applyAdvance && (
                    <p className="text-[11px] text-purple-700 dark:text-purple-300">
                      ₹{appliedAdvanceAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })} will be allocated against this invoice from customer advance.
                    </p>
                  )}
                </div>
              )}

              {/* Option B: Record Payment Now */}
              <div className="p-3.5 bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/60 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-xs text-indigo-950 dark:text-indigo-200">
                    <input
                      type="checkbox"
                      checked={recordPaymentNow}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRecordPaymentNow(checked);
                        if (checked && !payNowAmount) {
                          const netDue = Math.max(0, Number((grandTotal - appliedAdvanceAmount).toFixed(2)));
                          setPayNowAmount(String(netDue));
                        }
                      }}
                      className="rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Record payment now
                  </label>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Creates invoice receipt with chosen method & bank
                  </span>
                </div>

                {recordPaymentNow && (
                  <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Amount (₹) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={grandTotal}
                        value={payNowAmount}
                        onChange={(e) => setPayNowAmount(e.target.value)}
                        onBlur={(e) => setPayNowAmount(stripLeadingZeroes(e.target.value))}
                        className={`input text-xs font-mono font-bold ${fieldErrors.payNowAmount ? 'border-red-500' : ''}`}
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Mode *
                      </label>
                      <select
                        value={payNowMode}
                        onChange={(e) => {
                          setPayNowMode(e.target.value);
                          if (e.target.value === 'Cash') setPayNowRef('');
                        }}
                        className="input text-xs font-semibold"
                      >
                        <option value="Cash">Cash</option>
                        <option value="NEFT">NEFT</option>
                        <option value="RTGS">RTGS</option>
                        <option value="IMPS">IMPS</option>
                        <option value="UPI">UPI</option>
                        <option value="Cheque">Cheque</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Reference / UTR {payNowMode !== 'Cash' && '*'}
                      </label>
                      <input
                        type="text"
                        disabled={payNowMode === 'Cash'}
                        value={payNowRef}
                        onChange={(e) => setPayNowRef(e.target.value)}
                        placeholder={payNowMode === 'Cash' ? 'N/A for cash' : 'UTR / Ref No'}
                        className={`input text-xs font-mono ${fieldErrors.payNowRef ? 'border-red-500' : ''}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Bank Account
                      </label>
                      <select
                        disabled={payNowMode === 'Cash'}
                        value={payNowBankId}
                        onChange={(e) => setPayNowBankId(e.target.value)}
                        className="input text-xs"
                      >
                        <option value="">Select bank account...</option>
                        {bankAccountsList.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} (••••{b.accountNumberLast4 || (b.accountNumber ? b.accountNumber.slice(-4) : '')})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {fieldErrors.payments && (
                <p className="text-red-500 text-[11px] font-semibold">{fieldErrors.payments}</p>
              )}
            </div>
          )}

          {/* 6. ACCURATE GST & TOTAL BREAKDOWN */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-[#2A3042] flex flex-col sm:flex-row justify-between gap-4 shadow-sm dark:shadow-none">
            <div className="flex-1 space-y-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-400 uppercase tracking-wider">Amount in Words:</span>
              <p className="text-xs font-bold text-teal-800 dark:text-crm-teal italic leading-relaxed">
                {amountWords}
              </p>
            </div>

            <div className="w-full sm:w-72 space-y-1.5 text-xs bg-white dark:bg-[#181B26] p-3 rounded-lg border border-slate-200 dark:border-[#2A3042] shadow-sm dark:shadow-none">
              <div className="flex justify-between text-slate-700 dark:text-slate-400">
                <span>Subtotal (Taxable):</span>
                <strong className="text-slate-950 dark:text-white font-mono">₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </div>

              {!isDC && (
                isSEZ ? (
                  sezTaxTreatment === 'lut' ? (
                    <div className="flex justify-between text-purple-700 dark:text-purple-400 text-[11px] font-bold">
                      <span>Nill - IGST 0% Tax by LUT:</span>
                      <strong className="font-mono">₹0.00</strong>
                    </div>
                  ) : (
                    <div className="flex justify-between text-purple-700 dark:text-purple-400 text-[11px] font-bold">
                      <span>IGST 18%:</span>
                      <strong className="font-mono">₹{totalIgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                    </div>
                  )
                ) : isInterState ? (
                  taxRows.map((r) => (
                    <div key={`igst-${r.rate}`} className="flex justify-between text-amber-700 dark:text-crm-amber font-bold">
                      <span>IGST {r.rate}%:</span>
                      <strong className="font-mono">₹{fmtInr(r.tax)}</strong>
                    </div>
                  ))
                ) : (
                  taxRows.map((r) => (
                    <React.Fragment key={`gst-${r.rate}`}>
                      <div className="flex justify-between text-slate-800 dark:text-slate-300 font-medium">
                        <span>CGST {r.rate / 2}%:</span>
                        <strong className="font-mono">₹{fmtInr(r.tax / 2)}</strong>
                      </div>
                      <div className="flex justify-between text-slate-800 dark:text-slate-300 font-medium">
                        <span>SGST {r.rate / 2}%:</span>
                        <strong className="font-mono">₹{fmtInr(r.tax / 2)}</strong>
                      </div>
                    </React.Fragment>
                  ))
                )
              )}

              {isProforma && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 pt-1 border-t border-slate-200 dark:border-[#2A3042] font-bold">
                  <span>Advance ({advancePercent}%):</span>
                  <strong className="font-mono">₹{advanceAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
              )}

              {!isProforma && !isDC && advanceAdjusted > 0 && (
                <>
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400 pt-1 border-t border-slate-200 dark:border-[#2A3042] font-bold">
                    <span>Less: Advance Received {advanceRef ? `(${advanceRef})` : ''}:</span>
                    <strong className="font-mono">- ₹{advanceAdjusted.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                  </div>
                  <div className="flex justify-between text-amber-700 dark:text-crm-amber pt-1 font-bold">
                    <span>Net Balance Due:</span>
                    <strong className="font-mono">₹{balanceDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                  </div>
                </>
              )}

              {!isDC && roundOffAmount !== 0 && (
                <div className="flex justify-between text-slate-500 dark:text-slate-400 pt-1">
                  <span>Round off:</span>
                  <span className="font-mono">{roundOffAmount > 0 ? '+' : '-'} ₹{fmtInr(Math.abs(roundOffAmount))}</span>
                </div>
              )}

              <div className={`flex justify-between text-sm font-bold pt-2 border-t border-slate-200 dark:border-[#2A3042] ${fieldErrors.grandTotal ? 'p-1.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400' : 'text-slate-950 dark:text-white'}`}>
                <span>Total Amount:</span>
                <strong className={`font-mono text-base font-black ${fieldErrors.grandTotal ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {isDC ? '-' : `₹${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
                </strong>
              </div>
              {fieldErrors.grandTotal && (
                <p className="text-[10px] text-rose-500 font-bold mt-1 text-right">{fieldErrors.grandTotal}</p>
              )}
            </div>
          </div>

        </div>

          {/* Footer Actions (outside the scrolling area, so fields never show below it) */}
          <div className="bg-white dark:bg-[#181B26] p-4 border-t border-slate-200 dark:border-[#2A3042] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 z-10 shadow-md shrink-0">
            <div className="flex-1 flex items-center gap-3">
              <FormFeedback
                error={formError}
                onDismiss={() => {
                  setFormError(null);
                  setFieldErrors({});
                }}
                data-testid="invoice-form-feedback"
              />
              {formError && (
                <button
                  type="button"
                  data-testid="btn-retry-invoice"
                  onClick={() => handleSubmit()}
                  className="px-2.5 py-1 text-[11px] font-semibold bg-rose-100 hover:bg-rose-200 dark:bg-rose-900/50 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 rounded-lg transition-colors shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
            <div className="flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="btn bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-slate-800 dark:text-slate-300 text-xs px-4"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSubmit()}
                disabled={submitting || (!isProforma && !isDC && ((applyAdvance ? appliedAdvanceAmount : 0) + (recordPaymentNow ? payNowVal : 0)) > grandTotal && grandTotal > 0)}
                className="btn-primary text-xs px-6 py-2.5 shadow-glow-blue flex items-center gap-2 font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {submitting ? 'Saving Document...' : editInvoice ? 'Update & Save Changes' : 'Save & Generate Document'}
              </button>
            </div>
          </div>
      </motion.div>

      {/* High Value Guard Confirmation Modal */}
      {showLargeAmountPrompt && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#181B26] border border-amber-300 dark:border-amber-500/30 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
              <ShieldAlert size={24} />
              <h3 className="font-bold text-base text-slate-900 dark:text-white">High Value Document Confirmation</h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              The total invoice amount is <strong>₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>, which exceeds the high-value verification threshold of <strong>₹{highValueThreshold.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Please verify that the line item quantities and unit rates are accurate before proceeding.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowLargeAmountPrompt(false)}
                className="px-4 py-2 text-xs font-semibold rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Review Details
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLargeAmountPrompt(false);
                  setLargeAmountConfirmed(true);
                  handleSubmit(undefined, true);
                }}
                className="px-4 py-2 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-sm"
              >
                Confirm & Generate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
