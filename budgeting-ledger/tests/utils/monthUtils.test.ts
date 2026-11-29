/**
 * Period maths for the custom "month start day" (1 to 28).
 * Edge cases come from docs/GOTCHAS.md, "Date math". Expected values are worked
 * out by hand from the calendar, not by running the code.
 * Run in other time zones with `npm run test:tz`.
 */
import { monthUtils, parseLocalDate, toLocalDateString } from '@/utils/monthUtils';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe('toLocalDateString', () => {
  it('pads month and day', () => {
    expect(toLocalDateString(at(2026, 1, 5))).toBe('2026-01-05');
    expect(toLocalDateString(at(2026, 11, 30))).toBe('2026-11-30');
  });

  it('uses the LOCAL calendar day, never the UTC day', () => {
    // 23:30 local is already "tomorrow" in UTC for zones west of UTC;
    // 00:30 local is still "yesterday" in UTC for zones east of UTC.
    expect(toLocalDateString(at(2026, 1, 5, 23, 30))).toBe('2026-01-05');
    expect(toLocalDateString(at(2026, 1, 5, 0, 30))).toBe('2026-01-05');
  });

  it('handles leap day', () => {
    expect(toLocalDateString(at(2028, 2, 29))).toBe('2028-02-29');
  });
});

describe('parseLocalDate', () => {
  it('returns local midnight of the given day', () => {
    const d = parseLocalDate('2026-03-15');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 2, 15, 0]);
  });

  it('does not shift the day in any time zone', () => {
    expect(toLocalDateString(parseLocalDate('2026-01-01'))).toBe('2026-01-01');
    expect(toLocalDateString(parseLocalDate('2026-12-31'))).toBe('2026-12-31');
  });

  it('falls back to day 1 when the day is missing', () => {
    expect(toLocalDateString(parseLocalDate('2026-03'))).toBe('2026-03-01');
  });
});

describe('monthUtils.getCurrentMonthStart', () => {
  it.each([
    // [startDay, reference, expected start]
    [1, at(2026, 3, 15), '2026-03-01'],
    [1, at(2026, 3, 1), '2026-03-01'],
    [15, at(2026, 3, 15), '2026-03-15'], // on the start day: the new period has begun
    [15, at(2026, 3, 14), '2026-02-15'], // the day before: still the previous period
    [15, at(2026, 3, 31), '2026-03-15'],
    [28, at(2026, 3, 27), '2026-02-28'],
    [28, at(2026, 3, 28), '2026-03-28'],
    [28, at(2028, 3, 1), '2028-02-28'],
  ])('start day %i, reference %s', (startDay, reference, expected) => {
    expect(monthUtils.getCurrentMonthStart(startDay, reference)).toBe(expected);
  });

  it('rolls back across the year boundary', () => {
    expect(monthUtils.getCurrentMonthStart(15, at(2026, 1, 10))).toBe('2025-12-15');
    expect(monthUtils.getCurrentMonthStart(28, at(2026, 1, 1))).toBe('2025-12-28');
  });

  it('defaults to today', () => {
    jest.useFakeTimers({ now: at(2026, 6, 20) });
    expect(monthUtils.getCurrentMonthStart(15)).toBe('2026-06-15');
    expect(monthUtils.getCurrentMonthStart(25)).toBe('2026-05-25');
  });
});

describe('monthUtils.getCurrentMonthEnd', () => {
  it.each([
    [1, at(2026, 3, 15), '2026-03-31'],
    [1, at(2026, 4, 30), '2026-04-30'],
    [1, at(2026, 2, 10), '2026-02-28'], // non-leap February
    [1, at(2028, 2, 10), '2028-02-29'], // leap February
    [15, at(2026, 3, 15), '2026-04-14'],
    [15, at(2026, 3, 14), '2026-03-14'],
    [28, at(2026, 3, 28), '2026-04-27'],
    [28, at(2026, 3, 27), '2026-03-27'],
    [28, at(2026, 1, 5), '2026-01-27'],
    [28, at(2028, 3, 1), '2028-03-27'],
  ])('start day %i, reference %s', (startDay, reference, expected) => {
    expect(monthUtils.getCurrentMonthEnd(startDay, reference)).toBe(expected);
  });

  it('relies on day 0 meaning "last day of the previous month" when the start day is 1', () => {
    // GOTCHAS: clamping the day to >= 1 would break exactly this case.
    expect(monthUtils.getCurrentMonthEnd(1, at(2026, 5, 20))).toBe('2026-05-31');
    expect(monthUtils.getCurrentMonthEnd(1, at(2026, 12, 20))).toBe('2026-12-31');
  });

  it('rolls forward across the year boundary', () => {
    expect(monthUtils.getCurrentMonthEnd(15, at(2026, 12, 20))).toBe('2027-01-14');
  });

  it('defaults to today', () => {
    jest.useFakeTimers({ now: at(2026, 6, 20) });
    expect(monthUtils.getCurrentMonthEnd(15)).toBe('2026-07-14');
  });

  it('start and end always bracket the reference date and are 27 to 30 days apart', () => {
    for (const startDay of [1, 2, 14, 15, 16, 27, 28]) {
      for (let month = 1; month <= 12; month++) {
        for (const day of [1, 14, 15, 28, 31].filter((d) => d <= new Date(2026, month, 0).getDate())) {
          const ref = at(2026, month, day);
          const start = monthUtils.getCurrentMonthStart(startDay, ref);
          const end = monthUtils.getCurrentMonthEnd(startDay, ref);
          const refStr = toLocalDateString(ref);
          expect(start <= refStr && refStr <= end).toBe(true);
          // Rounded: a daylight-saving change makes one "day" 23 or 25 hours long.
          const length = Math.round((parseLocalDate(end).getTime() - parseLocalDate(start).getTime()) / 86400000) + 1;
          expect(length).toBeGreaterThanOrEqual(28);
          expect(length).toBeLessThanOrEqual(31);
        }
      }
    }
  });
});

describe('monthUtils.getMonthPeriods', () => {
  it('splits a range into calendar months for start day 1, clipping the first and last', () => {
    expect(monthUtils.getMonthPeriods(1, '2026-01-15', '2026-03-10')).toEqual([
      ['2026-01-15', '2026-01-31'],
      ['2026-02-01', '2026-02-28'],
      ['2026-03-01', '2026-03-10'],
    ]);
  });

  it('splits across a year boundary for start day 15', () => {
    expect(monthUtils.getMonthPeriods(15, '2025-12-01', '2026-01-31')).toEqual([
      ['2025-12-01', '2025-12-14'],
      ['2025-12-15', '2026-01-14'],
      ['2026-01-15', '2026-01-31'],
    ]);
  });

  it('returns one clipped period for a range inside a single period', () => {
    expect(monthUtils.getMonthPeriods(15, '2026-03-20', '2026-03-25')).toEqual([['2026-03-20', '2026-03-25']]);
  });

  it('returns one period for a single day', () => {
    expect(monthUtils.getMonthPeriods(1, '2026-03-15', '2026-03-15')).toEqual([['2026-03-15', '2026-03-15']]);
  });

  it('returns nothing when the start is after the end', () => {
    expect(monthUtils.getMonthPeriods(1, '2026-03-15', '2026-03-14')).toEqual([]);
  });

  it('covers a leap February in full', () => {
    expect(monthUtils.getMonthPeriods(1, '2028-02-01', '2028-02-29')).toEqual([['2028-02-01', '2028-02-29']]);
  });

  it('produces contiguous periods with no gap and no overlap', () => {
    const periods = monthUtils.getMonthPeriods(28, '2025-06-10', '2027-02-20');
    for (let i = 1; i < periods.length; i++) {
      const previousEnd = parseLocalDate(periods[i - 1][1]);
      previousEnd.setDate(previousEnd.getDate() + 1);
      expect(toLocalDateString(previousEnd)).toBe(periods[i][0]);
    }
    expect(periods[0][0]).toBe('2025-06-10');
    expect(periods[periods.length - 1][1]).toBe('2027-02-20');
  });
});

describe('monthUtils.getMonthPeriodForDate', () => {
  it.each([
    [15, '2026-03-20', ['2026-03-15', '2026-04-14']],
    [15, '2026-03-10', ['2026-02-15', '2026-03-14']],
    [1, '2024-02-29', ['2024-02-01', '2024-02-29']],
    [28, '2026-01-01', ['2025-12-28', '2026-01-27']],
    [1, '2026-12-31', ['2026-12-01', '2026-12-31']],
  ])('start day %i, date %s', (startDay, date, expected) => {
    expect(monthUtils.getMonthPeriodForDate(startDay, date)).toEqual(expected);
  });
});

describe('time zone', () => {
  it('runs in the configured zone (UTC unless TEST_TZ is set)', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(process.env.TEST_TZ || 'UTC');
  });
});
