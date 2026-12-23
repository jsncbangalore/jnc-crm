/** Register a customer (older invoices and orders with the same name are linked to it), or edit a registered one. */
import React, { useEffect, useState } from 'react';
import { Building } from 'lucide-react';
import { cleanGstin, validateCustomerName, validateEmail, validateGstin, validatePhone } from '@crm/shared-validation';
import { companiesApi } from '../../services/api';
import { AccessibleModal } from '../common/AccessibleModal';
import { PhoneField } from '../common/forms';
import { StateCityField } from '../common/forms/StateCityField';
import { ErrorNote, control, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';

const blank = { name: '', gstin: '', phone: '', email: '', address: '', city: '', state: 'Karnataka' };
type Start = { name?: string | null; gstin?: string | null; phone?: string | null; email?: string | null };

export function NewCustomerModal({ isOpen, start, editId, onClose, onSaved }: { isOpen: boolean; start?: Start | null; /** A registered customer to edit */ editId?: string | null; onClose: () => void; onSaved: (message: string, company: any) => void }) {
  const [form, setForm] = useState(blank);
  const [wrong, setWrong] = useState<Partial<Record<keyof typeof blank, string>>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setForm({ ...blank, name: start?.name || '', gstin: start?.gstin || '', phone: start?.phone || '', email: start?.email || '' });
    setWrong({});
    setDirty(false);
    setError(null);
    if (!editId) return;
    let live = true;
    setLoadingEdit(true);
    companiesApi
      .get(editId)
      .then(({ data }) => {
        if (!live || !data) return;
        const contact = (data.contacts || [])[0] || {};
        const phone = contact.phone && contact.phone !== '-' ? contact.phone : '';
        setForm({
          name: data.name || '',
          gstin: data.gstin || '',
          phone,
          email: data.billingEmail || contact.email || '',
          address: data.address || '',
          city: data.city || '',
          state: data.state || 'Karnataka',
        });
      })
      .catch((err) => live && setError(serverMessage(err, 'The customer details could not be loaded. Close and try again.')))
      .finally(() => live && setLoadingEdit(false));
    return () => {
      live = false;
    };
  }, [isOpen, start, editId]);

  const put = (k: keyof typeof blank, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setWrong((w) => ({ ...w, [k]: undefined }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const found: typeof wrong = {};
    const name = validateCustomerName(form.name);
    if (!name.valid) found.name = name.error;
    const gstin = validateGstin(form.gstin);
    if (!gstin.valid) found.gstin = gstin.error;
    if (form.phone.replace(/^\+91/, '').trim()) {
      const phone = validatePhone(form.phone);
      if (!phone.valid) found.phone = phone.error;
    }
    if (form.email.trim()) {
      const email = validateEmail(form.email);
      if (!email.valid) found.email = email.error;
    }
    setWrong(found);
    setError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    if (editId) {
      try {
        const phone = form.phone.replace(/^\+91/, '').trim() ? form.phone : undefined;
        const { data } = await companiesApi.update(editId, {
          name: form.name.trim(),
          gstin: form.gstin.trim() || null,
          address: form.address.trim() || null,
          city: form.city.trim() || null,
          state: form.state || 'Karnataka',
          ...(phone ? { phone } : {}),
          ...(form.email.trim() ? { email: form.email.trim() } : {}),
        });
        onClose();
        onSaved(`Customer "${data?.name || form.name.trim()}" saved.`, data);
      } catch (err) {
        setError(serverMessage(err, 'The changes could not be saved. Nothing was lost: try again.'));
      } finally {
        setSaving(false);
      }
      return;
    }
    try {
      const { data } = await companiesApi.registerAndLink({ ...form, name: form.name.trim(), email: form.email.trim(), phone: found.phone === undefined && form.phone.replace(/^\+91/, '').trim() ? form.phone : '' });
      const linked = `${data?.linkedInvoicesCount || 0} invoices and ${data?.linkedOrdersCount || 0} orders linked.`;
      onClose();
      onSaved(data?.existed ? `"${data.company.name}" was registered already; its details were not changed. ${linked}` : `Customer "${data?.company?.name}" registered. ${linked}`, data?.company);
    } catch (err) {
      setError(serverMessage(err, 'The customer could not be saved. Nothing was lost: try again.'));
    } finally {
      setSaving(false);
    }
  };

  const label = 'mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300';
  const note = (k: keyof typeof blank) => wrong[k] && <p id={`new-customer-${k}-error`} className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">{wrong[k]}</p>;
  const about = (k: keyof typeof blank) => ({ id: `new-customer-${k}`, 'aria-invalid': Boolean(wrong[k]), 'aria-describedby': wrong[k] ? `new-customer-${k}-error` : undefined });

  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} isDirty={dirty} title={editId ? 'Edit customer' : 'Register customer'} subtitle={editId ? 'Change the name, GSTIN, phone, email or address' : 'Invoices and orders with the same name are linked to it'} icon={<Building size={18} />} maxWidth="max-w-lg">
      <form onSubmit={submit} onInput={() => setDirty(true)} noValidate className="space-y-4 p-4 sm:p-5">
        <div>
          <label htmlFor="new-customer-name" className={label}>Customer / business name <span className="text-red-600">*</span></label>
          <input {...about('name')} maxLength={100} value={form.name} onChange={(e) => put('name', e.target.value)} placeholder="Bharat Tech Solutions" className={`${control} w-full`} />
          {note('name')}
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="new-customer-gstin" className={label}>GSTIN (optional)</label>
            <input {...about('gstin')} autoComplete="off" value={form.gstin} onChange={(e) => put('gstin', cleanGstin(e.target.value))} placeholder="15 letters and digits" className={`${control} w-full font-mono`} />
            {note('gstin')}
          </div>
          <div>
            <label htmlFor="new-customer-email" className={label}>Billing email (optional)</label>
            <input {...about('email')} type="email" maxLength={254} value={form.email} onChange={(e) => put('email', e.target.value)} placeholder="accounts@company.com" className={`${control} w-full`} />
            {note('email')}
          </div>
        </div>
        <PhoneField id="new-customer-phone" label="Phone (optional)" value={form.phone} onChange={(v) => put('phone', v)} error={wrong.phone} placeholder="10-digit mobile number" />
        <div>
          <label htmlFor="new-customer-address" className={label}>Address (optional)</label>
          <textarea {...about('address')} rows={2} maxLength={300} value={form.address} onChange={(e) => put('address', e.target.value)} placeholder="Street, area" className={`${control} w-full`} />
        </div>
        <StateCityField stateValue={form.state} cityValue={form.city} onStateChange={(v) => put('state', v)} onCityChange={(v) => put('city', v)} />
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving || loadingEdit} className={mainBtn}>{saving ? 'Saving' : loadingEdit ? 'Loading' : editId ? 'Save changes' : 'Register & Link'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
