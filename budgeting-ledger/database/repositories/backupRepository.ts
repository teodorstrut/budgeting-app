import db from '../connection';
import { inTransaction } from '../transaction';
import { SETTING_KEYS } from '../../constants/settings';
import { householdRepository } from './householdRepository';
import type { BackupBudget, BackupCategory, BackupFile, BackupHousehold, BackupTransaction } from '../../utils/backupFormat';

export interface BackupSnapshot {
  /** Null unless this phone belongs to a household. Then nothing counts as shared either. */
  household: BackupHousehold | null;
  categories: BackupCategory[];
  budgets: BackupBudget[];
  transactions: BackupTransaction[];
  /** The two preferences as stored, null when never set. Read by name: no other setting may leave the phone. */
  monthStartDay: string | null;
  theme: string | null;
}

export interface CurrentData {
  categories: number;
  budgets: number;
  transactions: number;
  monthStartDay: string | null;
  theme: string | null;
}

const getSetting = (key: string): string | null =>
  (db.getFirstSync('SELECT value FROM settings WHERE key = ?', [key]) as { value: string } | null)?.value ?? null;

const setSetting = (key: string, value: string): void => {
  db.runSync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
};

const count = (table: 'categories' | 'budgets' | 'transactions'): number =>
  (db.getFirstSync(`SELECT COUNT(*) AS n FROM ${table}`) as { n: number }).n;

/** The household to come back to. Somebody who left, was removed, or whose household ended has none. */
const readHousehold = (): BackupHousehold | null => {
  const household = householdRepository.get();
  if (household?.status !== 'connected' && household?.status !== 'restored') return null;
  const { projectId, apiKey, appId, ownerPublicKey, myUid } = household;
  return { projectId, apiKey, appId, ownerPublicKey: ownerPublicKey as string, myUid: myUid as string };
};

/** In a file without a household, no row may carry a cloud id. */
const onlyWith = <T extends { remoteId: string | null }>(household: BackupHousehold | null, rows: T[]): T[] =>
  household ? rows : rows.map((row) => ({ ...row, remoteId: null }));

/** Thrown by replaceAll, before it changes anything. */
export class InHouseholdError extends Error {
  constructor() {
    super('This phone is connected to a household.');
  }
}

export const backupRepository = {
  /**
   * In a household an import is refused (docs/v2/PLAN.md 2.9): what was sent, what still has to be sent and
   * what came from others would no longer fit the replaced data.
   */
  isInHousehold: (): boolean => householdRepository.get()?.status === 'connected',

  /** Everything the person has, read at one moment. */
  readSnapshot: (): BackupSnapshot =>
    inTransaction(() => {
      const household = readHousehold();
      return {
        household,
        categories: onlyWith(
          household,
          db.getAllSync('SELECT id, emoji, name, type, remoteId FROM categories ORDER BY id') as BackupCategory[]
        ),
        budgets: db.getAllSync('SELECT categoryId, amount FROM budgets ORDER BY categoryId') as BackupBudget[],
        transactions: onlyWith(
          household,
          db.getAllSync(
            `SELECT id, amount, type, categoryId, note, date, createdAt, updatedAt, remoteId
             FROM transactions ORDER BY id`
          ) as BackupTransaction[]
        ),
        monthStartDay: getSetting(SETTING_KEYS.MONTH_START_DAY),
        theme: getSetting(SETTING_KEYS.THEME),
      };
    }, 'BEGIN'),

  /** What is on this phone now and would be replaced. */
  getCurrent: (): CurrentData => ({
    categories: count('categories'),
    budgets: count('budgets'),
    transactions: count('transactions'),
    monthStartDay: getSetting(SETTING_KEYS.MONTH_START_DAY),
    theme: getSetting(SETTING_KEYS.THEME),
  }),

  /**
   * Replaces categories, budgets, transactions and the two preferences with a VALIDATED file, or
   * changes nothing and throws. Ids are kept, so exporting again gives the same file. The household of the
   * file, if it has one, waits for the person to sign in; an earlier one on this phone is forgotten.
   */
  replaceAll: (file: BackupFile): void =>
    inTransaction(() => {
      if (backupRepository.isInHousehold()) throw new InHouseholdError();
      // Children before parents (foreign keys).
      db.execSync('DELETE FROM budgets');
      db.execSync('DELETE FROM transactions');
      db.execSync('DELETE FROM categories');
      // New rows then continue after the highest restored id.
      db.execSync(`DELETE FROM sqlite_sequence WHERE name IN ('transactions', 'categories', 'budgets')`);

      householdRepository.forget();
      if (file.household) householdRepository.save({ ...file.household, status: 'restored' });

      for (const c of file.categories) {
        db.runSync('INSERT INTO categories (id, emoji, name, type, remoteId) VALUES (?, ?, ?, ?, ?)', [
          c.id, c.emoji, c.name, c.type, c.remoteId,
        ]);
      }
      for (const t of file.transactions) {
        db.runSync(
          `INSERT INTO transactions (id, amount, type, categoryId, note, date, createdAt, updatedAt, remoteId)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [t.id, t.amount, t.type, t.categoryId, t.note, t.date, t.createdAt, t.updatedAt, t.remoteId]
        );
      }
      for (const b of file.budgets) {
        db.runSync('INSERT INTO budgets (categoryId, amount) VALUES (?, ?)', [b.categoryId, b.amount]);
      }

      setSetting(SETTING_KEYS.MONTH_START_DAY, String(file.settings.monthStartDay));
      if (file.settings.theme) setSetting(SETTING_KEYS.THEME, file.settings.theme);
      else db.runSync('DELETE FROM settings WHERE key = ?', [SETTING_KEYS.THEME]);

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
