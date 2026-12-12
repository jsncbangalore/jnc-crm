/** Content of a marketing project: the monthly package, the calendar, the customer's approval and the monthly report. */
import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, FileText, Image as ImageIcon, Link2, Package, Pencil, Plus, Trash2, X } from 'lucide-react';
import { fetchPrivateFile, projectsApi } from '../../services/api';
import { todayLocal } from '../../utils/billTotals';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, Field, Loading, control, dayOf, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { Person } from './projectUi';
import { FormModal, Nothing, Pill, Saved, Tone, box, heading, iconBtn, linkBtn, monthName, monthOf, moveMonth, soft, useForm, usePeople, useTab } from './workUi';

export const CONTENT_KIND: Record<string, [string, string]> = {
  post: ['Post', 'Posts'], reel: ['Reel', 'Reels'], story: ['Story', 'Stories'], video: ['Video', 'Videos'], blog: ['Blog article', 'Blog articles'], ad: ['Ad', 'Ads'], email: ['Email', 'Emails'], report: ['Report', 'Reports'], other: ['Other', 'Other work'],
};
const STATUS: [string, string, Tone][] = [
  ['idea', 'Idea', 'grey'], ['design', 'In design', 'blue'], ['approval', 'Waiting for customer', 'amber'], ['change', 'Change wanted', 'red'], ['approved', 'Approved', 'green'], ['posted', 'Posted', 'green'],
];
const PLATFORMS = ['Instagram', 'Facebook', 'LinkedIn', 'YouTube', 'X', 'Google', 'WhatsApp', 'Website'];
const full = `${control} w-full`;
const statusOf = (s: string) => STATUS.find(([k]) => k === s) || STATUS[0];
const firstLine = (s: string) => s.split('\n')[0];

interface Pic {
  id: string;
  name: string;
  mimeType: string;
}
interface Content {
  id: string;
  kind: string;
  title: string;
  text: string | null;
  platform: string | null;
  link: string | null;
  day: string | null;
  status: string;
  assigneeId: string | null;
  assignee: Person | null;
  customerNote: string | null;
  answeredBy: string | null;
  answeredAt: string | null;
  postedLink: string | null;
  files: Pic[];
  canRemove: boolean;
}
interface ContentData {
  items: Content[];
  packages: { kind: string; perMonth: number }[];
  token: string | null;
  canPackage: boolean;
}

/** A picture that only people of the project can open */
export function PrivatePicture({ url, name, className = '' }: { url: string; name: string; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    let made = '';
    fetchPrivateFile(url)
      .then((file) => {
        if (!live) return;
        made = URL.createObjectURL(file);
        setSrc(made);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  return src ? <img src={src} alt={name} className={className} /> : <span className={`block bg-slate-200 dark:bg-[#2A3042] ${className}`} />;
}

function ContentModal({ projectId, item, day, people, onClose, onSaved }: { projectId: string; item: Content | null; day: string; people: Person[]; onClose: () => void; onSaved: (message: string) => void }) {
  const { form, set, dirty } = useForm({
    kind: item?.kind || 'post', title: item?.title || '', text: item?.text || '', platform: item?.platform || '', link: item?.link || '', day: item ? item.day || '' : day, status: item?.status || 'idea', assigneeId: item?.assigneeId || '', postedLink: item?.postedLink || '',
  });
  const [old, setOld] = useState(item?.files || []);
  const [fresh, setFresh] = useState<File[]>([]);
  // Kept after the first save, so a failed picture does not add the post a second time
  const [savedId, setSavedId] = useState(item?.id || '');

  const save = async () => {
    if (!form.title.trim()) return 'Enter a title.';
    let id = savedId;
    // Pictures first: a post waiting for the customer must not be shown without them
    if (id) {
      for (const f of (item?.files || []).filter((x) => !old.some((o) => o.id === x.id))) await projectsApi.removeFile(projectId, f.id).catch((e) => { if (e?.response?.status !== 404) throw e; });
    } else {
      id = (await projectsApi.addContent(projectId, { ...form, status: 'idea' })).data.id;
      setSavedId(id);
    }
    const left = [...fresh];
    while (left.length) {
      await projectsApi.addFile(projectId, left[0], id);
      left.shift();
      setFresh([...left]);
    }
    const { data } = await projectsApi.changeContent(projectId, id, form);
    onSaved(item?.status === 'approved' && data.status === 'approval' ? 'Saved. The customer approved the old version, so it waits for approval again.' : 'Saved.');
  };

  return (
    <FormModal title={item ? 'Change content' : 'New content'} icon={<CalendarDays size={20} />} width="max-w-2xl" dirty={dirty || fresh.length > 0 || old.length !== (item?.files.length || 0)} onSave={save} onClose={savedId && !item ? () => onSaved('Saved without all pictures.') : onClose}>
      {item?.customerNote && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-500/10 dark:text-red-100">{item.answeredBy}: {item.customerNote}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" wide><input maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} className={full} /></Field>
        <Field label="Kind"><select value={form.kind} onChange={(e) => set({ kind: e.target.value })} className={full}>{Object.entries(CONTENT_KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Platform">
          <input list="content-platforms" maxLength={60} value={form.platform} onChange={(e) => set({ platform: e.target.value })} className={full} />
          <datalist id="content-platforms">{PLATFORMS.map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field label="Day"><input type="date" value={form.day} onChange={(e) => set({ day: e.target.value })} className={full} /></Field>
        <Field label="Status"><select value={form.status} onChange={(e) => set({ status: e.target.value })} className={full}>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Text for the post" wide><textarea rows={4} maxLength={6000} value={form.text} onChange={(e) => set({ text: e.target.value })} className={full} /></Field>
        <div className="space-y-2 text-sm sm:col-span-2">
          <p className="font-semibold text-slate-800 dark:text-slate-200">Pictures or PDF</p>
          <div className="flex flex-wrap gap-2">
            {old.map((f) => (
              <span key={f.id} className="relative">
                {f.mimeType.startsWith('image/') ? <PrivatePicture url={`/api/v1/projects/${projectId}/files/${f.id}`} name={f.name} className="h-20 w-20 rounded-lg object-cover" /> : <span className={`${box} flex h-20 w-28 items-center !p-2 text-xs`}><FileText size={16} className="mr-1 shrink-0" /> <span className="truncate">{f.name}</span></span>}
                <button type="button" onClick={() => setOld(old.filter((x) => x.id !== f.id))} aria-label={`Remove ${f.name}`} className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-300 bg-white p-1 text-slate-800 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-white"><X size={12} /></button>
              </span>
            ))}
          </div>
          {fresh.map((f, i) => (
            <p key={i} className="flex items-center gap-2 text-slate-800 dark:text-slate-200"><ImageIcon size={14} aria-hidden="true" /> <span className="min-w-0 truncate">{f.name}</span> <button type="button" onClick={() => setFresh(fresh.filter((_, n) => n !== i))} aria-label={`Remove ${f.name}`} className={iconBtn}><X size={13} /></button></p>
          ))}
          <label className={`${plainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
            Add file
            <input type="file" multiple accept="image/jpeg,image/png,application/pdf" className="sr-only" onChange={(e) => { setFresh([...fresh, ...Array.from(e.target.files || [])]); e.target.value = ''; }} />
          </label>
        </div>
        <Field label="Link to the design or video" hint="Canva, Drive, YouTube"><input type="url" maxLength={1000} value={form.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" className={full} /></Field>
        <Field label="Person">
          <select value={form.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })} className={full}>
            <option value="">Nobody yet</option>
            {form.assigneeId && !people.some((p) => p.id === form.assigneeId) && <option value={form.assigneeId}>{item?.assignee?.name || 'Former user'}</option>}
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        {form.status === 'posted' && <Field label="Link to the posted page" wide hint="It is printed in the monthly report."><input type="url" maxLength={1000} value={form.postedLink} onChange={(e) => set({ postedLink: e.target.value })} placeholder="https://" className={full} /></Field>}
      </div>
    </FormModal>
  );
}

function PackageModal({ projectId, packages, onClose, onSaved }: { projectId: string; packages: ContentData['packages']; onClose: () => void; onSaved: () => void }) {
  const { form, set, dirty } = useForm<Record<string, string>>(Object.fromEntries(Object.keys(CONTENT_KIND).map((k) => [k, String(packages.find((p) => p.kind === k)?.perMonth || '')])));
  const save = async () => {
    const lines = Object.entries(form).filter(([, n]) => n !== '' && Number(n) !== 0).map(([kind, n]) => ({ kind, perMonth: Number(n) }));
    if (lines.some((l) => !Number.isInteger(l.perMonth) || l.perMonth < 0)) return 'Enter whole numbers.';
    await projectsApi.savePackage(projectId, lines);
    onSaved();
  };
  return (
    <FormModal title="Monthly package" icon={<Package size={20} />} dirty={dirty} onSave={save} onClose={onClose}>
      <p className={`text-sm ${soft}`}>What the customer gets every month. Leave the others empty.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Object.entries(CONTENT_KIND).map(([k, [, l]]) => <Field key={k} label={l}><input type="number" min="0" max="1000" inputMode="numeric" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} className={full} /></Field>)}
      </div>
    </FormModal>
  );
}

/** Saves the report as a PDF file on this computer */
function ReportModal({ projectId, projectName, month: start, onClose }: { projectId: string; projectName: string; month: string; onClose: () => void }) {
  const { form, set } = useForm({ month: start, note: '' });
  const save = async () => {
    try {
      const { data } = await projectsApi.report(projectId, form);
      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Report ${projectName} ${form.month}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      return 'The report could not be made. Try again.';
    }
    onClose();
  };
  return (
    <FormModal title="Monthly report" icon={<FileText size={20} />} label="Download PDF" onSave={save} onClose={onClose}>
      <p className={`text-sm ${soft}`}>For the customer: work done, what was posted, and the results of the campaigns.</p>
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
        <button type="button" onClick={() => set({ month: moveMonth(form.month, -1) })} aria-label="Month before" className={plainBtn}><ChevronLeft size={15} /></button>
        <span className="w-36 text-center">{monthName(form.month)}</span>
        <button type="button" onClick={() => set({ month: moveMonth(form.month, 1) })} aria-label="Next month" className={plainBtn}><ChevronRight size={15} /></button>
      </div>
      <Field label="Summary" hint="Optional. Your own words at the top of the report."><textarea rows={4} maxLength={3000} value={form.note} onChange={(e) => set({ note: e.target.value })} className={full} /></Field>
    </FormModal>
  );
}

function ApprovalLink({ projectId, token, waiting, onChanged, onError }: { projectId: string; token: string | null; waiting: number; onChanged: () => void; onError: (message: string) => void }) {
  const [copied, setCopied] = useState(false);
  const url = token ? `${window.location.origin}/approve/${token}` : '';
  const act = async (action: 'make' | 'renew' | 'stop') => {
    if (action !== 'make') {
      const yes = await askConfirm({ title: action === 'renew' ? 'Make a new link?' : 'Turn the link off?', text: 'The old link stops working at once.', yes: action === 'renew' ? 'New link' : 'Turn off', danger: true });
      if (!yes) return;
    }
    try {
      await projectsApi.approvalLink(projectId, action);
      setCopied(false);
      onChanged();
    } catch (err) {
      onError(serverMessage(err, 'The link could not be changed.'));
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      onError('The link could not be copied. Select it and copy it yourself.');
    }
  };
  return (
    <section className={box}>
      <h2 className={heading}>Customer approval</h2>
      <p className={`mt-1 text-sm ${soft}`}>The customer opens this link without login and clicks Approve or Change. It shows everything that waits for the customer{waiting ? `: now ${waiting}` : '. Now nothing waits'}.</p>
      {token ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input readOnly aria-label="Approval link" value={url} onFocus={(e) => e.target.select()} className={`${control} min-w-0 flex-1 basis-56`} />
          <button type="button" onClick={copy} className={mainBtn}>{copied ? 'Copied' : 'Copy link'}</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(`Please check and approve: ${url}`)}`} target="_blank" rel="noreferrer" className={plainBtn}>WhatsApp</a>
          <button type="button" onClick={() => act('renew')} className={`text-sm ${linkBtn}`}>New link</button>
          <button type="button" onClick={() => act('stop')} className={`text-sm ${linkBtn}`}>Turn off</button>
        </div>
      ) : (
        <button type="button" onClick={() => act('make')} className={`mt-3 ${plainBtn}`}><Link2 size={15} /> Make the link</button>
      )}
    </section>
  );
}

export function ProjectContent({ projectId, projectName, write, onChanged }: { projectId: string; projectName: string; write: boolean; onChanged: () => void }) {
  const call = useCallback(() => projectsApi.content(projectId), [projectId]);
  const { data, error, setError, reload, change } = useTab<ContentData>(call, 'The content of this project could not be loaded.');
  const people = usePeople(write);
  const today = todayLocal();
  const [month, setMonth] = useState(monthOf(today));
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [edit, setEdit] = useState<{ item: Content | null; day: string } | null>(null);
  const [open, setOpen] = useState<'package' | 'report' | null>(null);
  const [notice, setNotice] = useState('');
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading the content" />;

  const saved = (message: string) => {
    setEdit(null);
    setOpen(null);
    setNotice(message);
    void reload();
    onChanged();
  };
  const run = async (fn: () => Promise<unknown>, failed: string) => {
    setNotice('');
    if (await change(fn, failed)) onChanged();
  };
  const inMonth = data.items.filter((i) => i.day && monthOf(i.day) === month);
  const noDay = data.items.filter((i) => !i.day);
  const done = (kind: string) => inMonth.filter((i) => i.kind === kind && i.status === 'posted').length;
  const remove = async (i: Content) => {
    if (await askConfirm({ title: 'Delete this content?', text: `${i.title}\n\nIts pictures are deleted too.`, yes: 'Delete', danger: true })) await run(() => projectsApi.removeContent(projectId, i.id), 'It could not be deleted.');
  };

  const row = (i: Content) => (
    <li key={i.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-3">
      {i.files.find((f) => f.mimeType.startsWith('image/')) && <PrivatePicture url={`/api/v1/projects/${projectId}/files/${i.files.find((f) => f.mimeType.startsWith('image/'))!.id}`} name="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />}
      <div className="min-w-0 flex-1 basis-52">
        <p className="break-words font-semibold">{i.title}</p>
        {i.text && <p className={`line-clamp-2 break-words text-xs ${soft}`}>{firstLine(i.text)}</p>}
        {i.customerNote && <p className={`break-words text-xs ${i.status === 'change' ? 'font-semibold text-red-700 dark:text-red-300' : soft}`}>{i.answeredBy}: {i.customerNote}</p>}
        <p className={`text-xs ${soft}`}>
          {[i.day && dayOf(i.day), CONTENT_KIND[i.kind]?.[0], i.platform, i.assignee?.name, i.status === 'approved' && i.answeredBy && `approved by ${i.answeredBy}`].filter(Boolean).join(' · ')}
          {i.link && <> · <a href={i.link} target="_blank" rel="noreferrer" className={linkBtn}>Design</a></>}
          {i.postedLink && <> · <a href={i.postedLink} target="_blank" rel="noreferrer" className={linkBtn}>Posted page</a></>}
        </p>
      </div>
      {write ? (
        <span className="flex items-center gap-1">
          <select aria-label={`Status of ${i.title}`} value={i.status} onChange={(e) => run(() => projectsApi.changeContent(projectId, i.id, { status: e.target.value }), 'It could not be changed.')} className={`${control} !py-1`}>
            {STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button type="button" onClick={() => setEdit({ item: i, day: '' })} aria-label={`Change ${i.title}`} className={`${iconBtn} hover:text-crm-blue`}><Pencil size={14} /></button>
          {i.canRemove && <button type="button" onClick={() => remove(i)} aria-label={`Delete ${i.title}`} className={`${iconBtn} hover:text-red-600`}><Trash2 size={14} /></button>}
        </span>
      ) : (
        <Pill tone={statusOf(i.status)[2]}>{statusOf(i.status)[1]}</Pill>
      )}
    </li>
  );
  const list = 'divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100';

  // Monday first
  const first = new Date(`${month}-01T00:00:00Z`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array<null>((first.getUTCDay() + 6) % 7).fill(null), ...Array.from({ length: days }, (_, n) => `${month}-${String(n + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const packages = Object.keys(CONTENT_KIND).flatMap((k) => data.packages.filter((p) => p.kind === k));

  return (
    <div className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      <Saved>{notice}</Saved>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <button type="button" onClick={() => setMonth(moveMonth(month, -1))} aria-label="Month before" className={plainBtn}><ChevronLeft size={15} /></button>
          <span className="w-36 text-center">{monthName(month)}</span>
          <button type="button" onClick={() => setMonth(moveMonth(month, 1))} aria-label="Next month" className={plainBtn}><ChevronRight size={15} /></button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setView(view === 'list' ? 'calendar' : 'list')} className={`${plainBtn} max-md:hidden`}>{view === 'list' ? 'Calendar' : 'List'}</button>
          <button type="button" onClick={() => setOpen('report')} className={plainBtn}>Monthly report</button>
          {write && <button type="button" onClick={() => setEdit({ item: null, day: month === monthOf(today) ? today : `${month}-01` })} className={mainBtn}><Plus size={15} /> New content</button>}
        </div>
      </div>

      {(data.packages.length > 0 || (data.canPackage && write)) && (
        <section className={`${box} flex flex-wrap items-center gap-x-6 gap-y-2`}>
          <h2 className={heading}>Package</h2>
          {packages.map((p) => (
            <span key={p.kind} className="text-sm text-slate-900 dark:text-slate-100">
              {CONTENT_KIND[p.kind]?.[1]}: <strong className={done(p.kind) >= p.perMonth ? 'text-emerald-800 dark:text-emerald-300' : ''}>{done(p.kind)} of {p.perMonth}</strong> posted
            </span>
          ))}
          {data.canPackage && write && <button type="button" onClick={() => setOpen('package')} className={`text-sm ${linkBtn}`}>{data.packages.length ? 'Change' : 'Enter what the customer gets every month'}</button>}
        </section>
      )}

      {view === 'calendar' && (
        <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#141722] md:block">
          <div className={`grid grid-cols-7 ${theadText}`}>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="px-2 py-1.5">{d}</span>)}</div>
          <div className="grid grid-cols-7">
            {cells.map((d, n) => (
              <div key={d || `empty${n}`} className="min-h-24 min-w-0 border-r border-t border-slate-200 p-1.5 text-xs dark:border-[#2A3042]">
                {d && (
                  <>
                    <span className="flex items-center justify-between">
                      <span className={d === today ? 'rounded-full bg-crm-blue px-1.5 font-bold text-white' : soft}>{Number(d.slice(8))}</span>
                      {write && <button type="button" onClick={() => setEdit({ item: null, day: d })} aria-label={`New content on ${dayOf(d)}`} className="text-slate-500 hover:text-crm-blue"><Plus size={13} /></button>}
                    </span>
                    {inMonth.filter((i) => i.day === d).map((i) => (
                      <button key={i.id} type="button" disabled={!write} onClick={() => setEdit({ item: i, day: '' })} title={`${i.title}, ${statusOf(i.status)[1]}`} className="mt-1 block w-full text-left">
                        <span className="block truncate font-semibold text-slate-900 dark:text-slate-100">{i.title}</span>
                        <span className="flex overflow-hidden rounded-full"><Pill tone={statusOf(i.status)[2]}>{i.status === 'approval' ? 'Waiting' : statusOf(i.status)[1]}</Pill></span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className={view === 'calendar' ? 'md:hidden' : ''}>
        {inMonth.length ? <ul className={list}>{inMonth.map(row)}</ul> : <Nothing>Nothing planned in {monthName(month)}.</Nothing>}
      </div>
      {noDay.length > 0 && (
        <section className="space-y-2">
          <h2 className={heading}>Without a day</h2>
          <ul className={list}>{noDay.map(row)}</ul>
        </section>
      )}
      {write && <ApprovalLink projectId={projectId} token={data.token} waiting={data.items.filter((i) => i.status === 'approval').length} onChanged={() => void reload()} onError={setError} />}

      {edit && <ContentModal projectId={projectId} item={edit.item} day={edit.day} people={people} onClose={() => setEdit(null)} onSaved={saved} />}
      {open === 'package' && <PackageModal projectId={projectId} packages={data.packages} onClose={() => setOpen(null)} onSaved={() => saved('Saved.')} />}
      {open === 'report' && <ReportModal projectId={projectId} projectName={projectName} month={month} onClose={() => setOpen(null)} />}
    </div>
  );
}

const theadText = 'bg-slate-50 text-xs font-bold text-slate-700 dark:bg-[#181B26] dark:text-slate-300';
