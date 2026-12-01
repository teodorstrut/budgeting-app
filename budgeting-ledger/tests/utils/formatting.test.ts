import {
  formatAmount,
  formatAmountForCalculator,
  formatCurrency,
  formatMonthLabel,
  formatRelativeDate,
  formatTime,
  parseMaybeDate,
} from '@/utils/formatting';
import { freezeTime, useEnglishLocale } from '@/tests/support/time';

describe('parseMaybeDate', () => {
  it('parses a valid date string', () => {
    expect(parseMaybeDate('2026-03-15T10:00:00Z')?.toISOString()).toBe('2026-03-15T10:00:00.000Z');
  });

  it('returns null for text that is not a date', () => {
    expect(parseMaybeDate('not a date')).toBeNull();
    expect(parseMaybeDate('')).toBeNull();
  });

  it('reads a date-only string as the local midnight of that day, in every time zone', () => {
    // new Date('2026-03-15') would be UTC midnight: the evening of the 14th in Los Angeles
    expect(parseMaybeDate('2026-03-15')).toEqual(new Date(2026, 2, 15));
    expect(parseMaybeDate('2026-03-01')).toEqual(new Date(2026, 2, 1));
    expect(parseMaybeDate('2025-12-31')).toEqual(new Date(2025, 11, 31));
  });

  it('keeps reading a date with a time part as before (local without a zone, exact with one)', () => {
    expect(parseMaybeDate('2026-03-15T10:30:00')).toEqual(new Date(2026, 2, 15, 10, 30));
    expect(parseMaybeDate('2026-03-15T10:30:00+02:00')?.toISOString()).toBe('2026-03-15T08:30:00.000Z');
  });

  it('still returns null for a date-only string that is not a real calendar date', () => {
    expect(parseMaybeDate('2026-13-45')).toBeNull();
    expect(parseMaybeDate('2026-00-10')).toBeNull();
  });
});

describe('formatRelativeDate', () => {
  const now = () => freezeTime(2026, 3, 15, 12, 0, 0);
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  beforeEach(() => {
    now();
  });

  it('says "just now" for the future and for text that is not a date', () => {
    expect(formatRelativeDate(ago(-5 * MIN))).toBe('just now');
    expect(formatRelativeDate('garbage')).toBe('just now');
  });

  it('reads a date-only string as the local midnight of that day, in every time zone', () => {
    expect(formatRelativeDate('2026-03-15')).toBe('12 hours ago'); // now is 12:00 local on the 15th
    expect(formatRelativeDate('2026-03-14')).toBe('1 day ago');
  });

  it('counts minutes, with a minimum of one', () => {
    expect(formatRelativeDate(ago(10 * 1000))).toBe('1 minute ago');
    expect(formatRelativeDate(ago(90 * 1000))).toBe('1 minute ago');
    expect(formatRelativeDate(ago(5 * MIN))).toBe('5 minutes ago');
    expect(formatRelativeDate(ago(59 * MIN))).toBe('59 minutes ago');
  });

  it('counts hours', () => {
    expect(formatRelativeDate(ago(1 * HOUR))).toBe('1 hour ago');
    expect(formatRelativeDate(ago(5 * HOUR))).toBe('5 hours ago');
    expect(formatRelativeDate(ago(23 * HOUR + 59 * MIN))).toBe('23 hours ago');
  });

  it('counts days up to six', () => {
    expect(formatRelativeDate(ago(1 * DAY))).toBe('1 day ago');
    expect(formatRelativeDate(ago(3 * DAY))).toBe('3 days ago');
    expect(formatRelativeDate(ago(6 * DAY + 23 * HOUR))).toBe('6 days ago');
  });

  it('counts weeks while still in the same calendar month', () => {
    expect(formatRelativeDate(ago(7 * DAY))).toBe('1 week ago'); // 8 March
    expect(formatRelativeDate(ago(14 * DAY))).toBe('2 weeks ago'); // 1 March
  });

  it('counts calendar months once the month number differs', () => {
    expect(formatRelativeDate(ago(33 * DAY))).toBe('1 month ago'); // 10 Feb
    expect(formatRelativeDate(new Date(2025, 11, 15, 12).toISOString())).toBe('3 months ago');
    expect(formatRelativeDate(new Date(2025, 2, 15, 12).toISOString())).toBe('12 months ago');
  });

  it('says "1 month ago" only once a full month has passed', () => {
    expect(formatRelativeDate(new Date(2026, 1, 20, 12).toISOString())).toBe('3 weeks ago'); // 23 days, across a month boundary
    expect(formatRelativeDate(new Date(2026, 1, 16, 12).toISOString())).toBe('3 weeks ago'); // 27 days
    expect(formatRelativeDate(new Date(2026, 1, 15, 13).toISOString())).toBe('3 weeks ago'); // one hour short of a month
    expect(formatRelativeDate(new Date(2026, 1, 15, 12).toISOString())).toBe('1 month ago'); // exactly one month
    expect(formatRelativeDate(new Date(2026, 1, 14, 12).toISOString())).toBe('1 month ago');
  });

  it('counts whole months, not month boundaries, across several months', () => {
    expect(formatRelativeDate(new Date(2026, 0, 31, 12).toISOString())).toBe('1 month ago'); // 31 Jan: not yet 2 months
    expect(formatRelativeDate(new Date(2026, 0, 15, 12).toISOString())).toBe('2 months ago');
    expect(formatRelativeDate(new Date(2026, 0, 15, 13).toISOString())).toBe('1 month ago'); // an hour short of 2
  });
});

describe('formatAmount', () => {
  it('signs income with + and expense with -, to two decimals', () => {
    expect(formatAmount(124.5, 'expense')).toBe('-$124.50');
    expect(formatAmount(10, 'income')).toBe('+$10.00');
    expect(formatAmount(0, 'expense')).toBe('-$0.00');
  });

  it('treats any type other than "income" as an expense', () => {
    expect(formatAmount(5, 'transfer')).toBe('-$5.00');
  });
});

describe('formatCurrency', () => {
  it('formats with two decimals by default and no sign', () => {
    expect(formatCurrency(124.5)).toBe('$124.50');
    expect(formatCurrency(0)).toBe('$0.00');
  });

  it('accepts a number of decimals', () => {
    expect(formatCurrency(1234.4, 0)).toBe('$1234');
    expect(formatCurrency(1.23456, 3)).toBe('$1.235');
  });

  it('puts the minus sign before the dollar sign for negatives', () => {
    expect(formatCurrency(-5)).toBe('-$5.00');
    expect(formatCurrency(-1234.5)).toBe('-$1234.50');
    expect(formatCurrency(-7.4, 0)).toBe('-$7');
  });

  it('shows no minus sign for an amount that rounds to zero', () => {
    expect(formatCurrency(-0.004)).toBe('$0.00');
    expect(formatCurrency(-0)).toBe('$0.00');
    expect(formatCurrency(-0.4, 0)).toBe('$0');
  });
});

describe('formatAmountForCalculator', () => {
  it('drops decimals for whole numbers and keeps two otherwise', () => {
    expect(formatAmountForCalculator(250)).toBe('250');
    expect(formatAmountForCalculator(0)).toBe('0');
    expect(formatAmountForCalculator(12.5)).toBe('12.50');
    expect(formatAmountForCalculator(0.1 + 0.2)).toBe('0.30');
  });
});

describe('formatMonthLabel', () => {
  beforeEach(useEnglishLocale);

  it('shows the long month and the year of a period start', () => {
    expect(formatMonthLabel('2026-07-01')).toBe('July 2026');
    expect(formatMonthLabel('2026-12-15')).toBe('December 2026');
  });
});

describe('formatTime', () => {
  beforeEach(useEnglishLocale);

  it('formats a Date object', () => {
    expect(formatTime(new Date(2026, 2, 15, 9, 5))).toBe('09:05 AM');
    expect(formatTime(new Date(2026, 2, 15, 21, 30))).toBe('09:30 PM');
  });

  it('formats an ISO string that has a time part', () => {
    expect(formatTime('2026-03-15T09:05:00')).toBe('09:05 AM');
  });

  it('says "All day" for a date-only string', () => {
    expect(formatTime('2026-03-15')).toBe('All day');
  });

  it('says "Unknown time" for text that is not a date', () => {
    expect(formatTime('nonsense')).toBe('Unknown time');
  });
});
