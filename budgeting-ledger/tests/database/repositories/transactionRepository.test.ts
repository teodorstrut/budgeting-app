import db from '@/database/connection';
import { transactionRepository } from '@/database/repositories/transactionRepository';
import { freshDb } from '@/tests/support/db';
import { makeCategory, makeTransaction } from '@/tests/support/factories';
import { freezeTime } from '@/tests/support/time';

describe('transactionRepository', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  describe('create', () => {
    it('stores the transaction with createdAt and updatedAt set to now', () => {
      const cat = makeCategory();
      freezeTime(2026, 3, 15, 10, 30, 0);
      const id = transactionRepository.create({ amount: 12.5, type: 'expense', categoryId: cat, note: 'lunch', date: '2026-03-15' });
      const row = transactionRepository.getById(id)!;
      expect(row).toMatchObject({ amount: 12.5, type: 'expense', categoryId: cat, note: 'lunch', date: '2026-03-15', isReadOnly: 0, ownerKey: null });
      expect(row.createdAt).toBe(new Date(2026, 2, 15, 10, 30, 0).toISOString());
      expect(row.updatedAt).toBe(row.createdAt);
    });

    it('stores a missing category and note as NULL', () => {
      const id = transactionRepository.create({ amount: 1, type: 'income', date: '2026-03-15' });
      expect(transactionRepository.getById(id)).toMatchObject({ categoryId: null, note: null });
    });

    it('allows an amount of zero but the database refuses a negative one', () => {
      expect(() => transactionRepository.create({ amount: 0, type: 'expense', date: '2026-03-15' })).not.toThrow();
      expect(() => transactionRepository.create({ amount: -1, type: 'expense', date: '2026-03-15' })).toThrow(/CHECK/);
    });

    it('the database refuses a type other than income or expense', () => {
      expect(() => transactionRepository.create({ amount: 1, type: 'transfer' as any, date: '2026-03-15' })).toThrow(/CHECK/);
    });

    it('the database refuses a category that does not exist', () => {
      expect(() => transactionRepository.create({ amount: 1, type: 'expense', categoryId: 999, date: '2026-03-15' })).toThrow(/FOREIGN KEY/);
    });
  });

  describe('getAll', () => {
    it('returns newest date first', () => {
      makeTransaction({ date: '2026-03-01', note: 'old' });
      makeTransaction({ date: '2026-03-20', note: 'new' });
      makeTransaction({ date: '2026-03-10', note: 'mid' });
      expect(transactionRepository.getAll().map((t) => t.note)).toEqual(['new', 'mid', 'old']);
    });
  });

  describe('getNoteHistory', () => {
    it('returns the notes of one category and type, newest first, one per transaction', () => {
      const transport = makeCategory();
      const other = makeCategory();
      makeTransaction({ categoryId: transport, note: 'Bus', date: '2026-03-01' });
      makeTransaction({ categoryId: transport, note: 'Taxi', date: '2026-03-20' });
      makeTransaction({ categoryId: transport, note: 'Bus', date: '2026-03-10' });
      makeTransaction({ categoryId: transport, note: 'Refund', type: 'income' });
      makeTransaction({ categoryId: other, note: 'Bread' });
      makeTransaction({ note: 'No category' });
      expect(transactionRepository.getNoteHistory(transport, 'expense')).toEqual([
        { note: 'Taxi', date: '2026-03-20' },
        { note: 'Bus', date: '2026-03-10' },
        { note: 'Bus', date: '2026-03-01' },
      ]);
    });

    it('reads uncategorised transactions when the category is null', () => {
      makeTransaction({ categoryId: makeCategory(), note: 'Bus' });
      makeTransaction({ note: 'Loose' });
      expect(transactionRepository.getNoteHistory(null, 'expense').map((n) => n.note)).toEqual(['Loose']);
    });

    it('skips missing and blank notes', () => {
      makeTransaction({ note: null });
      makeTransaction({ note: '' });
      makeTransaction({ note: '   ' });
      expect(transactionRepository.getNoteHistory(null, 'expense')).toEqual([]);
    });

    it('leaves out only the transaction asked for', () => {
      const edited = makeTransaction({ note: 'Edited' });
      makeTransaction({ note: 'Other' });
      expect(transactionRepository.getNoteHistory(null, 'expense', edited).map((n) => n.note)).toEqual(['Other']);
    });

    it('includes read-only rows of another owner', () => {
      makeTransaction({ note: 'From the Sheet', ownerKey: 'bob', isReadOnly: 1 });
      expect(transactionRepository.getNoteHistory(null, 'expense').map((n) => n.note)).toEqual(['From the Sheet']);
    });
  });

  describe('getByDateRange', () => {
    it('includes both end days and excludes the days outside', () => {
      makeTransaction({ date: '2026-02-28', note: 'before' });
      makeTransaction({ date: '2026-03-01', note: 'first day' });
      makeTransaction({ date: '2026-03-31', note: 'last day' });
      makeTransaction({ date: '2026-04-01', note: 'after' });
      expect(transactionRepository.getByDateRange('2026-03-01', '2026-03-31').map((t) => t.note)).toEqual(['last day', 'first day']);
    });

    it('counts a timestamped transaction on the last day (compares only the first 10 characters)', () => {
      makeTransaction({ date: '2026-03-31T23:59:00.000Z', note: 'late' });
      makeTransaction({ date: '2026-03-01T00:00:00.000Z', note: 'early' });
      expect(transactionRepository.getByDateRange('2026-03-01', '2026-03-31').map((t) => t.note)).toEqual(['late', 'early']);
    });

    it('returns nothing for an empty or reversed range', () => {
      makeTransaction({ date: '2026-03-15' });
      expect(transactionRepository.getByDateRange('2026-04-01', '2026-04-30')).toEqual([]);
      expect(transactionRepository.getByDateRange('2026-03-31', '2026-03-01')).toEqual([]);
    });
  });

  describe('getChangedSince', () => {
    it('returns rows updated at or after the given time, and rows with no updatedAt', () => {
      makeTransaction({ note: 'old', updatedAt: '2026-03-01T00:00:00.000Z' });
      makeTransaction({ note: 'same instant', updatedAt: '2026-03-10T00:00:00.000Z' });
      makeTransaction({ note: 'new', updatedAt: '2026-03-12T00:00:00.000Z' });
      makeTransaction({ note: 'never stamped', updatedAt: null });
      const notes = transactionRepository.getChangedSince('2026-03-10T00:00:00.000Z').map((t) => t.note);
      expect(notes.sort()).toEqual(['never stamped', 'new', 'same instant']);
    });
  });

  describe('getById', () => {
    it('returns the row or null', () => {
      const id = makeTransaction({ note: 'x' });
      expect(transactionRepository.getById(id)?.note).toBe('x');
      expect(transactionRepository.getById(999)).toBeNull();
    });
  });

  describe('update', () => {
    it('changes only the given fields and refreshes updatedAt', () => {
      const cat = makeCategory();
      const id = makeTransaction({ amount: 10, note: 'keep', categoryId: cat, updatedAt: '2020-01-01T00:00:00.000Z' });
      freezeTime(2026, 5, 1, 9, 0, 0);
      transactionRepository.update(id, { amount: 25 });
      const row = transactionRepository.getById(id)!;
      expect(row).toMatchObject({ amount: 25, note: 'keep', categoryId: cat });
      expect(row.updatedAt).toBe(new Date(2026, 4, 1, 9, 0, 0).toISOString());
    });

    it('can clear the category and the note by passing null', () => {
      const id = makeTransaction({ categoryId: makeCategory(), note: 'x' });
      transactionRepository.update(id, { categoryId: null as any, note: null as any });
      expect(transactionRepository.getById(id)).toMatchObject({ categoryId: null, note: null });
    });

    it('still refreshes updatedAt when there is nothing else to change', () => {
      const id = makeTransaction({ updatedAt: '2020-01-01T00:00:00.000Z' });
      transactionRepository.update(id, {});
      expect(transactionRepository.getById(id)!.updatedAt).not.toBe('2020-01-01T00:00:00.000Z');
    });
  });

  describe('delete', () => {
    it('removes the row and writes no tombstone (that is the service\'s job, GOTCHAS)', () => {
      const id = makeTransaction();
      transactionRepository.delete(id);
      expect(transactionRepository.getById(id)).toBeNull();
      expect(db.getFirstSync('SELECT COUNT(*) AS c FROM sync_deletions')).toEqual({ c: 0 });
    });
  });

  describe('timestamps written by the database default', () => {
    it('use the non-ISO "YYYY-MM-DD HH:MM:SS" format (GOTCHAS)', () => {
      db.runSync(`INSERT INTO transactions (amount, type, date) VALUES (1, 'expense', '2026-03-15')`);
      expect(transactionRepository.getAll()[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });
  });

  describe('getCategoryTotalsForDateRange', () => {
    it('sums expenses per category inside the range, biggest first', () => {
      const food = makeCategory({ emoji: '🍎', name: 'Food' });
      const fun = makeCategory({ emoji: '🎬', name: 'Fun' });
      makeTransaction({ categoryId: food, amount: 10, date: '2026-03-02' });
      makeTransaction({ categoryId: food, amount: 15.5, date: '2026-03-31T23:59:00.000Z' });
      makeTransaction({ categoryId: fun, amount: 40, date: '2026-03-10' });
      makeTransaction({ categoryId: fun, amount: 999, date: '2026-04-01' }); // outside
      expect(transactionRepository.getCategoryTotalsForDateRange('2026-03-01', '2026-03-31')).toEqual([
        { categoryId: fun, categoryName: 'Fun', emoji: '🎬', totalSpent: 40 },
        { categoryId: food, categoryName: 'Food', emoji: '🍎', totalSpent: 25.5 },
      ]);
    });

    it('ignores income, and transactions without a category', () => {
      const cat = makeCategory({ name: 'C' });
      makeTransaction({ categoryId: cat, amount: 5, type: 'income', date: '2026-03-02' });
      makeTransaction({ categoryId: null, amount: 7, date: '2026-03-02' });
      expect(transactionRepository.getCategoryTotalsForDateRange('2026-03-01', '2026-03-31')).toEqual([]);
    });

    it('can report income instead', () => {
      const cat = makeCategory({ emoji: '💼', name: 'Salary', type: 'income' });
      makeTransaction({ categoryId: cat, amount: 2000, type: 'income', date: '2026-03-02' });
      makeTransaction({ categoryId: cat, amount: 5, type: 'expense', date: '2026-03-02' });
      expect(transactionRepository.getCategoryTotalsForDateRange('2026-03-01', '2026-03-31', 'income')).toEqual([
        { categoryId: cat, categoryName: 'Salary', emoji: '💼', totalSpent: 2000 },
      ]);
    });

    it('shows 💰 for a category without an emoji', () => {
      const cat = makeCategory({ emoji: null, name: 'Plain' });
      makeTransaction({ categoryId: cat, amount: 1, date: '2026-03-02' });
      expect(transactionRepository.getCategoryTotalsForDateRange('2026-03-01', '2026-03-31')[0].emoji).toBe('💰');
    });
  });

  describe('getExpenseTotalForDateRange', () => {
    beforeEach(() => {
      const a = makeCategory({ name: 'A' });
      const b = makeCategory({ name: 'B' });
      makeTransaction({ categoryId: a, amount: 10, date: '2026-03-02' });
      makeTransaction({ categoryId: b, amount: 20, date: '2026-03-31T23:59:00.000Z' });
      makeTransaction({ categoryId: null, amount: 5, date: '2026-03-05' });
      makeTransaction({ categoryId: a, amount: 100, type: 'income', date: '2026-03-05' });
      makeTransaction({ categoryId: a, amount: 1000, date: '2026-04-01' });
    });

    it('sums all expenses in the range, including uncategorised ones', () => {
      expect(transactionRepository.getExpenseTotalForDateRange('2026-03-01', '2026-03-31')).toBe(35);
    });

    it('can be limited to one category, and null or undefined means all', () => {
      const a = (db.getFirstSync(`SELECT id FROM categories WHERE name = 'A'`) as any).id;
      expect(transactionRepository.getExpenseTotalForDateRange('2026-03-01', '2026-03-31', a)).toBe(10);
      expect(transactionRepository.getExpenseTotalForDateRange('2026-03-01', '2026-03-31', null)).toBe(35);
      expect(transactionRepository.getExpenseTotalForDateRange('2026-03-01', '2026-03-31', undefined)).toBe(35);
    });

    it('can sum income', () => {
      expect(transactionRepository.getExpenseTotalForDateRange('2026-03-01', '2026-03-31', null, 'income')).toBe(100);
    });

    it('returns 0 when nothing matches', () => {
      expect(transactionRepository.getExpenseTotalForDateRange('2027-01-01', '2027-01-31')).toBe(0);
    });
  });

  describe('foreign (read-only) transactions', () => {
    const data = (over: Partial<{ amount: number; date: string; note: string; categoryId: number }> = {}) => ({
      amount: 4.5,
      type: 'expense' as const,
      date: '2026-03-10',
      updatedAt: '2026-03-11T00:00:00.000Z',
      ...over,
    });

    it('upsertForeignTransaction inserts a read-only row owned by the other person', () => {
      transactionRepository.upsertForeignTransaction('bob', 'k1', data({ note: 'coffee' }));
      expect(transactionRepository.getForeign()).toMatchObject([
        { amount: 4.5, note: 'coffee', ownerKey: 'bob', isReadOnly: 1, updatedAt: '2026-03-11T00:00:00.000Z' },
      ]);
    });

    it('updates in place when the same owner, date and amount arrive again', () => {
      transactionRepository.upsertForeignTransaction('bob', 'k1', data({ note: 'v1' }));
      transactionRepository.upsertForeignTransaction('bob', 'k1', data({ note: 'v2' }));
      const rows = transactionRepository.getForeign();
      expect(rows).toHaveLength(1);
      expect(rows[0].note).toBe('v2');
    });

    it('two identical purchases on one day collapse into one row (GOTCHAS: dedupe by owner+date+amount)', () => {
      transactionRepository.upsertForeignTransaction('bob', 'coffee-1', data({ note: 'coffee' }));
      transactionRepository.upsertForeignTransaction('bob', 'coffee-2', data({ note: 'coffee' }));
      expect(transactionRepository.getForeign()).toHaveLength(1);
    });

    it('keeps rows apart when the amount, the date or the owner differs', () => {
      transactionRepository.upsertForeignTransaction('bob', 'a', data());
      transactionRepository.upsertForeignTransaction('bob', 'b', data({ amount: 5 }));
      transactionRepository.upsertForeignTransaction('bob', 'c', data({ date: '2026-03-11' }));
      transactionRepository.upsertForeignTransaction('alice', 'd', data());
      expect(transactionRepository.getForeign()).toHaveLength(4);
    });

    it('stores a missing category and note as NULL', () => {
      transactionRepository.upsertForeignTransaction('bob', 'k', data());
      expect(transactionRepository.getForeign()[0]).toMatchObject({ categoryId: null, note: null });
    });

    it('creates the unused unique index on every call (GOTCHAS: vestigial)', () => {
      transactionRepository.upsertForeignTransaction('bob', 'k', data());
      transactionRepository.upsertForeignTransaction('bob', 'k', data());
      const indexes = db.getAllSync(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_transactions_foreign_key'`);
      expect(indexes).toHaveLength(1);
    });

    it('deleteForeignBySyncKey removes the matching read-only row only', () => {
      transactionRepository.upsertForeignTransaction('bob', 'a', data());
      transactionRepository.upsertForeignTransaction('alice', 'b', data());
      makeTransaction({ amount: 4.5, date: '2026-03-10' }); // my own, same date and amount
      transactionRepository.deleteForeignBySyncKey('bob', '2026-03-10', 4.5);
      expect(transactionRepository.getForeign().map((t) => t.ownerKey)).toEqual(['alice']);
      expect(transactionRepository.getAll()).toHaveLength(2); // alice's row and my own survive
    });

    it('getForeign returns only read-only rows, newest first', () => {
      makeTransaction({ note: 'mine' });
      transactionRepository.upsertForeignTransaction('bob', 'a', data({ date: '2026-03-01', note: 'older' }));
      transactionRepository.upsertForeignTransaction('bob', 'b', data({ date: '2026-03-20', amount: 9, note: 'newer' }));
      expect(transactionRepository.getForeign().map((t) => t.note)).toEqual(['newer', 'older']);
    });
  });
});
