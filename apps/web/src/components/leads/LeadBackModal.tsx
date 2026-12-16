/** Asks why, when a lead goes back to an earlier stage or comes out of Lost. The answer is kept in its timeline. */
import React, { useEffect, useState } from 'react';
import { Undo2 } from 'lucide-react';
import type { Lead, LeadStatus } from '../../types';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, control, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { stageName } from '../../utils/leadStages';

export function LeadBackModal({ move, onClose, onSave }: { move: { lead: Lead; to: LeadStatus } | null; onClose: () => void; onSave: (lead: Lead, to: LeadStatus, why: string) => Promise<void> }) {
  const [why, setWhy] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setWhy('');
    setSaving(false);
    setError(null);
  }, [move]);
  if (!move) return null;
  const { lead, to } = move;
  const ideas = lead.status === 'lost' ? ['Customer came back', 'Marked lost by mistake'] : ['Moved by mistake', 'Customer changed the requirement', 'Customer asked for a new price'];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (why.trim().length < 3) return setError('Write or choose a reason.');
    setSaving(true);
    setError(null);
    try {
      await onSave(lead, to, why.trim());
      onClose();
    } catch (err) {
      setError(serverMessage(err, 'The lead could not be moved.'));
      setSaving(false);
    }
  };
  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={Boolean(why)} title={`Back to ${stageName(to)}?`} subtitle={`${lead.customerName} is ${stageName(lead.status)} now`} icon={<Undo2 size={18} />} maxWidth="max-w-md">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <div>
          <label htmlFor="lead-back-why" className="mb-1 block text-sm font-semibold text-slate-800 dark:text-slate-200">Why?</label>
          <textarea id="lead-back-why" rows={2} maxLength={500} autoFocus value={why} onChange={(e) => setWhy(e.target.value)} className={`${control} w-full`} />
          <div className="mt-2 flex flex-wrap gap-2">
            {ideas.map((idea) => <button key={idea} type="button" onClick={() => setWhy(idea)} className={`${plainBtn} !px-2.5 !py-1.5 !text-xs`}>{idea}</button>)}
          </div>
        </div>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Moving' : `Move to ${stageName(to)}`}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
