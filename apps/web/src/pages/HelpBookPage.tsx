/**
 * Settings > Help > Book a time: choose a free 30-minute time, a phone call or a video meeting, and what it is about.
 * Your bookings are listed on top; an upcoming one can be cancelled, and a video meeting shows its link once the team adds it.
 * ?problem= fills in what it is about (from the helper), ?chat= links it to a chat.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck, CalendarClock, Phone, Video } from 'lucide-react';
import HelpHeader from '../components/feedback/HelpHeader';
import { control, mainBtn, plainBtn } from '../components/inventory/inventoryUi';
import { bookingsApi } from '../services/api';
import { serverMessage } from '../utils/billTotals';
import { useAuth } from '../contexts/AuthContext';

interface Booking { id: string; way: string; phone: string | null; startsAt: string; problem: string; status: string; link: string | null; feedbackId: string | null; cancelledBy: string | null }
interface Slots { days: { date: string; slots: { at: string; free: boolean }[] }[]; text: string }

const box = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3042] dark:bg-[#181B26]';
const tz = { timeZone: 'Asia/Kolkata' } as const;
const dayLabel = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString('en-IN', { ...tz, weekday: 'short', day: '2-digit', month: 'short' });
const timeLabel = (d: string) => new Date(d).toLocaleTimeString('en-IN', { ...tz, hour: 'numeric', minute: '2-digit' });
const full = (d: string) => new Date(d).toLocaleString('en-IN', { ...tz, weekday: 'long', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function HelpBookPage() {
  const { user, isImpersonating } = useAuth();
  const [params] = useSearchParams();
  const [slots, setSlots] = useState<Slots | null>(null);
  const [mine, setMine] = useState<Booking[] | null>(null);
  const [day, setDay] = useState('');
  const [at, setAt] = useState('');
  const [way, setWay] = useState<'call' | 'video'>('call');
  const [phone, setPhone] = useState((user as any)?.phone || '');
  const [problem, setProblem] = useState(params.get('problem') || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Booking | null>(null);

  const load = useCallback(() => {
    bookingsApi.slots().then((r) => { setSlots(r.data); setDay((d) => d || r.data.days.find((x: any) => x.slots.some((s: any) => s.free))?.date || ''); }).catch((e) => setError(serverMessage(e, 'The free times could not be loaded.')));
    bookingsApi.mine().then((r) => setMine(r.data.items)).catch(() => setMine([]));
  }, []);
  useEffect(load, [load]);

  const book = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!at) return setError('Choose a free time.');
    if (way === 'call' && !phone.trim()) return setError('Write the phone number the CRM team should call.');
    if (!problem.trim()) return setError('Write in a few words what it is about.');
    setBusy(true); setError('');
    try {
      const { data } = await bookingsApi.book({ startsAt: at, way, ...(way === 'call' ? { phone: phone.trim() } : {}), problem: problem.trim(), ...(params.get('chat') ? { feedbackId: params.get('chat')! } : {}) });
      setDone(data); setAt(''); load();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { setError(serverMessage(err, 'The time could not be booked. Please try again.')); load(); } finally { setBusy(false); }
  };
  const cancel = async (b: Booking) => {
    if (!window.confirm(`Cancel the ${b.way === 'call' ? 'call' : 'video meeting'} on ${full(b.startsAt)}?`)) return;
    try { await bookingsApi.cancel(b.id); load(); if (done?.id === b.id) setDone(null); } catch (err) { setError(serverMessage(err, 'It could not be cancelled.')); }
  };

  const now = Date.now();
  const upcoming = (mine || []).filter((b) => b.status === 'booked' && new Date(b.startsAt).getTime() > now - 3600000);
  const earlier = (mine || []).filter((b) => !upcoming.includes(b));
  const today = slots?.days.find((d) => d.date === day);

  return (
    <div className="space-y-5">
      <HelpHeader title="Book a time with the CRM team" text={`Choose a free time. The CRM team calls you, or meets you in a video meeting, and solves it with you.${slots?.text ? ` Times: ${slots.text}.` : ''}`} />

      {done && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
          <CalendarCheck size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p><b>Booked: {full(done.startsAt)}.</b> {done.way === 'call' ? `The CRM team calls you on ${done.phone}.` : 'The meeting link appears here before the time.'} You can cancel it below.</p>
        </div>
      )}

      {upcoming.length > 0 && (
        <section className={box} aria-labelledby="bk-yours">
          <h2 id="bk-yours" className="text-base font-bold text-slate-900 dark:text-white">Your bookings</h2>
          <ul className="mt-3 space-y-2">
            {upcoming.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-[#2A3042]">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-crm-blue/10 text-crm-blue" aria-hidden="true">{b.way === 'call' ? <Phone size={16} /> : <Video size={16} />}</span>
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-bold text-slate-900 dark:text-white">{full(b.startsAt)}</span>
                  <span className="block text-slate-600 dark:text-slate-400">{b.way === 'call' ? `Phone call to ${b.phone}` : 'Video meeting'} · {b.problem.slice(0, 80)}</span>
                </span>
                {b.way === 'video' && (b.link ? <a href={b.link} target="_blank" rel="noopener noreferrer" className={mainBtn}><Video size={15} aria-hidden="true" /> Join the meeting</a> : <span className="text-xs text-slate-500">Link comes before the time</span>)}
                {!isImpersonating && <button type="button" onClick={() => void cancel(b)} className={plainBtn}>Cancel</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {isImpersonating ? <p className={`${box} text-sm`}>You are inside this company as the CRM team: only the person themself can book.</p> : (
        <form onSubmit={book} noValidate className={`${box} space-y-5`} aria-label="Book a time">
          <div>
            <p className="mb-2 text-sm font-bold text-slate-900 dark:text-white">1. Choose a day</p>
            {slots === null ? <p className="text-sm text-slate-500">Loading</p> : !slots.days.length ? <p className="text-sm text-slate-600">No free times in the next two weeks. Please write in the chat instead.</p> : (
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Day">
                {slots.days.map((d) => {
                  const free = d.slots.filter((s) => s.free).length;
                  return (
                    <button key={d.date} type="button" role="radio" aria-checked={day === d.date} disabled={!free} onClick={() => { setDay(d.date); setAt(''); }}
                      className={`shrink-0 rounded-xl border px-3 py-2 text-left text-sm disabled:opacity-40 ${day === d.date ? 'border-crm-blue bg-crm-blue text-white' : 'border-slate-300 hover:border-crm-blue dark:border-[#2A3042] dark:text-slate-200'}`}>
                      <span className="block font-bold">{dayLabel(d.date)}</span><span className={`block text-xs ${day === d.date ? 'text-white/80' : 'text-slate-500'}`}>{free ? `${free} free` : 'Full'}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {today && (
            <div>
              <p className="mb-2 text-sm font-bold text-slate-900 dark:text-white">2. Choose a time</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8" role="radiogroup" aria-label="Time">
                {today.slots.map((s) => (
                  <button key={s.at} type="button" role="radio" aria-checked={at === s.at} disabled={!s.free} onClick={() => setAt(s.at)} title={s.free ? undefined : 'Booked'}
                    className={`rounded-lg border px-2 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:text-slate-400 disabled:line-through ${at === s.at ? 'border-crm-blue bg-crm-blue text-white' : 'border-slate-300 hover:border-crm-blue dark:border-[#2A3042] dark:text-slate-200'}`}>{timeLabel(s.at)}</button>
                ))}
              </div>
            </div>
          )}
          <div>
            <p className="mb-2 text-sm font-bold text-slate-900 dark:text-white">3. How should we meet?</p>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How">
              {([['call', Phone, 'Phone call', 'The CRM team calls you.'], ['video', Video, 'Video meeting', 'The team sends a meeting link here; you can share your screen.']] as const).map(([k, I, t, x]) => (
                <button key={k} type="button" role="radio" aria-checked={way === k} onClick={() => setWay(k)}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left ${way === k ? 'border-crm-blue bg-crm-blue/10' : 'border-slate-300 hover:border-crm-blue dark:border-[#2A3042]'}`}>
                  <I size={18} className="mt-0.5 shrink-0 text-crm-blue" aria-hidden="true" />
                  <span><span className="block text-sm font-bold text-slate-900 dark:text-white">{t}</span><span className="block text-xs text-slate-600 dark:text-slate-400">{x}</span></span>
                </button>
              ))}
            </div>
            {way === 'call' && (
              <div className="mt-3 max-w-xs">
                <label htmlFor="bk-phone" className="mb-1 block text-sm font-semibold text-slate-800 dark:text-slate-200">Phone number to call</label>
                <input id="bk-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className={`${control} w-full`} />
              </div>
            )}
          </div>
          <div>
            <label htmlFor="bk-problem" className="mb-2 block text-sm font-bold text-slate-900 dark:text-white">4. What is it about?</label>
            <textarea id="bk-problem" rows={3} maxLength={1000} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="For example: the GST on my invoices is wrong" className={`${control} w-full`} />
          </div>
          {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {at && <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{full(at)}</span>}
            <button type="submit" disabled={busy} className={mainBtn}><CalendarClock size={16} aria-hidden="true" /> {busy ? 'Booking' : 'Book this time'}</button>
          </div>
        </form>
      )}

      {earlier.length > 0 && (
        <details className={box}>
          <summary className="cursor-pointer text-sm font-bold text-slate-900 dark:text-white">Earlier bookings ({earlier.length})</summary>
          <ul className="mt-3 space-y-1 text-sm text-slate-700 dark:text-slate-300">
            {earlier.map((b) => <li key={b.id}>{full(b.startsAt)} · {b.way === 'call' ? 'Call' : 'Video'} · {b.status === 'cancelled' ? `Cancelled${b.cancelledBy === 'team' ? ' by the CRM team' : ''}` : b.status === 'done' ? 'Done' : 'Past'}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
