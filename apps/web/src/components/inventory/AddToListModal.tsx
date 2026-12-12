/** From the Inventory page: say which project or product one or more items belong to. */
import React, { useEffect, useState } from 'react';
import { FolderPlus } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { ProjectSelect } from '../projects/ProjectSelect';
import { inventoryApi, projectsApi } from '../../services/api';
import { PROJECTS_ON } from '../../utils/business';
import { ErrorNote, Field, control, countOf, mainBtn, plainBtn, serverMessage } from './inventoryUi';
import { Line, PartLines, readLines, useItemChoices } from './PartLines';
import { Product } from './ProductsTab';

/** `start`: the items already chosen, or null when closed */
export function AddToListModal({ start, onClose, onSaved }: { start: string[] | null; onClose: () => void; onSaved: (message: string) => void }) {
  const { items, error: loadError, add } = useItemChoices(Boolean(start));
  const [kind, setKind] = useState<'project' | 'product'>(PROJECTS_ON ? 'project' : 'product');
  const [target, setTarget] = useState('');
  const [group, setGroup] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!start) return;
    setKind(PROJECTS_ON ? 'project' : 'product');
    setTarget('');
    setGroup('');
    setLines(start.map((skuId) => ({ skuId, quantity: '1' })));
    setError(null);
    setSaving(false);
    inventoryApi.getProductLists().then((r) => setProducts(r.data)).catch(() => setProducts([]));
  }, [start]);

  if (!start) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const read = readLines(lines);
    if (!target) return setError(`Choose the ${kind}.`);
    if (!lines.length) return setError('Add at least one item.');
    if (read.problem) return setError(read.problem);
    setSaving(true);
    setError(null);
    try {
      if (kind === 'project') {
        await projectsApi.addParts(target, read.lines.map((l) => ({ ...l, group: group.trim() })));
        onSaved(`${countOf(lines.length, 'item')} added to the project's components.`);
      } else {
        // Read again: someone may have changed the list since this form was opened
        const now = ((await inventoryApi.getProductLists()).data as Product[]).find((p) => p.id === target);
        if (!now) throw new Error('This product has no parts list any more.');
        const parts = new Map(now.parts.filter((p) => !p.deleted).map((p) => [p.skuId, p.quantity]));
        for (const l of read.lines) parts.set(l.skuId, (parts.get(l.skuId) || 0) + l.quantity);
        await inventoryApi.saveProductParts(target, [...parts].map(([skuId, quantity]) => ({ skuId, quantity })));
        onSaved(`${countOf(lines.length, 'item')} added to the parts of ${now.name}.`);
      }
      onClose();
    } catch (err) {
      setError(serverMessage(err, 'It could not be saved.'));
      setSaving(false);
    }
  };

  const choose = (next: 'project' | 'product') => {
    setKind(next);
    setTarget('');
    setError(null);
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title={PROJECTS_ON ? 'Add to a project or product' : 'Add to a product'} icon={<FolderPlus size={20} className="text-crm-blue" />} maxWidth="max-w-xl">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error || loadError}</ErrorNote>
        {PROJECTS_ON && <div className="flex gap-2" role="radiogroup" aria-label="Add to">
          {([['project', 'Project'], ['product', 'Product']] as const).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => choose(k)} className={`${plainBtn} ${kind === k ? 'border-crm-blue ring-1 ring-crm-blue dark:border-crm-blue' : ''}`}>{label}</button>
          ))}
        </div>}
        {kind === 'project' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project"><ProjectSelect value={target} onChange={setTarget} emptyLabel="Choose" className={`${control} w-full`} /></Field>
            <Field label="Group (optional)"><input maxLength={60} placeholder="Ground floor" value={group} onChange={(e) => setGroup(e.target.value)} className={`${control} w-full`} /></Field>
          </div>
        ) : products.length ? (
          <Field label="Product">
            <select value={target} onChange={(e) => setTarget(e.target.value)} className={`${control} w-full`}>
              <option value="">Choose</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        ) : (
          <p className="text-sm text-slate-700 dark:text-slate-300">There are no products yet. Add one on the Products tab first.</p>
        )}
        <div>
          <p className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">{kind === 'project' ? 'Needed for the whole project' : 'Needed for one piece'}</p>
          <PartLines items={items} onNew={add} lines={lines} onChange={setLines} />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Saving' : 'Add'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
