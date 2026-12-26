import db from '../connection';
import { SETTING_KEYS } from '../../constants/settings';
import type { BackupBudget, BackupCategory, BackupFile, BackupTransaction } from '../../utils/backupFormat';

export interface BackupSnapshot {
  categories: BackupCategory[];
  budgets: BackupBudget[];
  transactions: BackupTransaction[];
  /** The two preferences as stored, null when never set. Read by name: no other setting may leave the phone. */
  monthStartDay: string | null;
  theme: string | null;
  /** Read-only rows of other people (Google Sheets) that are left out. */
  excludedTransactions: number;
}

export interface CurrentData {
  categories: number;
  budgets: number;
  transactions: number;
  monthStartDay: string | null;
  theme: string | null;
}

/** Someone else is writing, or a transaction is already open. Trying again later can work. */
export class DatabaseBusyError extends Error {}

const BUSY = /database is locked|within a transaction/i;

const begin = (sql: string): void => {
  try {
    db.execSync(sql);
  } catch (error) {
    const { message } = error as Error;
    throw BUSY.test(message) ? new DatabaseBusyError(message) : error;
  }
};

/** Runs `work` in a transaction: all of it is kept or, on any error, none of it. */
const inTransaction = <T>(beginSql: string, work: () => T): T => {
  begin(beginSql); // outside the try: a transaction that did not start is not ours to roll back
  try {
    const result = work();
    db.execSync('COMMIT');
    return result;
  } catch (error) {
    try {
      db.execSync('ROLLBACK');
    } catch {
      // SQLite already rolled back by itself after some errors. The first error is the one that matters.
    }
    throw error;
  }
};

const getSetting = (key: string): string | null =>
  (db.getFirstSync('SELECT value FROM settings WHERE key = ?', [key]) as { value: string } | null)?.value ?? null;

const setSetting = (key: string, value: string): void => {
  db.runSync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
};

const count = (table: 'categories' | 'budgets' | 'transactions', where: string = ''): number =>
  (db.getFirstSync(`SELECT COUNT(*) AS n FROM ${table} ${where}`) as { n: number }).n;

export const backupRepository = {
  /**
   * The person's own data, read at one moment. Rows of other people are left out; a category of theirs
   * stays in when an own transaction or a budget needs it, so that nothing points nowhere.
   */
  readSnapshot: (): BackupSnapshot =>
    inTransaction('BEGIN', () => ({
      categories: db.getAllSync(
        `SELECT id, emoji, name, type FROM categories
         WHERE ownerKey IS NULL OR isAdopted = 1
            OR id IN (SELECT categoryId FROM transactions WHERE isReadOnly = 0)
            OR id IN (SELECT categoryId FROM budgets)
         ORDER BY id`
      ) as BackupCategory[],
      budgets: db.getAllSync('SELECT categoryId, amount FROM budgets ORDER BY categoryId') as BackupBudget[],
      transactions: db.getAllSync(
        `SELECT id, amount, type, categoryId, note, date, createdAt, updatedAt
         FROM transactions WHERE isReadOnly = 0 ORDER BY id`
      ) as BackupTransaction[],
      monthStartDay: getSetting(SETTING_KEYS.MONTH_START_DAY),
      theme: getSetting(SETTING_KEYS.THEME),
      excludedTransactions: count('transactions', 'WHERE isReadOnly <> 0'),
    })),

  /** What is on this phone now and would be replaced, rows of other people included. */
  getCurrent: (): CurrentData => ({
    categories: count('categories'),
    budgets: count('budgets'),
    transactions: count('transactions'),
    monthStartDay: getSetting(SETTING_KEYS.MONTH_START_DAY),
    theme: getSetting(SETTING_KEYS.THEME),
  }),

  /**
   * Replaces categories, budgets, transactions and the two preferences with a VALIDATED file, or
   * changes nothing and throws. Ids are kept: the Google Sheets rows are keyed by them. The sync
   * tombstones and the last sync time belong to the old data and are cleared, so an old tombstone
   * cannot delete a restored transaction and the next sync is a full one.
   */
  replaceAll: (file: BackupFile): void =>
    inTransaction('BEGIN IMMEDIATE', () => {
      // Children before parents (foreign keys).
      db.execSync('DELETE FROM budgets');
      db.execSync('DELETE FROM transactions');
      db.execSync('DELETE FROM categories');
      db.execSync('DELETE FROM sync_deletions');
      // New rows then continue after the highest restored id.
      db.execSync(`DELETE FROM sqlite_sequence WHERE name IN ('transactions', 'categories', 'budgets')`);

      for (const c of file.categories) {
        db.runSync('INSERT INTO categories (id, emoji, name, type) VALUES (?, ?, ?, ?)', [c.id, c.emoji, c.name, c.type]);
      }
      for (const t of file.transactions) {
        db.runSync(
          `INSERT INTO transactions (id, amount, type, categoryId, note, date, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [t.id, t.amount, t.type, t.categoryId, t.note, t.date, t.createdAt, t.updatedAt]
        );
      }
      for (const b of file.budgets) {
        db.runSync('INSERT INTO budgets (categoryId, amount) VALUES (?, ?)', [b.categoryId, b.amount]);
      }

      setSetting(SETTING_KEYS.MONTH_START_DAY, String(file.settings.monthStartDay));
      if (file.settings.theme) setSetting(SETTING_KEYS.THEME, file.settings.theme);
      else db.runSync('DELETE FROM settings WHERE key = ?', [SETTING_KEYS.THEME]);

      db.execSync('UPDATE sync_configs SET lastSync = NULL');

      // Last look before it becomes final.
      for (const table of ['categories', 'budgets', 'transactions'] as const) {
        const stored = count(table);
        if (stored !== file.counts[table]) {
          throw new Error(`The restored ${table} do not match the file: ${stored} instead of ${file.counts[table]}.`);
        }
      }
      if (db.getAllSync('PRAGMA foreign_key_check').length > 0) {
        throw new Error('A restored row points to a category that does not exist.');
      }
    }),
};
