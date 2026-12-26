/**
 * The backup file: its shape, how it is written and how it is checked. Pure functions, no database and
 * no file access. Specification: docs/v2/tech/phase-1-backup.md, section 4.
 *
 * A change to the shape needs a higher CURRENT_FORMAT_VERSION, an entry in UPGRADES and a new frozen
 * file in tests/support/fixtures. Files of every released version must import for ever.
 */

export const BACKUP_APP = 'budgeting-ledger';
export const CURRENT_FORMAT_VERSION = 1;
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

type EntryType = 'income' | 'expense';

export interface BackupCategory {
  id: number;
  emoji: string | null;
  name: string;
  type: EntryType;
}

export interface BackupBudget {
  categoryId: number;
  amount: number;
}

export interface BackupTransaction {
  id: number;
  amount: number;
  type: EntryType;
  categoryId: number | null;
  note: string | null;
  date: string;
  /** Kept exactly as stored: ISO, or SQLite's 'YYYY-MM-DD HH:MM:SS'. */
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BackupSettings {
  monthStartDay: number;
  /** null: the person never chose, the app follows the system. */
  theme: 'light' | 'dark' | null;
}

export interface BackupFile {
  app: typeof BACKUP_APP;
  formatVersion: number;
  exportedAt: string;
  appVersion: string;
  counts: { categories: number; budgets: number; transactions: number };
  settings: BackupSettings;
  categories: BackupCategory[];
  budgets: BackupBudget[];
  transactions: BackupTransaction[];
}

export interface BackupSummary extends BackupSettings {
  exportedAt: string;
  categories: number;
  budgets: number;
  transactions: number;
  /** First and last transaction day, 'YYYY-MM-DD', or null without transactions. */
  firstDate: string | null;
  lastDate: string | null;
}

const UNCHANGED = 'Nothing on this phone was changed.';

/** Every way an import can end without a restore, and what the person is told. */
export const BACKUP_REJECTION_MESSAGES = {
  'too-large': `This file is too large to be a backup. ${UNCHANGED}`,
  'not-json': `This file is not a valid backup. It could not be read as data. ${UNCHANGED}`,
  'not-a-backup': `This file is not a Budgeting Ledger backup. ${UNCHANGED}`,
  'newer-version': `This backup was made by a newer version of the app. Update the app and try again. ${UNCHANGED}`,
  'invalid-version': `This backup has an unknown format version. ${UNCHANGED}`,
  'counts-mismatch': `This backup is incomplete or was changed: the numbers in it do not add up. ${UNCHANGED}`,
  'invalid-data': `This backup contains data the app cannot accept. ${UNCHANGED}`,
  busy: `The app is busy. Try again in a moment. ${UNCHANGED}`,
  failed: `The restore failed. ${UNCHANGED}`,
} as const;

export type BackupRejectionReason = keyof typeof BACKUP_REJECTION_MESSAGES;

export interface BackupRejection {
  ok: false;
  reason: BackupRejectionReason;
  /** The first problem found, for example "transaction 14: amount". */
  detail: string;
}

export type BackupValidation = { ok: true; file: BackupFile; summary: BackupSummary } | BackupRejection;

/** Carries a rejection out of the nested checks. */
class Rejected extends Error {
  constructor(
    readonly reason: BackupRejectionReason,
    readonly detail: string
  ) {
    super(detail);
  }
}

const invalid = (detail: string) => new Rejected('invalid-data', detail);

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isEntryType = (value: unknown): value is EntryType => value === 'income' || value === 'expense';

const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string';

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2})))?$/;

/** 'YYYY-MM-DD' or a full ISO date-time with Z or an offset, and a day and time that exist. */
const isDate = (value: unknown): value is string => {
  const match = typeof value === 'string' ? DATE.exec(value) : null;
  if (!match) return false;
  const [year, month, day, hour, minute, second, offsetHour, offsetMinute] = match
    .slice(1)
    .map((part) => Number(part ?? 0));
  // Date.UTC rolls an impossible day over into the next month, so the day of the month changes.
  const real = month >= 1 && month <= 12 && new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day;
  return real && hour < 24 && minute < 60 && second < 60 && offsetHour < 24 && offsetMinute < 60;
};

type Upgrade = (file: Json) => Json;

/** Step N turns a file of version N into version N + 1. Empty while version 1 is the only one. */
const UPGRADES: Record<number, Upgrade> = {};

export const upgradeBackup = (
  file: Json,
  from: number,
  to: number = CURRENT_FORMAT_VERSION,
  steps: Record<number, Upgrade> = UPGRADES
): Json => {
  let current = file;
  for (let version = from; version < to; version += 1) current = steps[version](current);
  return current;
};

const readVersion = (root: Json): number => {
  const version = root.formatVersion;
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new Rejected('invalid-version', `formatVersion: ${JSON.stringify(version)}`);
  }
  if ((version as number) > CURRENT_FORMAT_VERSION) {
    throw new Rejected('newer-version', `formatVersion ${version}, this app reads up to ${CURRENT_FORMAT_VERSION}`);
  }
  return version as number;
};

const readList = (root: Json, key: 'categories' | 'budgets' | 'transactions'): unknown[] => {
  const list = root[key];
  if (!Array.isArray(list)) throw invalid(`${key}: missing`);
  return list;
};

const readSettings = (value: unknown): BackupSettings => {
  if (!isObject(value)) throw invalid('settings: missing');
  const { monthStartDay, theme } = value;
  if (!Number.isInteger(monthStartDay) || (monthStartDay as number) < 1 || (monthStartDay as number) > 28) {
    throw invalid('settings: monthStartDay');
  }
  if (theme !== 'light' && theme !== 'dark' && theme !== null) throw invalid('settings: theme');
  return { monthStartDay: monthStartDay as number, theme };
};

const readCategories = (list: unknown[]): BackupCategory[] => {
  const seen = new Set<number>();
  return list.map((row, index) => {
    const at = `category ${index + 1}`;
    if (!isObject(row)) throw invalid(`${at}: not a record`);
    const { id, emoji, name, type } = row;
    if (!isId(id)) throw invalid(`${at}: id`);
    if (seen.has(id)) throw invalid(`${at}: duplicate id`);
    seen.add(id);
    if (typeof name !== 'string' || !name.trim()) throw invalid(`${at}: name`);
    if (!isEntryType(type)) throw invalid(`${at}: type`);
    if (!isTextOrNull(emoji)) throw invalid(`${at}: emoji`);
    return { id, emoji, name, type };
  });
};

const readBudgets = (list: unknown[], categoryIds: Set<unknown>): BackupBudget[] => {
  const seen = new Set<unknown>();
  return list.map((row, index) => {
    const at = `budget ${index + 1}`;
    if (!isObject(row)) throw invalid(`${at}: not a record`);
    const { categoryId, amount } = row;
    if (!categoryIds.has(categoryId)) throw invalid(`${at}: category`);
    if (seen.has(categoryId)) throw invalid(`${at}: duplicate category`);
    seen.add(categoryId);
    if (!isAmount(amount)) throw invalid(`${at}: amount`);
    return { categoryId: categoryId as number, amount };
  });
};

const readTransactions = (list: unknown[], categoryIds: Set<unknown>): BackupTransaction[] => {
  const seen = new Set<number>();
  return list.map((row, index) => {
    const at = `transaction ${index + 1}`;
    if (!isObject(row)) throw invalid(`${at}: not a record`);
    const { id, amount, type, categoryId, note, date, createdAt, updatedAt } = row;
    if (!isId(id)) throw invalid(`${at}: id`);
    if (seen.has(id)) throw invalid(`${at}: duplicate id`);
    seen.add(id);
    if (!isAmount(amount)) throw invalid(`${at}: amount`);
    if (!isEntryType(type)) throw invalid(`${at}: type`);
    if (categoryId !== null && !categoryIds.has(categoryId)) throw invalid(`${at}: category`);
    if (!isTextOrNull(note)) throw invalid(`${at}: note`);
    if (!isDate(date)) throw invalid(`${at}: date`);
    if (!isTextOrNull(createdAt)) throw invalid(`${at}: createdAt`);
    if (!isTextOrNull(updatedAt)) throw invalid(`${at}: updatedAt`);
    return { id, amount, type, categoryId: categoryId as number | null, note, date, createdAt, updatedAt };
  });
};

const readFile = (text: string): BackupFile => {
  // Characters, not bytes: never more than the bytes, which the file picker checks before reading.
  if (text.length > MAX_BACKUP_BYTES) throw new Rejected('too-large', 'more than 50 MB');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Rejected('not-json', text.trim() ? (error as Error).message : 'the file is empty');
  }
  if (!isObject(parsed) || parsed.app !== BACKUP_APP) {
    throw new Rejected('not-a-backup', 'the file does not name this app');
  }

  const root = upgradeBackup(parsed, readVersion(parsed));
  const lists = {
    categories: readList(root, 'categories'),
    budgets: readList(root, 'budgets'),
    transactions: readList(root, 'transactions'),
  };
  const { counts, exportedAt, appVersion } = root;
  if (!isObject(counts)) throw new Rejected('counts-mismatch', 'counts: missing');
  (['categories', 'budgets', 'transactions'] as const).forEach((key) => {
    if (counts[key] !== lists[key].length) {
      throw new Rejected('counts-mismatch', `${key}: ${lists[key].length} in the file, ${JSON.stringify(counts[key])} expected`);
    }
  });
  if (!isDate(exportedAt)) throw invalid('exportedAt');
  if (typeof appVersion !== 'string') throw invalid('appVersion');

  const settings = readSettings(root.settings);
  const categories = readCategories(lists.categories);
  const categoryIds = new Set<unknown>(categories.map((category) => category.id));
  return {
    app: BACKUP_APP,
    formatVersion: CURRENT_FORMAT_VERSION,
    exportedAt,
    appVersion,
    counts: {
      categories: lists.categories.length,
      budgets: lists.budgets.length,
      transactions: lists.transactions.length,
    },
    settings,
    categories,
    budgets: readBudgets(lists.budgets, categoryIds),
    transactions: readTransactions(lists.transactions, categoryIds),
  };
};

/** Checks the text of a file completely. The returned file holds only fields this version knows. */
export const validateBackup = (text: string): BackupValidation => {
  try {
    const file = readFile(text);
    return { ok: true, file, summary: summarizeBackup(file) };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, reason: error.reason, detail: error.detail };
    throw error;
  }
};

export const summarizeBackup = (file: BackupFile): BackupSummary => {
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const { date } of file.transactions) {
    const day = date.slice(0, 10);
    if (firstDate === null || day < firstDate) firstDate = day;
    if (lastDate === null || day > lastDate) lastDate = day;
  }
  return { exportedAt: file.exportedAt, ...file.counts, firstDate, lastDate, ...file.settings };
};

/**
 * The text of a backup file. Every field is named here, in a fixed order, so nothing else can get into
 * a file and the same data always gives the same bytes.
 */
export const serializeBackup = (file: BackupFile): string =>
  JSON.stringify(
    {
      app: file.app,
      formatVersion: file.formatVersion,
      exportedAt: file.exportedAt,
      appVersion: file.appVersion,
      counts: {
        categories: file.counts.categories,
        budgets: file.counts.budgets,
        transactions: file.counts.transactions,
      },
      settings: { monthStartDay: file.settings.monthStartDay, theme: file.settings.theme },
      categories: file.categories.map(({ id, emoji, name, type }) => ({ id, emoji, name, type })),
      budgets: file.budgets.map(({ categoryId, amount }) => ({ categoryId, amount })),
      transactions: file.transactions.map(({ id, amount, type, categoryId, note, date, createdAt, updatedAt }) => ({
        id, amount, type, categoryId, note, date, createdAt, updatedAt,
      })),
    },
    null,
    2
  );
