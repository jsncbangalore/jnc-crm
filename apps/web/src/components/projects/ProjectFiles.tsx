/** Drawings, agreements and designs of a project. */
import React, { useCallback, useState } from 'react';
import { FileText, Image as ImageIcon, Trash2 } from 'lucide-react';
import { projectsApi } from '../../services/api';
import { AccessibleModal } from '../common/AccessibleModal';
import { askConfirm } from '../common/ConfirmDialog';
import { BillFile } from '../inventory/BillFile';
import { ErrorNote, Loading, dayOf, mainBtn, serverMessage } from '../inventory/inventoryUi';
import { Nothing, iconBtn, soft, useTab } from './workUi';

interface ProjectFile {
  id: string;
  name: string;
  mimeType: string;
  byteSize: number;
  createdByName: string | null;
  createdAt: string;
  canRemove: boolean;
}

const sizeOf = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function ProjectFiles({ projectId, write, onChanged }: { projectId: string; write: boolean; onChanged: () => void }) {
  const call = useCallback(() => projectsApi.files(projectId), [projectId]);
  const { data, error, setError, reload, change } = useTab<ProjectFile[]>(call, 'The files could not be loaded.');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<ProjectFile | null>(null);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading the files" />;

  const add = async (files: File[]) => {
    const failed: string[] = [];
    for (const f of files) {
      setBusy(f.name);
      try {
        if (f.size > 10 * 1024 * 1024) failed.push(`${f.name}: larger than 10 MB`);
        else await projectsApi.addFile(projectId, f);
      } catch (err) {
        failed.push(`${f.name}: ${serverMessage(err, 'could not be added')}`);
      }
    }
    setBusy('');
    await reload();
    onChanged();
    if (failed.length) setError(failed.join('. '));
  };
  const remove = async (f: ProjectFile) => {
    if (await askConfirm({ title: 'Delete this file?', text: `${f.name}\n\nThis cannot be undone.`, yes: 'Delete', danger: true })) {
      if (await change(() => projectsApi.removeFile(projectId, f.id), 'It could not be deleted.')) onChanged();
    }
  };

  return (
    <div className="space-y-3">
      <ErrorNote>{error}</ErrorNote>
      {write && (
        <div className="flex flex-wrap items-center gap-3">
          <label className={`${mainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
            {busy ? 'Adding' : 'Add files'}
            <input type="file" multiple disabled={Boolean(busy)} accept="application/pdf,image/jpeg,image/png" className="sr-only" onChange={(e) => { void add(Array.from(e.target.files || [])); e.target.value = ''; }} />
          </label>
          <span className={`text-sm ${soft}`}>{busy || 'PDF, JPG or PNG, 10 MB at most each'}</span>
        </div>
      )}
      {data.length ? (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
          {data.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2.5">
              {f.mimeType.startsWith('image/') ? <ImageIcon size={18} className="shrink-0 text-slate-500" aria-hidden="true" /> : <FileText size={18} className="shrink-0 text-slate-500" aria-hidden="true" />}
              <span className="min-w-0 flex-1">
                <button type="button" onClick={() => setOpen(f)} className="max-w-full break-words text-left font-semibold hover:text-crm-blue">{f.name}</button>
                <span className={`block text-xs ${soft}`}>{[sizeOf(f.byteSize), dayOf(f.createdAt), f.createdByName].filter(Boolean).join(' · ')}</span>
              </span>
              {write && f.canRemove && <button type="button" onClick={() => remove(f)} aria-label={`Delete ${f.name}`} className={`${iconBtn} hover:text-red-600`}><Trash2 size={14} /></button>}
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>No files yet. Add drawings, agreements or designs, so everyone in the project can open them.</Nothing>
      )}
      {open && (
        <AccessibleModal isOpen onClose={() => setOpen(null)} title={open.name} icon={<FileText size={20} />} maxWidth="max-w-4xl">
          <div className="p-4 sm:p-5"><BillFile url={`/api/v1/projects/${projectId}/files/${open.id}`} pdf={open.mimeType === 'application/pdf'} missing="This file could not be opened. Close this window and try again." label={open.name} /></div>
        </AccessibleModal>
      )}
    </div>
  );
}
