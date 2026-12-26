import db from '../connection';

/** A transaction of another member. The person's own ones are only ever in `transactions`. */
export interface HouseholdTransaction {
  memberUid: string;
  remoteId: string;
  remoteCategoryId: string;
  amount: number;
  type: 'income' | 'expense';
  note: string | null;
  date: string;
  updatedAt: string | null;
}

export const householdTransactionRepository = {
  /**
   * Transactions in a period, newest first. One whose category has not arrived yet is left out: there is
   * nothing to show it under, and it appears by itself once the category is there.
   */
  getByDateRange: (start: string, end: string): HouseholdTransaction[] =>
    db.getAllSync(
      `SELECT t.memberUid, t.remoteId, t.remoteCategoryId, t.amount, t.type, t.note, t.date, t.updatedAt
       FROM household_transactions t
       JOIN household_categories c ON c.remoteId = t.remoteCategoryId
       WHERE substr(t.date, 1, 10) >= ? AND substr(t.date, 1, 10) <= ?
       ORDER BY t.date DESC, t.memberUid, t.remoteId`,
      [start, end]
    ) as HouseholdTransaction[],

  /** Adds the transaction, or replaces the copy that is here. */
  upsert: (t: HouseholdTransaction): void => {
    db.runSync(
      `INSERT OR REPLACE INTO household_transactions
         (memberUid, remoteId, remoteCategoryId, amount, type, note, date, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [t.memberUid, t.remoteId, t.remoteCategoryId, t.amount, t.type, t.note, t.date, t.updatedAt]
    );
  },

  delete: (memberUid: string, remoteId: string): void => {
    db.runSync('DELETE FROM household_transactions WHERE memberUid = ? AND remoteId = ?', [memberUid, remoteId]);
  },

  /** Before a member's transactions are read again from the start, and when the owner deleted them. */
  deleteByMember: (memberUid: string): void => {
    db.runSync('DELETE FROM household_transactions WHERE memberUid = ?', [memberUid]);
  },
};
