import { parseLocalDate } from './monthUtils';

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parses a date or date-time string, or returns null when it is not a date.
 * A date-only string ('YYYY-MM-DD') is the LOCAL midnight of that day: `new Date('2026-03-15')`
 * would be UTC midnight, which is the evening of the 14th west of UTC (docs/GOTCHAS.md "Date math").
 * Everything else is read by the Date constructor as before.
 */
export const parseMaybeDate = (value: string): Date | null => {
  const dateOnly = DATE_ONLY.exec(value);
  if (dateOnly) {
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return parseLocalDate(value);
    }
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Formats a date string as a human-readable relative time (e.g. "3 hours ago").
 */
export const formatRelativeDate = (dateString: string): string => {
  const date = parseMaybeDate(dateString) ?? new Date(NaN);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();

  if (Number.isNaN(diffMs) || diffMs < 0) {
    return 'just now';
  }

  const hourMs = 60 * 60 * 1000;
  const dayMs = 24 * hourMs;
  const weekMs = 7 * dayMs;

  if (diffMs < hourMs) {
    const minutes = Math.max(1, Math.floor(diffMs / (60 * 1000)));
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  }

  if (diffMs < dayMs) {
    const hours = Math.floor(diffMs / hourMs);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }

  if (diffMs < weekMs) {
    const days = Math.floor(diffMs / dayMs);
    return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }

  // Whole months: the calendar-month difference, minus one while the day of the month (and
  // time) has not come round again. 20 Feb to 15 Mar is 23 days, not a month.
  const dayAndTime = (d: Date) =>
    ((d.getDate() * 24 + d.getHours()) * 60 + d.getMinutes()) * 60000 +
    d.getSeconds() * 1000 +
    d.getMilliseconds();
  let months = (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth());
  if (dayAndTime(now) < dayAndTime(date)) months -= 1;

  if (months < 1) {
    const weeks = Math.floor(diffMs / weekMs);
    return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  }

  return `${months} ${months === 1 ? 'month' : 'months'} ago`;
};

/**
 * Formats a transaction amount with a +/- sign and two decimal places.
 * e.g. formatAmount(124.5, 'expense') => '-$124.50'
 */
export const formatAmount = (amount: number, type: 'income' | 'expense' | string): string => {
  const sign = type === 'income' ? '+' : '-';
  return `${sign}$${amount.toFixed(2)}`;
};

/**
 * Formats a plain dollar amount, e.g. formatCurrency(124.5) => '$124.50'.
 * A negative amount gets its minus sign in front of the dollar sign: '-$12.00'.
 * An amount that rounds to zero has no sign.
 */
export const formatCurrency = (amount: number, decimals: number = 2): string => {
  const digits = Math.abs(amount).toFixed(decimals);
  const sign = amount < 0 && Number(digits) !== 0 ? '-' : '';
  return `${sign}$${digits}`;
};

/**
 * Formats a 'YYYY-MM-DD' period-start string as a long month + year label,
 * e.g. formatMonthLabel('2026-07-01') => 'July 2026'
 */
export const formatMonthLabel = (isoDateStr: string): string =>
  parseLocalDate(isoDateStr).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

/**
 * Formats an amount for the calculator keypad tape/display — integer amounts
 * are shown without decimals, e.g. formatAmountForCalculator(250) => '250'.
 */
export const formatAmountForCalculator = (amount: number): string =>
  amount % 1 === 0 ? String(amount) : amount.toFixed(2);

/**
 * Formats a time value as HH:MM (24h or 12h depending on locale).
 * Accepts either a Date object or an ISO date string.
 * When an ISO string without a time component is provided, returns 'All day'.
 */
export const formatTime = (value: Date | string): string => {
  if (value instanceof Date) {
    return value.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  const date = parseMaybeDate(value);
  if (!date) {
    return 'Unknown time';
  }

  if (!value.includes('T')) {
    return 'All day';
  }

  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};
