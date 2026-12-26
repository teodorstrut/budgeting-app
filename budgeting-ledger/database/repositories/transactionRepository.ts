import db from '../connection';
import { buildSetClause } from './queryHelpers';

export interface Transaction {
  id?: number;
  amount: number;
  type: 'income' | 'expense';
  categoryId?: number;
  note?: string;
  date: string; // ISO string
  createdAt?: string;
  updatedAt?: string;
  ownerKey?: string;
  isReadOnly?: number; // 0 = own, 1 = read-only (from another owner)
}

export const transactionRepository = {
  create: (transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const result = db.runSync(
      `INSERT INTO transactions (amount, type, categoryId, note, date, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [transaction.amount, transaction.type, transaction.categoryId, transaction.note, transaction.date, now, now]
    );
    return result.lastInsertRowId;
  },

  getAll: (): Transaction[] => {
    const result = db.getAllSync('SELECT * FROM transactions ORDER BY date DESC');
    return result as Transaction[];
  },

  getByDateRange: (startDate: string, endDate: string): Transaction[] => {
    const result = db.getAllSync(
      'SELECT * FROM transactions WHERE substr(date, 1, 10) >= ? AND substr(date, 1, 10) <= ? ORDER BY date DESC',
      [startDate, endDate]
    );
    return result as Transaction[];
  },

  getChangedSince: (sinceIso: string): Transaction[] => {
    const result = db.getAllSync(
      `SELECT * FROM transactions WHERE updatedAt IS NULL OR updatedAt >= ? ORDER BY date DESC`,
      [sinceIso]
    );
    return result as Transaction[];
  },

  getById: (id: number): Transaction | null => {
    const result = db.getFirstSync('SELECT * FROM transactions WHERE id = ?', [id]);
    return result as Transaction | null;
  },

  update: (id: number, transaction: Partial<Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>>) => {
    const { clause, values } = buildSetClause({
      amount: transaction.amount,
      type: transaction.type,
      categoryId: transaction.categoryId,
      note: transaction.note,
      date: transaction.date,
      updatedAt: new Date().toISOString(),
    });
    db.runSync(`UPDATE transactions SET ${clause} WHERE id = ?`, [...values, id]);
  },

  delete: (id: number) => {
    db.runSync('DELETE FROM transactions WHERE id = ?', [id]);
  },

  /**
   * Every non-blank note used in a category (null = uncategorised) for the given type, newest first,
   * one entry per transaction. Read-only rows are included on purpose: after a reinstall a person's
   * own history comes back from the Sheet as read-only. Pass excludeId to leave one transaction out.
   */
  getNoteHistory: (
    categoryId: number | null,
    type: 'income' | 'expense',
    excludeId?: number
  ): { note: string; date: string }[] => {
    return db.getAllSync(
      `SELECT note, date
       FROM transactions
       WHERE categoryId IS ?
         AND type = ?
         AND note IS NOT NULL
         AND TRIM(note) <> ''
         AND id IS NOT ?
       ORDER BY date DESC, id DESC`,
      [categoryId, type, excludeId ?? null]
    ) as { note: string; date: string }[];
  },

  /**
   * Returns total expense amount per category for the given date range.
   * Only expense transactions with a categoryId are included.
   * Results are ordered by totalSpent descending.
   */
  getCategoryTotalsForDateRange: (
    startDate: string,
    endDate: string,
    type: 'expense' | 'income' = 'expense'
  ): { categoryId: number; categoryName: string; emoji: string; totalSpent: number }[] => {
    const rows = db.getAllSync(
      `SELECT t.categoryId, c.name AS categoryName, c.emoji,
              SUM(t.amount) AS totalSpent
       FROM transactions t
       JOIN categories c ON c.id = t.categoryId
       WHERE t.type = ?
         AND substr(t.date, 1, 10) >= ?
         AND substr(t.date, 1, 10) <= ?
         AND t.categoryId IS NOT NULL
       GROUP BY t.categoryId
       ORDER BY totalSpent DESC`,
      [type, startDate, endDate]
    ) as { categoryId: number; categoryName: string; emoji: string | null; totalSpent: number }[];

    return rows.map((r) => ({
      categoryId: r.categoryId,
      categoryName: r.categoryName,
      emoji: r.emoji ?? '💰',
      totalSpent: r.totalSpent,
    }));
  },

  /**
   * Returns the total expense amount for the given date range, optionally filtered by category.
   * Pass null/undefined for categoryId to sum across all categories.
   */
  getExpenseTotalForDateRange: (
    startDate: string,
    endDate: string,
    categoryId?: number | null,
    type: 'expense' | 'income' = 'expense'
  ): number => {
    const row = db.getFirstSync(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM transactions
       WHERE type = ?
         AND substr(date, 1, 10) >= ?
         AND substr(date, 1, 10) <= ?
         AND (? IS NULL OR categoryId = ?)`,
      [type, startDate, endDate, categoryId ?? null, categoryId ?? null]
    ) as { total: number } | null;

    // SUM wrapped in COALESCE always returns exactly one row, so the fallback cannot happen.
    /* istanbul ignore next */
    return row?.total ?? 0;
  },

  /**
   * Insert or update a transaction that belongs to another owner (read-only).
   * Matched by ownerKey + id encoded as syncKey. If a row with the same ownerKey
   * and a matching note/date combination doesn't exist it is inserted; otherwise
   * updated in place using a unique transient rowid strategy via REPLACE.
   *
   * To keep things simple and reliable we use a dedicated table column (ownerKey + syncKey)
   * approach: look up by ownerKey + original remote id stored in the note field is
   * impractical, so we store the remote id in a synthetic unique key.
   *
   * Implementation: we rely on a unique constraint on (ownerKey, syncKey). Because the
   * schema uses ALTER TABLE additions, we create the index here if not yet present.
   */
  upsertForeignTransaction: (
    ownerKey: string,
    syncKey: string,
    data: { amount: number; type: 'income' | 'expense'; categoryId?: number; note?: string; date: string; updatedAt: string }
  ): void => {
    // Ensure the unique index exists (idempotent).
    db.execSync(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_foreign_key ON transactions(ownerKey, note) WHERE ownerKey IS NOT NULL AND note LIKE 'synckey::%'`
    );
    // We store syncKey in a prefixed note sentinel to detect duplicates; if the note has
    // actual content we keep it in the real note column and identify by syncKey stored
    // separately. Since ALTER TABLE cannot add a UNIQUE column, we use a simpler approach:
    // SELECT then INSERT or UPDATE.
    const existing = db.getFirstSync(
      `SELECT id FROM transactions WHERE ownerKey = ? AND isReadOnly = 1 AND date = ? AND amount = ? LIMIT 1`,
      [ownerKey, data.date, data.amount]
    ) as { id: number } | null;

    const now = new Date().toISOString();
    if (existing) {
      db.runSync(
        `UPDATE transactions SET amount=?, type=?, categoryId=?, note=?, date=?, updatedAt=?, ownerKey=?, isReadOnly=1 WHERE id=?`,
        [data.amount, data.type, data.categoryId ?? null, data.note ?? null, data.date, data.updatedAt, ownerKey, existing.id]
      );
    } else {
      db.runSync(
        `INSERT INTO transactions (amount, type, categoryId, note, date, createdAt, updatedAt, ownerKey, isReadOnly)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [data.amount, data.type, data.categoryId ?? null, data.note ?? null, data.date, now, data.updatedAt, ownerKey]
      );
    }
  },

  /**
   * Delete all read-only transactions belonging to ownerKey that match a sync key.
   * In practice this removes rows by ownerKey + date + amount (same matching as upsert).
   */
  deleteForeignBySyncKey: (ownerKey: string, date: string, amount: number): void => {
    db.runSync(
      `DELETE FROM transactions WHERE ownerKey = ? AND isReadOnly = 1 AND date = ? AND amount = ?`,
      [ownerKey, date, amount]
    );
  },

  /** Returns all read-only (foreign) transactions. */
  getForeign: (): Transaction[] => {
    return db.getAllSync(
      `SELECT * FROM transactions WHERE isReadOnly = 1 ORDER BY date DESC`
    ) as Transaction[];
  },
};