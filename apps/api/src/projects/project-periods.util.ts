/** Days of repeating invoices. All days are YYYY-MM-DD text in India time. */
export const REPEATS = { month: 1, quarter: 3, year: 12 } as const;
export type Repeat = keyof typeof REPEATS;
const DAY_MS = 86400000;

export const indianDay = (d: Date = new Date()) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Always counted from the first day, so 31 January gives 28 February and then 31 March again */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0));
  last.setUTCDate(Math.min(d, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

/** The day exists: 2026-02-30 does not */
export const realDay = (day: string) => {
  const t = Date.parse(day);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day;
};

/** Every invoice day from the first one until a given day */
export function periodsUntil(startDay: string, repeat: Repeat, until: string, endDay?: string | null): string[] {
  const last = endDay && endDay < until ? endDay : until;
  const out: string[] = [];
  for (let i = 0; i < 600; i++) {
    const day = addMonths(startDay, i * REPEATS[repeat]);
    if (day > last) break;
    out.push(day);
  }
  return out;
}

export function nextPeriod(startDay: string, repeat: Repeat, after: string, endDay?: string | null): string | null {
  for (let i = 0; i < 600; i++) {
    const day = addMonths(startDay, i * REPEATS[repeat]);
    if (endDay && day > endDay) return null;
    if (day > after) return day;
  }
  return null;
}

/** The most urgent reminder this end date has reached: 60, 30, 7 or 0 (over). null = too early. */
export function reminderStep(endDay: string, today: string): number | null {
  const left = daysBetween(today, endDay);
  return left < 0 ? 0 : left <= 7 ? 7 : left <= 30 ? 30 : left <= 60 ? 60 : null;
}

/** What a person's hour cost on a day. Work before the first known cost uses the first one. */
export function costOnDay(costs: { fromDay: string; perHour: number }[], day: string): number | null {
  if (!costs.length) return null;
  const sorted = [...costs].sort((a, b) => a.fromDay.localeCompare(b.fromDay));
  let found = sorted[0];
  for (const c of sorted) if (c.fromDay <= day) found = c;
  return found.perHour;
}
