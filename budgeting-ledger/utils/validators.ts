export const isValidTransactionType = (type: string): type is 'income' | 'expense' =>
  type === 'income' || type === 'expense';

// Checks for data that comes from outside the app: a backup file, or the household cloud.

export type EntryType = 'income' | 'expense';

export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

export const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

export const isEntryType = (value: unknown): value is EntryType => value === 'income' || value === 'expense';

export const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string';

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2})))?$/;

/** 'YYYY-MM-DD' or a full ISO date-time with Z or an offset, and a day and time that exist. */
export const isDate = (value: unknown): value is string => {
  const match = typeof value === 'string' ? DATE.exec(value) : null;
  if (!match) return false;
  const [year, month, day, hour, minute, second, offsetHour, offsetMinute] = match
    .slice(1)
    .map((part) => Number(part ?? 0));
  // Date.UTC rolls an impossible day over into the next month, so the day of the month changes.
  const real = month >= 1 && month <= 12 && new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day;
  return real && hour < 24 && minute < 60 && second < 60 && offsetHour < 24 && offsetMinute < 60;
};
