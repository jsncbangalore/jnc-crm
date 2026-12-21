/** Add an item or change its details. Stock itself is only changed with "Stock in / out". */
import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { cleanSku } from '@crm/shared-validation';
import { AccessibleModal } from '../common/AccessibleModal';
import { inventoryApi } from '../../services/api';
import { ErrorNote, Field, InventoryLists, Photo, StockRow, control, mainBtn, photoData, plainBtn, serverMessage } from './inventoryUi';
import { TypeSelect } from '../common/TypeSelect';

/** The electronics categories the CRM suggests (as on the server) */
export const PART_CATEGORIES = ['Capacitor', 'Resistor', 'Diode', 'Zener diode', 'LED', 'Transistor', 'IC', 'Connector', 'Relay', 'Inductor', 'Switch', 'Fuse', 'Crystal', 'Varistor', 'PCB', 'Other parts'];

interface Props {
  isOpen: boolean;
  /** Leave out to add a new item */
  item?: StockRow | null;
  lists: InventoryLists;
  canSeeCost: boolean;
  /** Only name and numbers; the rest is under "More details" */
  simple?: boolean;
  onClose: () => void;
  onSaved: (message: string, id: string) => void;
}

export const UNITS = ['Nos', 'Pcs', 'Set', 'Box', 'Pack', 'Pair', 'Roll', 'Mtr', 'Kg', 'Gm', 'Ltr', 'Hrs', 'Job'];
const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

const blank = {
  isService: false, name: '', skuCode: '', category: '', unit: 'Nos', hsnCode: '', taxRate: '18', costPrice: '', unitPrice: '',
  supplierId: '', reorderPoint: '', reorderQty: '', initialStock: '', warehouseId: '', description: '', location: '',
};

export function ItemFormModal({ isOpen, item, lists, canSeeCost, simple, onClose, onSaved }: Props) {
  const [f, setF] = useState(blank);
  const [photo, setPhoto] = useState<string | null>(null);
  const [datasheet, setDatasheet] = useState('');
  const [uploading, setUploading] = useState(false);
  const [suppliers, setSuppliers] = useState(lists.suppliers);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSaving(false);
    setDirty(false);
    setMore(false);
    setPhoto(item?.photo || null);
    setDatasheet(item?.datasheetUrl || '');
    setUploading(false);
    const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
    setF(
      item
        ? {
            ...blank,
            isService: item.isService, name: item.name, skuCode: item.skuCode, category: item.category, unit: item.unit, hsnCode: s(item.hsnCode),
            taxRate: s(item.taxRate), costPrice: s(item.costPrice), unitPrice: s(item.unitPrice), supplierId: s(item.supplier?.id),
            reorderPoint: s(item.reorderPoint), reorderQty: s(item.reorderQty), description: s(item.description), location: s(item.location),
          }
        : blank,
    );
    let live = true;
    inventoryApi.getBillFormData().then((r) => live && setSuppliers(r.data.suppliers || [])).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [isOpen, item]);

  const set = (patch: Partial<typeof blank>) => {
    setDirty(true);
    setF((prev) => ({ ...prev, ...patch }));
  };
  const text = (key: keyof typeof blank, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input {...props} value={f[key] as string} onChange={(e) => set({ [key]: e.target.value } as any)} className={`${control} w-full`} />
  );
  // a new item: the category its name says (Capacitor, Resistor...) and the next code of that category (CAP-0007)
  const [nextCode, setNextCode] = useState('');
  const suggest = () => {
    if (item || !f.name.trim()) return;
    inventoryApi.suggestItem(f.name.trim(), f.category).then(({ data }) => {
      setNextCode(data.code || '');
      if (data.category && (!f.category.trim() || /^(general|uncategori[sz]ed)$/i.test(f.category.trim()))) setF((prev) => ({ ...prev, category: data.category }));
    }).catch(() => undefined);
  };
  const number = (key: keyof typeof blank, step = 'any') => text(key, { type: 'number', min: 0, step, inputMode: 'decimal' });

  const pickPhoto = async (file?: File) => {
    if (!file) return;
    try {
      setPhoto(await photoData(file));
      setDirty(true);
    } catch {
      setError('This picture could not be used. Choose a JPG or PNG photo.');
    }
  };

  const pickDatasheet = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { data } = await inventoryApi.uploadPurchaseDocument(file);
      setDatasheet(data.url);
      setDirty(true);
    } catch (err) {
      setError(serverMessage(err, 'The datasheet could not be uploaded.'));
    } finally {
      setUploading(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setError('Enter the item name.');
    if (item && !f.skuCode.trim()) return setError('Enter an item code.');
    setSaving(true);
    setError(null);
    const common = {
      isService: f.isService,
      name: f.name.trim(),
      ...(f.skuCode.trim() ? { skuCode: f.skuCode.trim() } : {}), // empty: the server makes one
      location: f.location.trim(),
      category: f.category.trim() || 'General',
      unit: f.unit,
      hsnCode: f.hsnCode.trim(),
      taxRate: Number(f.taxRate),
      unitPrice: Number(f.unitPrice) || 0,
      ...(canSeeCost ? { costPrice: Number(f.costPrice) || 0 } : {}),
      reorderPoint: f.isService ? 0 : Math.round(Number(f.reorderPoint) || 0),
      reorderQty: f.isService ? 0 : Math.round(Number(f.reorderQty) || 0),
      description: f.description.trim(),
      datasheetUrl: datasheet,
    };
    try {
      let id = item?.id;
      if (item) {
        await inventoryApi.updateSku(item.id, { ...common, ...(f.supplierId ? { supplierId: f.supplierId } : {}) });
      } else {
        const res = await inventoryApi.createSku({
          ...common,
          preferredSupplierId: f.supplierId || undefined,
          initialStock: f.isService ? 0 : Number(f.initialStock) || 0,
          warehouseId: f.warehouseId || undefined,
        });
        id = res.data.id;
      }
      let message = item ? `${common.name} saved.` : `${common.name} added.`;
      if (id && photo !== (item?.photo || null)) {
        await inventoryApi.setItemPhoto(id, photo || '').catch(() => {
          message += ' The photo could not be saved.';
        });
      }
      onSaved(message, id || '');
      onClose();
    } catch (err) {
      setError(serverMessage(err, 'The item could not be saved.'));
      setSaving(false);
    }
  };

  const short = simple && !more;
  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} title={item ? 'Edit item' : simple ? 'New material' : 'New item'} icon={<Package size={20} className="text-crm-blue" />} isDirty={dirty} maxWidth="max-w-2xl">
      <form onSubmit={save} noValidate autoComplete="off" className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>

        {short && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" wide>{text('name', { maxLength: 150, required: true, autoFocus: true, onBlur: suggest })}</Field>
            {!item && <Field label="How many are there now">{number('initialStock')}</Field>}
            <Field label="Unit">
              <select value={f.unit} onChange={(e) => set({ unit: e.target.value })} className={`${control} w-full`}>
                {(UNITS.includes(f.unit) ? UNITS : [f.unit, ...UNITS]).map((u) => <option key={u}>{u}</option>)}
              </select>
            </Field>
            <Field label="Warn me at this number" hint="Empty or 0: no warning before it is finished.">{number('reorderPoint', '1')}</Field>
            <Field label="Where it is kept (optional)">{text('location', { maxLength: 100, placeholder: 'Shelf 3' })}</Field>
          </div>
        )}
        {simple && <button type="button" aria-expanded={more} onClick={() => setMore((m) => !m)} className="text-sm font-semibold text-crm-blue hover:underline">{more ? 'Fewer details' : 'More details: price, GST, code, photo'}</button>}

        {!short && <>
        <div className="flex gap-2" role="radiogroup" aria-label="Type of item">
          {([['Goods', false], ['Service', true]] as const).map(([label, service]) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={f.isService === service}
              onClick={() => set({ isService: service })}
              className={`${plainBtn} ${f.isService === service ? 'border-crm-blue ring-1 ring-crm-blue dark:border-crm-blue' : ''}`}
            >
              {label}
            </button>
          ))}
          <span className="self-center text-xs text-slate-600 dark:text-slate-400">{f.isService ? 'Services have no stock.' : 'Goods are counted in stock.'}</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" wide>{text('name', { maxLength: 150, required: true, onBlur: suggest })}</Field>
          <Field label="Item code" hint={item ? undefined : `Leave empty and the CRM gives the next code of the category${nextCode ? ` (${nextCode})` : ''}.`}>
            <input
              value={f.skuCode}
              maxLength={50}
              placeholder={!item && nextCode ? nextCode : undefined}
              onChange={(e) => set({ skuCode: cleanSku(e.target.value) })}
              className={`${control} w-full uppercase`}
            />
          </Field>
          <Field label="Category">
            {text('category', { list: 'item-categories', maxLength: 100, placeholder: 'General' })}
            <datalist id="item-categories">{[...new Set([...PART_CATEGORIES, ...lists.categories])].map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Unit">
            <select value={f.unit} onChange={(e) => set({ unit: e.target.value })} className={`${control} w-full`}>
              {(UNITS.includes(f.unit) ? UNITS : [f.unit, ...UNITS]).map((u) => <option key={u}>{u}</option>)}
            </select>
          </Field>
          <Field label={f.isService ? 'SAC' : 'HSN'}>{text('hsnCode', { maxLength: 20 })}</Field>
          <Field label="GST">
            <select value={f.taxRate} onChange={(e) => set({ taxRate: e.target.value })} className={`${control} w-full`}>
              {(GST_RATES.includes(Number(f.taxRate)) ? GST_RATES : [Number(f.taxRate), ...GST_RATES]).map((r) => <option key={r} value={r}>{r}%</option>)}
            </select>
          </Field>
          <Field label="Usual supplier">
            <TypeSelect label="Usual supplier" className={`${control} w-full`} value={f.supplierId} onChange={(supplierId) => set({ supplierId })} empty={item?.supplier ? undefined : 'Not set'} options={suppliers.map((s) => ({ value: s.id, label: s.name }))} />
          </Field>
          {canSeeCost && <Field label="Buying price, before GST">{number('costPrice')}</Field>}
          <Field label="Selling price, before GST">{number('unitPrice')}</Field>
          {!f.isService && (
            <>
              <Field label="Low stock level" hint="You are warned when the available quantity is this or less.">{number('reorderPoint', '1')}</Field>
              <Field label="Quantity to buy" hint="Put on the buying list when stock is low.">{number('reorderQty', '1')}</Field>
            </>
          )}
          {!item && !f.isService && (
            <>
              <Field label="Opening stock">{number('initialStock')}</Field>
              {lists.warehouses.length > 1 && (
                <Field label="Warehouse">
                  <select value={f.warehouseId} onChange={(e) => set({ warehouseId: e.target.value })} className={`${control} w-full`}>
                    {lists.warehouses.map((w, n) => <option key={w.id} value={n ? w.id : ''}>{w.name}</option>)}
                  </select>
                </Field>
              )}
            </>
          )}
          <Field label="Where it is kept">{text('location', { maxLength: 100, placeholder: 'Shelf 3' })}</Field>
          <Field label="Description" wide>
            <textarea rows={2} maxLength={1000} value={f.description} onChange={(e) => set({ description: e.target.value })} className={`${control} w-full`} />
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Photo src={photo} size={56} />
          <label className={`${plainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
            {photo ? 'Change photo' : 'Add photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {photo && <button type="button" onClick={() => { setPhoto(null); setDirty(true); }} className="text-sm font-semibold text-red-600 hover:underline dark:text-red-400">Remove photo</button>}
          <label className={`${plainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
            {uploading ? 'Uploading...' : datasheet ? 'Change datasheet' : 'Add datasheet'}
            <input type="file" accept="application/pdf,image/jpeg,image/png" disabled={uploading} className="sr-only" onChange={(e) => { void pickDatasheet(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {datasheet && <button type="button" onClick={() => { setDatasheet(''); setDirty(true); }} className="text-sm font-semibold text-red-600 hover:underline dark:text-red-400">Remove datasheet</button>}
        </div>
        </>}

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving || uploading} className={mainBtn}>{saving ? 'Saving...' : item ? 'Save' : simple ? 'Add' : 'Add item'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
