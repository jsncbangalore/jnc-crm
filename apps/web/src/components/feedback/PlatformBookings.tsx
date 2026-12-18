/**
 * Platform Feedback > Bookings: the calls and video meetings customers booked, day by day.
 * Mark one done or cancel it, add the meeting link for a video meeting (the customer sees it), keep a team note,
 * and set the booking hours.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Check, Clock, MessageSquare, Phone, Video, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { platformBookingsApi } from '../../services/api';
import { serverMessage } from '../../utils/billTotals';
import { control, mainBtn, plainBtn } from '../inventory/inventoryUi';
import { useCompanyPanel } from '../platform/CompanyPanel';
import { useLive } from './Chat';

interface Booking { id: string; way: string; phone: string | null; startsAt: string; problem: string; status: string; link: string | null; teamNote: string | null; feedbackId: string | null; cancelledBy: string | null; userName: string; userEmail: string | null; tenant: { id: string; name: string; code: string } }
const tz = { timeZone: 'Asia/Kolkata' } as const;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const box = 'rounded-2xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#181B26]';

export default function PlatformBookings({ onCount }: { onCount?: (n: number) => void }) {
  const [when, setWhen] = useState('upcoming');
  const [items, setItems] = useState<Booking[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    platformBookingsApi.list(when).then((r) => { setItems(r.data.items); onCount?.(r.data.upcoming); setError(''); }).catch((e) => setError(serverMessage(e, 'The bookings could not be loaded.')));
  }, [when, onCount]);
  useEffect(load, [load]);
  useLive(load, 30000);

  const byDay: [string, Booking[]][] = [];
  for (const b of items || []) {
    const d = new Date(b.startsAt).toLocaleDateString('en-IN', { ...tz, weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' });
    if (byDay[byDay.length - 1]?.[0] !== d) byDay.push([d, []]);
    byDay[byDay.length - 1][1].push(b);
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="When" className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#2A3042] dark:bg-[#181B26]">
          {[['upcoming', 'Upcoming'], ['past', 'Done and past'], ['all', 'All']].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={when === k} onClick={() => setWhen(k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${when === k ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}>{l}</button>
          ))}
        </nav>
        <HoursEditor />
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {items === null ? <p className="text-sm text-slate-500">Loading</p> : !items.length ? (
        <p className={`${box} p-5 text-sm text-slate-600 dark:text-slate-400`}>{when === 'upcoming' ? 'No bookings coming up.' : 'No bookings here.'}</p>
      ) : byDay.map(([d, list]) => (
        <section key={d} aria-label={d}>
          <h2 className="mb-2 text-sm font-bold text-slate-700 dark:text-slate-300">{d}</h2>
          <ul className="space-y-2">{list.map((b) => <Row key={b.id} b={b} onSaved={load} />)}</ul>
        </section>
      ))}
    </div>
  );
}

function Row({ b, onSaved }: { b: Booking; onSaved: () => void }) {
  const panel = useCompanyPanel();
  const [link, setLink] = useState(b.link || '');
  const [note, setNote] = useState(b.teamNote || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (data: { status?: string; link?: string; teamNote?: string }, ask?: string) => {
    if (ask && !window.confirm(ask)) return;
    setBusy(true); setError('');
    try { await platformBookingsApi.change(b.id, data); onSaved(); } catch (e) { setError(serverMessage(e, 'It could not be saved.')); } finally { setBusy(false); }
  };
  const time = new Date(b.startsAt).toLocaleTimeString('en-IN', { ...tz, hour: 'numeric', minute: '2-digit' });
  const soon = b.status === 'booked' && Math.abs(new Date(b.startsAt).getTime() - Date.now()) < 3600000;
  const changed = link !== (b.link || '') || note !== (b.teamNote || '');
  return (
    <li className={`${box} p-4 ${soon ? 'ring-2 ring-amber-400' : ''}`}>
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-crm-blue/10 text-crm-blue" aria-hidden="true">{b.way === 'call' ? <Phone size={18} /> : <Video size={18} />}</span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-base font-bold text-slate-900 dark:text-white">{time}</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{b.way === 'call' ? 'Phone call' : 'Video meeting'}</span>
            {soon && <span className="rounded-full bg-amber-400 px-2 text-xs font-bold leading-5 text-amber-950">Now</span>}
            {b.status !== 'booked' && <span className={`rounded-full px-2 text-xs font-bold leading-5 ${b.status === 'done' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300'}`}>{b.status === 'done' ? 'Done' : `Cancelled${b.cancelledBy === 'customer' ? ' by the customer' : ''}`}</span>}
          </p>
          <p className="mt-0.5 text-slate-700 dark:text-slate-300">
            {b.userName} · <button type="button" onClick={() => panel.open(b.tenant.id)} className="inline-flex items-center gap-1 font-semibold text-crm-blue hover:underline"><Building2 size={12} aria-hidden="true" /> {b.tenant.name}</button>
            {b.phone && <> · <a href={`tel:${b.phone.replace(/\s/g, '')}`} className="font-semibold text-crm-blue hover:underline">{b.phone}</a></>}
            {b.userEmail && <span className="break-all text-slate-500"> · {b.userEmail}</span>}
          </p>
          <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-slate-800 dark:bg-white/5 dark:text-slate-200">{b.problem}</p>
          {b.feedbackId && <Link to={`/platform/feedback?id=${b.feedbackId}`} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-crm-blue hover:underline"><MessageSquare size={12} aria-hidden="true" /> Open their chat</Link>}
        </div>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {b.way === 'video' && (
          <div>
            <label htmlFor={`bk-link-${b.id}`} className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">Meeting link (the customer sees it)</label>
            <input id={`bk-link-${b.id}`} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/..." className={`${control} w-full`} />
          </div>
        )}
        <div className={b.way === 'video' ? '' : 'md:col-span-2'}>
          <label htmlFor={`bk-note-${b.id}`} className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">Note for the team</label>
          <input id={`bk-note-${b.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was done, what is next" className={`${control} w-full`} />
        </div>
      </div>
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {changed && <button type="button" disabled={busy} onClick={() => void save({ link: b.way === 'video' ? link.trim() : undefined, teamNote: note.trim() })} className={mainBtn}>Save</button>}
        {b.status === 'booked' && <button type="button" disabled={busy} onClick={() => void save({ status: 'done', teamNote: note.trim() })} className={plainBtn}><Check size={15} aria-hidden="true" /> Done</button>}
        {b.status === 'booked' && <button type="button" disabled={busy} onClick={() => void save({ status: 'cancelled' }, `Cancel ${b.userName}'s booking? Tell them in their chat why.`)} className={plainBtn}><X size={15} aria-hidden="true" /> Cancel it</button>}
        {b.status !== 'booked' && new Date(b.startsAt).getTime() > Date.now() && <button type="button" disabled={busy} onClick={() => void save({ status: 'booked' })} className={plainBtn}>Book again</button>}
      </div>
    </li>
  );
}

/** The days and hours customers can book */
function HoursEditor() {
  const [open, setOpen] = useState(false);
  const [h, setH] = useState<{ days: number[]; from: number; to: number; text: string } | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { platformBookingsApi.hours().then((r) => setH(r.data)).catch(() => undefined); }, []);
  if (!h) return null;
  const save = async () => {
    try { setH((await platformBookingsApi.setHours({ days: h.days, from: h.from, to: h.to })).data); setMsg('Saved.'); setOpen(false); } catch (e) { setMsg(serverMessage(e, 'The hours could not be saved.')); }
  };
  const hourOpts = Array.from({ length: 25 }, (_, i) => i);
  const label = (x: number) => `${x % 12 || 12}${x < 12 || x === 24 ? ' am' : ' pm'}`;
  return (
    <div className="ml-auto">
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setMsg(''); }} className={plainBtn}><Clock size={15} aria-hidden="true" /> Booking hours: {h.text}</button>
      ) : (
        <div className={`${box} space-y-3 p-4`} role="group" aria-label="Booking hours">
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => (
              <label key={d} className={`cursor-pointer rounded-lg border px-2.5 py-1 text-sm font-semibold ${h.days.includes(i) ? 'border-crm-blue bg-crm-blue text-white' : 'border-slate-300 text-slate-700 dark:border-[#2A3042] dark:text-slate-300'}`}>
                <input type="checkbox" className="sr-only" checked={h.days.includes(i)} onChange={() => setH({ ...h, days: h.days.includes(i) ? h.days.filter((x) => x !== i) : [...h.days, i] })} />{d}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="bh-from">From</label>
            <select id="bh-from" value={h.from} onChange={(e) => setH({ ...h, from: Number(e.target.value) })} className={control}>{hourOpts.slice(0, 24).map((x) => <option key={x} value={x}>{label(x)}</option>)}</select>
            <label htmlFor="bh-to">to</label>
            <select id="bh-to" value={h.to} onChange={(e) => setH({ ...h, to: Number(e.target.value) })} className={control}>{hourOpts.slice(1).map((x) => <option key={x} value={x}>{label(x)}</option>)}</select>
            <span className="text-slate-500">India time</span>
          </div>
          {msg && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{msg}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} className={plainBtn}>Cancel</button><button type="button" onClick={() => void save()} className={mainBtn}>Save the hours</button></div>
        </div>
      )}
      {msg === 'Saved.' && !open && <span role="status" className="ml-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">Saved.</span>}
    </div>
  );
}
