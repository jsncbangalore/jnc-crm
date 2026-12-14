import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Activity, ChevronLeft, ChevronRight, Calendar, Lock, X, Check, Pencil, Trash2, Plus, Download, User } from 'lucide-react';
import * as XLSX from 'xlsx';
import { activitiesApi } from '../../services/api';
import { usePopup } from '../../contexts/PopupContext';
import {
  Person, WorkEntry, Draft, EMPTY_DRAFT, ENTRY_STATUS, roleLabel, showDay, showLongDay, monthOf, daysInMonth, shiftMonth,
  showMonth, leadingBlanks, WEEKDAYS, fmtHours, apiMessage, draftProblem, draftToPayload,
} from './dailyHelpers';

interface PersonFolderProps {
  person: Person;
  /** The folder belongs to the signed-in person: they may enter today's work here. */
  isMine: boolean;
  canWrite: boolean;
  canRemoveOwn: boolean;
  today: string;
  /** Projects this person can put a row under (optional choice in the form). */
  projectChoices: { id: string; name: string }[];
  onBack: () => void;
  /** Called after a row was added, changed or deleted (to refresh "entered today" marks). */
  onChanged?: () => void;
}

/** One person's folder: a calendar of all their work (any project or none), a popup per day, and today's form. */
export default function PersonFolder({ person, isMine, canWrite, canRemoveOwn, today, projectChoices, onBack, onChanged }: PersonFolderProps) {
  const { showAlert, showConfirm } = usePopup();
  const [month, setMonth] = useState(monthOf(today));
  const [entries, setEntries] = useState<WorkEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedDay, setSelectedDay] = useState(today);
  const [dayOpen, setDayOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [draftProject, setDraftProject] = useState('');
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(EMPTY_DRAFT);
  const [editSaving, setEditSaving] = useState(false);

  const load = async (m = month) => {
    setLoading(true);
    try {
      const last = `${m}-${String(daysInMonth(m)).padStart(2, '0')}`;
      const res = await activitiesApi.listEntries({ userId: person.id, from: `${m}-01`, to: last < today ? last : today });
      setEntries(res.data?.entries || []);
    } catch (err: any) {
      setEntries([]);
      showAlert(apiMessage(err, 'Could not load the work entries.'), 'Error', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setMonth(monthOf(today));
    setDayOpen(false);
    load(monthOf(today));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person.id]);

  const byDay = useMemo(() => {
    const map = new Map<string, WorkEntry[]>();
    for (const e of entries) map.set(e.workDate, [...(map.get(e.workDate) || []), e]);
    return map;
  }, [entries]);
  const dayRows = byDay.get(selectedDay) || [];
  const dayHours = dayRows.reduce((s, e) => s + (Number(e.hours) || 0), 0);
  const monthHours = entries.reduce((s, e) => s + (Number(e.hours) || 0), 0);
  const todayHours = (byDay.get(today) || []).reduce((s, e) => s + (Number(e.hours) || 0), 0);
  const selectedIsToday = selectedDay === today;
  const canChange = (e: WorkEntry) => isMine && canWrite && e.workDate === today;

  const goToMonth = (m: string) => {
    if (m > monthOf(today)) return;
    setMonth(m);
    setDayOpen(false);
    setEditingId(null);
    load(m);
  };

  const pickDay = (day: string) => {
    if (day > today) return;
    setSelectedDay(day);
    setEditingId(null);
    setDayOpen(true);
  };

  const refresh = async () => {
    await load();
    onChanged?.();
  };

  const save = async () => {
    const problem = draftProblem(draft);
    if (problem) return showAlert(problem, 'Check your entry', 'error');
    setSaving(true);
    try {
      await activitiesApi.createMyEntry({ ...draftToPayload(draft), projectId: draftProject || undefined });
      setDraft(EMPTY_DRAFT);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2500);
      if (month !== monthOf(today)) setMonth(monthOf(today));
      await load(monthOf(today));
      onChanged?.();
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not save your work.'), 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!editingId) return;
    const problem = draftProblem(editDraft);
    if (problem) return showAlert(problem, 'Check the row', 'error');
    setEditSaving(true);
    try {
      await activitiesApi.updateEntry(editingId, { ...draftToPayload(editDraft), remarks: editDraft.remarks.trim() });
      setEditingId(null);
      await refresh();
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not save the row.'), 'Error', 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const remove = (e: WorkEntry) =>
    showConfirm(
      `Delete this row?\n\n"${e.workDone.slice(0, 80)}"`,
      async () => {
        try {
          await activitiesApi.deleteEntry(e.id);
          await refresh();
        } catch (err: any) {
          showAlert(apiMessage(err, 'Could not delete the row.'), 'Error', 'error');
        }
      },
      'Delete row',
      'Delete',
    );

  const exportMonth = () => {
    if (entries.length === 0) return showAlert('There is no work in this month to download.', 'Nothing to download', 'info');
    const ws = XLSX.utils.json_to_sheet(
      entries.map((e) => ({
        Date: e.workDate,
        Member: person.name,
        'Employee Code': person.employeeCode || '',
        Project: e.project?.name || '—',
        'Work done': e.workDone,
        Hours: e.hours,
        Status: ENTRY_STATUS[e.status]?.label || e.status,
        Remarks: e.remarks || '',
      })),
    );
    ws['!cols'] = [{ wch: 11 }, { wch: 20 }, { wch: 14 }, { wch: 22 }, { wch: 60 }, { wch: 7 }, { wch: 12 }, { wch: 30 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Work');
    XLSX.writeFile(wb, `${person.name.replace(/[^\w-]+/g, '_')}_${month}.xlsx`);
  };

  const statusPill = (s: string) => (
    <span className={`px-2 py-0.5 text-[10px] font-bold rounded whitespace-nowrap ${ENTRY_STATUS[s]?.cls || 'bg-slate-100 text-slate-600'}`}>
      {ENTRY_STATUS[s]?.label || s}
    </span>
  );
  const cell = 'input text-xs w-full !py-1.5';
  const label = 'block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" onClick={onBack} aria-label="Back to folders" className="w-8 h-8 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-600 dark:text-slate-400 flex items-center justify-center shrink-0">
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Activity size={20} className="text-crm-blue" />
              <h1 className="text-xl font-black text-slate-950 dark:text-white">Daily Activities</h1>
              <ChevronRight size={16} className="text-slate-400" />
              <span className="text-lg font-bold text-crm-blue truncate">{isMine ? 'My work' : person.name}</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {person.name} · {person.employeeCode || '—'} · {roleLabel(person.role)} — press a date to see that day&apos;s work
              {isMine && canWrite ? '. Enter today\'s work in the form.' : '.'}
            </p>
          </div>
        </div>
        <button type="button" onClick={exportMonth} className="btn bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 font-bold text-xs gap-1.5 px-4 flex items-center rounded-xl">
          <Download size={14} /> Download Excel
        </button>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        {/* Calendar */}
        <section className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-xl shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <button type="button" onClick={() => goToMonth(shiftMonth(month, -1))} aria-label="Previous month" className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 flex items-center justify-center">
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-black text-slate-900 dark:text-white">{showMonth(month)}</span>
            <button type="button" onClick={() => goToMonth(shiftMonth(month, 1))} disabled={month >= monthOf(today)} aria-label="Next month" className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 flex items-center justify-center disabled:opacity-30 disabled:hover:bg-transparent">
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1.5 text-center">
            {WEEKDAYS.map((w) => (
              <div key={w} className="text-[10px] font-bold text-slate-400 uppercase py-1">{w}</div>
            ))}
            {Array.from({ length: leadingBlanks(month) }).map((_, i) => <div key={`b${i}`} />)}
            {Array.from({ length: daysInMonth(month) }).map((_, i) => {
              const day = `${month}-${String(i + 1).padStart(2, '0')}`;
              const rows = byDay.get(day) || [];
              const hours = rows.reduce((s, e) => s + (Number(e.hours) || 0), 0);
              const isFuture = day > today;
              const isToday = day === today;
              return (
                <button
                  key={day}
                  type="button"
                  disabled={isFuture}
                  onClick={() => pickDay(day)}
                  title={isFuture ? undefined : rows.length ? `${rows.length} row${rows.length === 1 ? '' : 's'} · ${fmtHours(hours)} h` : 'Nothing entered'}
                  className={`h-14 rounded-lg flex flex-col items-center justify-center text-sm font-bold transition-colors ${
                    isToday
                      ? 'bg-crm-blue text-white shadow hover:bg-crm-blue-hover'
                      : isFuture
                      ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                      : rows.length
                      ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  <span>{i + 1}</span>
                  {rows.length > 0 && <span className={`text-[10px] font-mono leading-none mt-1 ${isToday ? 'text-white/90' : ''}`}>{fmtHours(hours)}h</span>}
                </button>
              );
            })}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-[#2A3042] flex items-center justify-between gap-2 flex-wrap text-[10px] text-slate-400">
            <span className="inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-crm-blue" /> Today</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-emerald-100 dark:bg-emerald-900/40" /> Work entered</span>
              {loading && <span>Loading…</span>}
            </span>
            <span className="font-mono font-bold">{fmtHours(monthHours)} h this month</span>
          </div>
        </section>

        {/* Entry place (bottom): only the folder's own person, today only */}
        {isMine && canWrite ? (
          <section className="bg-white dark:bg-[#181B26] border-2 border-crm-blue/30 rounded-xl shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-black text-slate-950 dark:text-white flex items-center gap-2">
                <Plus size={15} className="text-crm-blue" /> Enter your work for today · {showDay(today)}
              </h3>
              <span className="text-[11px] text-slate-400">
                {justSaved ? (
                  <span className="font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"><Check size={12} /> Saved</span>
                ) : (
                  <>Today so far: <b className="font-mono">{fmtHours(todayHours)} h</b></>
                )}
              </span>
            </div>
            <div>
              <label className={label}>Work done *</label>
              <textarea className="input text-sm w-full resize-y min-h-[70px]" rows={3} maxLength={2000} placeholder="What did you work on?" value={draft.workDone} onChange={(e) => setDraft({ ...draft, workDone: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-[1fr_110px_150px] gap-3">
              <div className="col-span-2 sm:col-span-1">
                <label className={label}>Project (optional)</label>
                <select className="input text-sm w-full" value={draftProject} onChange={(e) => setDraftProject(e.target.value)}>
                  <option value="">No project / general work</option>
                  {projectChoices.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={label}>Hours *</label>
                <input className="input text-sm w-full" type="number" min={0.25} max={24} step={0.25} placeholder="e.g. 2" value={draft.hours} onChange={(e) => setDraft({ ...draft, hours: e.target.value })} />
              </div>
              <div>
                <label className={label}>Status</label>
                <select className="input text-sm w-full" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                  <option value="done">Done</option>
                  <option value="in_progress">In progress</option>
                  <option value="blocked">Blocked</option>
                </select>
              </div>
            </div>
            <div>
              <label className={label}>Remarks</label>
              <input className="input text-sm w-full" placeholder="Optional" maxLength={1000} value={draft.remarks} onChange={(e) => setDraft({ ...draft, remarks: e.target.value })} />
            </div>
            <div className="flex justify-end">
              <button type="button" disabled={saving} onClick={save} className="btn-primary text-xs px-5 font-bold flex items-center gap-1.5">
                <Plus size={13} /> {saving ? 'Saving…' : 'Save work'}
              </button>
            </div>
          </section>
        ) : (
          <div className="bg-slate-100/70 dark:bg-white/[0.03] border border-dashed border-slate-300 dark:border-[#2A3042] rounded-xl px-4 py-3 text-xs text-slate-500 inline-flex items-center gap-1.5 w-full">
            <Lock size={12} />
            {isMine ? 'You have view-only access to Daily Activities.' : `This is ${person.name}'s folder. Only ${person.name} can enter work here.`}
          </div>
        )}
      </div>

      {/* Popup: the pressed date's work */}
      <AnimatePresence>
        {dayOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => { setDayOpen(false); setEditingId(null); }}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(ev) => ev.stopPropagation()}
              role="dialog"
              aria-label={`Work on ${showDay(selectedDay)}`}
              className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 dark:border-[#2A3042]">
                <div>
                  <h3 className="font-black text-slate-950 dark:text-white flex items-center gap-2">
                    {selectedIsToday ? <Calendar size={16} className="text-crm-blue" /> : <Lock size={14} className="text-slate-400" />}
                    {showLongDay(selectedDay)}
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${selectedIsToday ? 'bg-crm-blue/10 text-crm-blue' : 'bg-slate-100 dark:bg-white/10 text-slate-500'}`}>
                      {selectedIsToday ? 'Today' : 'Locked'}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5 inline-flex items-center gap-1">
                    <User size={11} /> {person.name} · {dayRows.length} row{dayRows.length === 1 ? '' : 's'} · {fmtHours(dayHours)} h
                  </p>
                </div>
                <button type="button" onClick={() => { setDayOpen(false); setEditingId(null); }} aria-label="Close" className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 flex items-center justify-center"><X size={16} /></button>
              </div>
              <div className="overflow-auto">
                <table className="w-full text-xs min-w-[620px]">
                  <thead className="bg-slate-50 dark:bg-[#141722] sticky top-0">
                    <tr>
                      {['Project', 'Work done', 'Hours', 'Status', 'Remarks', ''].map((h) => (
                        <th key={h} className="px-3 py-2 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]">
                    {loading ? (
                      <tr><td colSpan={6} className="py-10 text-center text-slate-400">Loading…</td></tr>
                    ) : dayRows.length === 0 ? (
                      <tr><td colSpan={6} className="py-10 text-center text-slate-400">{selectedIsToday ? 'Nothing entered yet today.' : 'No work was entered on this day.'}</td></tr>
                    ) : (
                      dayRows.map((e) =>
                        editingId === e.id ? (
                          <tr key={e.id} className="bg-crm-blue/5">
                            <td className="px-3 py-2 align-top text-slate-500">{e.project?.name || '—'}</td>
                            <td className="px-3 py-2 align-top"><textarea className={`${cell} resize-y min-h-[34px]`} rows={1} maxLength={2000} autoFocus value={editDraft.workDone} onChange={(ev) => setEditDraft({ ...editDraft, workDone: ev.target.value })} /></td>
                            <td className="px-3 py-2 align-top w-24"><input className={cell} type="number" min={0.25} max={24} step={0.25} value={editDraft.hours} onChange={(ev) => setEditDraft({ ...editDraft, hours: ev.target.value })} /></td>
                            <td className="px-3 py-2 align-top w-32">
                              <select className={cell} value={editDraft.status} onChange={(ev) => setEditDraft({ ...editDraft, status: ev.target.value })}>
                                <option value="done">Done</option>
                                <option value="in_progress">In progress</option>
                                <option value="blocked">Blocked</option>
                              </select>
                            </td>
                            <td className="px-3 py-2 align-top"><input className={cell} placeholder="Optional" maxLength={1000} value={editDraft.remarks} onChange={(ev) => setEditDraft({ ...editDraft, remarks: ev.target.value })} /></td>
                            <td className="px-3 py-2 align-top whitespace-nowrap">
                              <button type="button" onClick={saveEdit} disabled={editSaving} className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20" title="Save"><Check size={14} /></button>
                              <button type="button" onClick={() => setEditingId(null)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10" title="Cancel"><X size={14} /></button>
                            </td>
                          </tr>
                        ) : (
                          <tr key={e.id}>
                            <td className="px-3 py-2.5 align-top whitespace-nowrap font-bold text-slate-600 dark:text-slate-300">{e.project?.name || <span className="font-normal text-slate-400">General</span>}</td>
                            <td className="px-3 py-2.5 text-slate-700 dark:text-slate-200 whitespace-pre-wrap align-top">{e.workDone}</td>
                            <td className="px-3 py-2.5 font-mono font-bold text-crm-blue align-top">{fmtHours(e.hours)}</td>
                            <td className="px-3 py-2.5 align-top">{statusPill(e.status)}</td>
                            <td className="px-3 py-2.5 text-slate-500 align-top">{e.remarks || '—'}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap align-top">
                              {canChange(e) ? (
                                <>
                                  <button type="button" onClick={() => { setEditingId(e.id); setEditDraft({ workDone: e.workDone, hours: String(e.hours), status: e.status, remarks: e.remarks || '' }); }} className="p-1.5 rounded-lg text-crm-blue hover:bg-crm-blue/10" title="Edit"><Pencil size={13} /></button>
                                  {canRemoveOwn && (
                                    <button type="button" onClick={() => remove(e)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20" title="Delete"><Trash2 size={13} /></button>
                                  )}
                                </>
                              ) : (
                                <span title={e.workDate === today ? 'Only the person who entered it can change this row' : 'Earlier days are locked'} className="inline-flex p-1.5 text-slate-300 dark:text-slate-600"><Lock size={13} /></span>
                              )}
                            </td>
                          </tr>
                        ),
                      )
                    )}
                  </tbody>
                </table>
              </div>
              {!selectedIsToday && (
                <p className="px-5 py-3 border-t border-slate-100 dark:border-[#2A3042] text-[11px] text-slate-400 inline-flex items-center gap-1.5">
                  <Lock size={11} /> Earlier days are locked and cannot be changed.
                </p>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
