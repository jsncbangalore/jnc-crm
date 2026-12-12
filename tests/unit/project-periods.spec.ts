import { describe, expect, it } from 'vitest';
import { addMonths, costOnDay, indianDay, nextPeriod, periodsUntil, realDay, reminderStep } from '../../apps/api/src/projects/project-periods.util';

describe('days of repeating invoices', () => {
  it('keeps the last day of the month without drifting', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-01-31', 2)).toBe('2027-03-31');
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('lists every period up to today and stops at the last day', () => {
    expect(periodsUntil('2026-10-15', 'month', '2026-12-14')).toEqual(['2026-10-15', '2026-11-15']);
    expect(periodsUntil('2026-10-15', 'month', '2026-12-15')).toEqual(['2026-10-15', '2026-11-15', '2026-12-15']);
    expect(periodsUntil('2026-01-01', 'quarter', '2026-12-31', '2026-06-30')).toEqual(['2026-01-01', '2026-04-01']);
    expect(periodsUntil('2027-01-01', 'year', '2026-12-31')).toEqual([]);
  });

  it('finds the next period, and none after the last day', () => {
    expect(nextPeriod('2026-10-15', 'month', '2026-11-15')).toBe('2026-12-15');
    expect(nextPeriod('2026-10-15', 'month', '2026-11-15', '2026-12-01')).toBeNull();
  });

  it('uses the day in India and refuses days that do not exist', () => {
    expect(indianDay(new Date('2026-12-11T19:00:00Z'))).toBe('2026-12-12');
    expect(realDay('2026-02-30')).toBe(false);
    expect(realDay('2028-02-29')).toBe(true);
  });
});

describe('reminders before something ends', () => {
  it('steps through 60, 30, 7 days and over', () => {
    expect(reminderStep('2027-02-11', '2026-12-12')).toBeNull(); // 61 days
    expect(reminderStep('2027-02-10', '2026-12-12')).toBe(60);
    expect(reminderStep('2027-01-11', '2026-12-12')).toBe(30);
    expect(reminderStep('2026-12-19', '2026-12-12')).toBe(7);
    expect(reminderStep('2026-12-12', '2026-12-12')).toBe(7);
    expect(reminderStep('2026-12-11', '2026-12-12')).toBe(0);
  });
});

describe('cost of an hour', () => {
  const costs = [{ fromDay: '2026-07-01', perHour: 600 }, { fromDay: '2026-01-01', perHour: 500 }];
  it('uses the cost of that day; earlier work uses the first cost', () => {
    expect(costOnDay(costs, '2026-06-30')).toBe(500);
    expect(costOnDay(costs, '2026-07-01')).toBe(600);
    expect(costOnDay(costs, '2025-12-31')).toBe(500);
    expect(costOnDay([], '2026-07-01')).toBeNull();
  });
});
