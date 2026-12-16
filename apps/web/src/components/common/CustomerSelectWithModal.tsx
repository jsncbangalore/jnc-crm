import React, { useState, useEffect, useMemo } from 'react';
import { Building2, Search, Plus, X, AlertTriangle, CheckCircle2, User, Phone, Mail, MapPin } from 'lucide-react';
import { companiesApi } from '../../services/api';
import {
  validatePersonOrCompanyName,
  validateCustomerName,
  isPlaceholderCustomerName,
  validatePhone,
  validateEmail,
  validateGstin,
  cleanGstin,
  validateAddress,
  toPlainText,
} from '@crm/shared-validation';
import { checkGstinMatchesState } from '../../utils/taxValidation';
import { NameField, PhoneField, StateCityField } from './forms';
import { RememberedCustomer, useRemembered } from '../../hooks/useRemembered';

export interface CustomerData {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  city?: string;
  state?: string;
  contactPerson?: string;
  deliveryAddress?: string;
  paymentTerms?: string;
  /** Terms of the last quotation */
  terms?: string;
}

/** A customer, with the details of their last paper where the account has none */
const withRemembered = (c: CustomerData, m?: RememberedCustomer): CustomerData =>
  m
    ? {
        ...c,
        phone: c.phone || m.phone, email: c.email || m.email, gstin: c.gstin || m.gstin, address: c.address || m.billingAddress, city: c.city || m.city,
        deliveryAddress: m.deliveryAddress || c.deliveryAddress || m.billingAddress, paymentTerms: c.paymentTerms || m.paymentTerms, terms: m.terms,
      }
    : c;

interface CustomerSelectProps {
  selectedCustomerId?: string | null;
  onSelectCustomer: (customer: CustomerData) => void;
  required?: boolean;
  label?: string;
  error?: string | null;
}

const INDIAN_STATES = [
  'Karnataka',
  'Maharashtra',
  'Tamil Nadu',
  'Telangana',
  'Andhra Pradesh',
  'Kerala',
  'Gujarat',
  'Delhi',
  'Haryana',
  'Uttar Pradesh',
  'West Bengal',
  'Rajasthan',
  'Madhya Pradesh',
  'Punjab',
  'Bihar',
  'Goa',
];

const toCustomerData = (c: any): CustomerData => ({
  id: c.id,
  name: c.name,
  contactPerson: c.contacts?.[0]?.name || c.contactPerson || '',
  phone: c.phone || (c.contacts && c.contacts[0]?.phone) || '',
  email: c.billingEmail || c.email || (c.contacts && c.contacts[0]?.email) || '',
  gstin: c.gstin || '',
  address: c.address || '',
  city: c.city || '',
  state: c.state || 'Karnataka',
  deliveryAddress: c.deliveryAddress || c.shippingAddress || c.address || '',
  paymentTerms: c.paymentTerms || '',
});

export default function CustomerSelectWithModal({
  selectedCustomerId,
  onSelectCustomer,
  required = true,
  label = 'Customer Account',
  error,
}: CustomerSelectProps) {
  const [customers, setCustomers] = useState<CustomerData[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [unsaved, setUnsaved] = useState<RememberedCustomer | null>(null);
  const remembered = useRemembered().customers;

  useEffect(() => {
    loadCustomers();
  }, []);

  // The list endpoint returns at most 100 customers (A to Z), so typed text is searched on the server
  // as well; otherwise customers further down the alphabet could never be picked.
  const [remoteMatches, setRemoteMatches] = useState<CustomerData[] | null>(null);
  useEffect(() => {
    const q = search.trim();
    if (!q) { setRemoteMatches(null); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await companiesApi.list({ search: q });
        if (!cancelled) setRemoteMatches((res.data?.items || res.data || []).map(toCustomerData));
      } catch {
        if (!cancelled) setRemoteMatches(null);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [search]);

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const res = await companiesApi.list();
      const list = (res.data?.items || res.data || []).map(toCustomerData);
      setCustomers(list);
    } catch (err) {
      console.error('Failed to load customers:', err);
    } finally {
      setLoading(false);
    }
  };

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || remoteMatches?.find((c) => c.id === selectedCustomerId),
    [customers, remoteMatches, selectedCustomerId]
  );

  const filtered = useMemo(() => {
    if (!search.trim()) return customers;
    const q = search.toLowerCase();
    const local = customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.gstin && c.gstin.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q))
    );
    if (!remoteMatches) return local;
    const seen = new Set(local.map((c) => c.id));
    return [...local, ...remoteMatches.filter((c) => !seen.has(c.id))];
  }, [customers, remoteMatches, search]);

  // Names typed on earlier papers that were never saved as a customer
  const q = search.trim().toLowerCase();
  const notSaved = remembered.filter((m) => !m.id && (!q || `${m.name} ${m.phone || ''} ${m.gstin || ''}`.toLowerCase().includes(q))).slice(0, 30);

  return (
    <div className="relative">
      <div className="flex items-center justify-between mb-1">
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
        <button
          type="button"
          onClick={() => { setUnsaved(null); setShowModal(true); }}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          <Plus className="w-3 h-3" />
          <span>New Customer</span>
        </button>
      </div>

      {/* Selected Customer Card or Search Box */}
      {selectedCustomer ? (
        <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {selectedCustomer.name}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {selectedCustomer.gstin && <span>GSTIN: <strong className="font-mono text-slate-700 dark:text-slate-300">{selectedCustomer.gstin}</strong></span>}
              {selectedCustomer.phone && <span>Ph: {selectedCustomer.phone}</span>}
              <span>State: {selectedCustomer.state}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsOpen(true);
              setSearch('');
            }}
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            Change
          </button>
        </div>
      ) : (
        <div className="relative">
          <div
            onClick={() => setIsOpen(true)}
            className={`w-full p-2 text-xs rounded-lg border cursor-pointer bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-between ${
              error ? 'border-rose-400 dark:border-rose-700' : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <span>Search or select a customer...</span>
            <Search className="w-3.5 h-3.5 text-slate-400" />
          </div>
        </div>
      )}

      {error && <p className="text-[11px] text-rose-500 mt-1">{error}</p>}

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute z-40 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-slate-400 ml-1" />
            <input
              type="text"
              autoFocus
              placeholder="Search by name, GSTIN, or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-xs bg-transparent border-none focus:outline-none text-slate-900 dark:text-white"
            />
            <button aria-label="Close"
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-slate-400 hover:text-slate-600 p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <div className="p-4 text-center text-xs text-slate-400">Loading customers...</div>
            ) : filtered.length === 0 && !notSaved.length ? (
              <div className="p-4 text-center space-y-2">
                <p className="text-xs text-slate-400">No matching customer found.</p>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setShowModal(true);
                  }}
                  className="px-3 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded text-xs font-semibold"
                >
                  Create "{search}" as New Customer
                </button>
              </div>
            ) : (
              filtered.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    // keep a customer found by the server search, so it still shows once the search is cleared
                    setCustomers((prev) => (prev.some((p) => p.id === c.id) ? prev : [c, ...prev]));
                    onSelectCustomer(withRemembered(c, remembered.find((m) => m.id === c.id)));
                    setIsOpen(false);
                  }}
                  className="w-full text-left p-2.5 hover:bg-indigo-50/50 dark:hover:bg-slate-800/60 transition flex items-center justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {c.name}
                    </p>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400">
                      {c.gstin && <span className="font-mono">{c.gstin}</span>}
                      {c.phone && <span>Ph: {c.phone}</span>}
                      <span>{c.state}</span>
                    </div>
                  </div>
                </button>
              ))
            )}
            {!loading && notSaved.length > 0 && (
              <div>
                <p className="bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">Used before, not saved as a customer yet</p>
                {notSaved.map((m) => (
                  <button
                    key={m.name}
                    type="button"
                    onClick={() => {
                      setUnsaved(m);
                      setIsOpen(false);
                      setShowModal(true);
                    }}
                    className="w-full p-2.5 text-left hover:bg-indigo-50/50 dark:hover:bg-slate-800/60"
                  >
                    <span className="block truncate text-xs font-bold text-slate-900 dark:text-white">{m.name}</span>
                    <span className="block text-[11px] text-slate-600 dark:text-slate-400">{[m.phone, m.gstin, 'press to save with these details'].filter(Boolean).join(' · ')}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* New Customer Modal */}
      {showModal && (
        <CreateCustomerModal
          key={unsaved?.name || 'new'}
          initialName={unsaved?.name || search}
          start={unsaved}
          existingCustomers={customers}
          onClose={() => setShowModal(false)}
          onCreated={(newCust) => {
            setCustomers((prev) => [newCust, ...prev]);
            onSelectCustomer(withRemembered(newCust, unsaved || undefined));
            setShowModal(false);
          }}
        />
      )}
    </div>
  );
}

function CreateCustomerModal({
  initialName,
  start,
  existingCustomers,
  onClose,
  onCreated,
}: {
  initialName: string;
  /** Details of an earlier paper */
  start: RememberedCustomer | null;
  existingCustomers: CustomerData[];
  onClose: () => void;
  onCreated: (customer: CustomerData) => void;
}) {
  const [name, setName] = useState(initialName || '');
  const [contactPerson, setContactPerson] = useState('');
  const [gstin, setGstin] = useState(start?.gstin || '');
  const [phone, setPhone] = useState(start?.phone || '');
  const [email, setEmail] = useState(start?.email || '');
  const [address, setAddress] = useState(start?.billingAddress || '');
  const [state, setState] = useState(start?.state || 'Karnataka');
  const [city, setCity] = useState(start ? start.city || '' : 'Bengaluru');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [bypassWarning, setBypassWarning] = useState(false);
  const [askDuplicate, setAskDuplicate] = useState(false); // Create was pressed while the customer is there already

  useEffect(() => {
    setBypassWarning(false);
    setAskDuplicate(false);
  }, [name, gstin, phone]);

  // Live duplicate warning check (supports short names < 3 chars)
  const matchedDuplicate = useMemo(() => {
    const normName = name.trim().toLowerCase();
    const normGstin = gstin.trim().toUpperCase();
    const cleanPhone = phone.replace(/\D/g, '');

    if (normGstin && normGstin.length === 15) {
      const match = existingCustomers.find((c) => c.gstin && c.gstin.toUpperCase() === normGstin);
      if (match) return { type: 'GSTIN', label: `A customer with GSTIN ${normGstin} already exists (${match.name}).`, customer: match };
    }
    if (cleanPhone && cleanPhone.length >= 10) {
      const match = existingCustomers.find((c) => c.phone && c.phone.replace(/\D/g, '').slice(-10) === cleanPhone.slice(-10));
      if (match) return { type: 'phone', label: `A customer with phone number ${phone} already exists (${match.name}).`, customer: match };
    }
    if (normName && normName.length > 0) {
      const match = existingCustomers.find((c) => c.name.trim().toLowerCase() === normName);
      if (match) return { type: 'name', label: `A customer with this name already exists (${match.name}).`, customer: match };
    }
    return null;
  }, [name, gstin, phone, existingCustomers]);

  /** What is wrong with the form; also shows it */
  const check = () => {
    const newErrors: Record<string, string> = {};

    const nameRes = validateCustomerName(name);
    if (!nameRes.valid) newErrors.name = nameRes.error!;

    if (phone.trim()) {
      const phoneRes = validatePhone(phone, 'landline');
      if (!phoneRes.valid) {
        newErrors.phone = phoneRes.error || 'Enter a valid phone number (6 to 12 digits).';
      }
    }

    if (email.trim()) {
      const emailRes = validateEmail(email);
      if (!emailRes.valid) newErrors.email = emailRes.error!;
    }

    if (gstin.trim()) {
      const gstinRes = validateGstin(gstin);
      if (!gstinRes.valid) newErrors.gstin = gstinRes.error!;
    }

    if (address.trim()) {
      const addrRes = validateAddress(address);
      if (!addrRes.valid) newErrors.address = addrRes.error!;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const executeCreate = async () => {
    if (!check()) return;
    setSubmitting(true);
    setErrors({});

    try {
      const res = await companiesApi.create({
        name: name.trim(),
        contactPerson: contactPerson.trim() || undefined,
        gstin: gstin.trim().toUpperCase() || undefined,
        billingEmail: email.trim() || undefined,
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        state: state.trim() || undefined,
        city: city.trim() || undefined,
      });

      const created = res.data;
      onCreated({
        id: created.id,
        name: created.name,
        contactPerson: contactPerson.trim() || created.contactPerson || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        gstin: gstin.trim().toUpperCase() || undefined,
        address: address.trim() || undefined,
        city: city.trim() || undefined,
        state,
        deliveryAddress: address.trim() || undefined,
      });
    } catch (err: any) {
      console.error('Customer creation error:', err);
      const data = err?.response?.data;
      const inlineErrors: Record<string, string> = {};

      if (Array.isArray(data?.fieldErrors)) {
        for (const item of data.fieldErrors) {
          if (item && item.field) {
            inlineErrors[String(item.field)] = toPlainText(item.message || item);
          }
        }
      } else if (data?.fieldErrors && typeof data.fieldErrors === 'object') {
        for (const [key, val] of Object.entries(data.fieldErrors)) {
          inlineErrors[key] = toPlainText(val);
        }
      }

      if (Array.isArray(data?.message)) {
        for (const msg of data.message) {
          const text = toPlainText(msg);
          if (/contact/i.test(text) && !inlineErrors.contactPerson) inlineErrors.contactPerson = text;
          else if (/phone/i.test(text) && !inlineErrors.phone) inlineErrors.phone = text;
          else if (/gstin/i.test(text) && !inlineErrors.gstin) inlineErrors.gstin = text;
          else if (/name/i.test(text) && !inlineErrors.name) inlineErrors.name = text;
          else if (/email/i.test(text) && !inlineErrors.email) inlineErrors.email = text;
          else if (/address/i.test(text) && !inlineErrors.address) inlineErrors.address = text;
        }
      }

      let formMsg = toPlainText(data?.message || err?.message || 'Failed to create customer record.');
      if (data?.unknownFields && Array.isArray(data.unknownFields) && data.unknownFields.length > 0) {
        formMsg = `Unrecognized parameter(s): ${data.unknownFields.join(', ')}.`;
      }

      setErrors({
        ...(formMsg && Object.keys(inlineErrors).length === 0 ? { form: formMsg } : {}),
        ...inlineErrors,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e?: React.SyntheticEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    // The same customer may be there already: say so next to the button, after the other mistakes
    if (!check()) return;
    if (matchedDuplicate && !bypassWarning) return setAskDuplicate(true);
    void executeCreate();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Create New Customer</h3>
          </div>
          <button aria-label="Close" type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs overflow-y-auto">
          {matchedDuplicate && !bypassWarning && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 rounded-lg space-y-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-amber-600" />
                <span className="font-semibold">{matchedDuplicate.label}</span>
              </div>
            </div>
          )}

          {/* Company Name */}
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Customer / Company Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={100}
              placeholder="e.g. Acme Tech Solutions"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:border-indigo-500 font-medium"
            />
            {errors.name && <p className="text-rose-500 text-[10px] mt-0.5">{toPlainText(errors.name)}</p>}
          </div>

          {/* Contact Person (Shared NameField) & Mobile (Shared PhoneField) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <NameField
                id="cust-contact-person"
                label="Contact Person"
                value={contactPerson}
                onChange={(val) => setContactPerson(val)}
                placeholder="e.g. Rahul Sharma"
                maxLength={60}
              />
              {errors.contactPerson && <p className="text-rose-500 text-[10px] mt-0.5">{toPlainText(errors.contactPerson)}</p>}
            </div>

            <PhoneField
              id="cust-phone-field"
              label="Phone Number"
              phoneType="landline"
              value={phone}
              onChange={(e164) => setPhone(e164)}
              error={errors.phone}
              placeholder="Landline or mobile (6 to 12 digits)"
            />
          </div>

          {/* GSTIN & Email */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                GSTIN (Optional)
              </label>
              <input autoComplete="off" name="gstin"
                type="text"
                placeholder="Enter 15 letters and digits, for example 29AAAAA0000A1ZY"
                maxLength={15}
                value={gstin}
                onChange={(e) => {
                  const val = cleanGstin(e.target.value);
                  setGstin(val);
                  if (val.trim()) {
                    const res = validateGstin(val);
                    if (!res.valid) {
                      setErrors((prev) => ({ ...prev, gstin: res.error || 'Invalid GSTIN' }));
                    } else {
                      setErrors((prev) => {
                        const copy = { ...prev };
                        delete copy.gstin;
                        return copy;
                      });
                    }
                  } else {
                    setErrors((prev) => {
                      const copy = { ...prev };
                      delete copy.gstin;
                      return copy;
                    });
                  }
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  const val = cleanGstin(e.clipboardData.getData('text'));
                  setGstin(val);
                  if (val.trim()) {
                    const res = validateGstin(val);
                    if (!res.valid) {
                      setErrors((prev) => ({ ...prev, gstin: res.error || 'Invalid GSTIN' }));
                    } else {
                      setErrors((prev) => {
                        const copy = { ...prev };
                        delete copy.gstin;
                        return copy;
                      });
                    }
                  }
                }}
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono uppercase outline-none focus:border-indigo-500"
              />
              {errors.gstin && <p className="text-red-600 dark:text-red-400 text-[11px] font-medium mt-0.5">{toPlainText(errors.gstin)}</p>}
              {gstin.length >= 2 && checkGstinMatchesState(gstin, state) && (
                <p className="text-amber-600 dark:text-amber-400 text-[10px] mt-0.5">{checkGstinMatchesState(gstin, state)}</p>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <input
                type="email"
                placeholder="accounts@company.com"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
              />
              {errors.email && <p className="text-rose-500 text-[10px] mt-0.5">{toPlainText(errors.email)}</p>}
            </div>
          </div>

          {/* State & City via Shared StateCityField */}
          <StateCityField
            stateValue={state}
            cityValue={city}
            onStateChange={(st) => setState(st)}
            onCityChange={(ct) => setCity(ct)}
            stateLabel="State"
            cityLabel="City / Location"
          />

          {/* Billing Address */}
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Billing Address
            </label>
            <input
              type="text"
              placeholder="Building, Street, Area"
              maxLength={300}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            />
            {errors.address && <p className="text-rose-500 text-[10px] mt-0.5">{toPlainText(errors.address)}</p>}
          </div>

        </div>

        {/* Always in sight, also when the form is scrolled */}
        <div className="shrink-0 space-y-2.5 border-t border-slate-200 p-4 text-xs dark:border-slate-800">
          {(errors.form || Object.keys(errors).length > 0) && (
            <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              {toPlainText(errors.form) || toPlainText(Object.values(errors)[0])}
            </p>
          )}
          {askDuplicate && matchedDuplicate && !bypassWarning && (
            <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-semibold">{matchedDuplicate.label} Nothing was saved yet.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => onCreated(matchedDuplicate.customer)} className="rounded bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700">Use {matchedDuplicate.customer.name}</button>
                {matchedDuplicate.type !== 'GSTIN' && (
                  <button type="button" disabled={submitting} onClick={() => { setBypassWarning(true); void executeCreate(); }} className="rounded border border-amber-400 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 dark:bg-slate-800 dark:text-amber-200">Create a new one anyway</button>
                )}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold disabled:opacity-50 cursor-pointer shadow-sm"
            >
              {submitting ? 'Creating...' : 'Create & Select'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
