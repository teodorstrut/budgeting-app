import db from '@/database/connection';
import { transactionService } from '@/services/transactionService';
import { transactionRepository } from '@/database/repositories/transactionRepository';
import { syncDeletionRepository } from '@/database/repositories/syncDeletionRepository';
import { freshDb } from '@/tests/support/db';
import { makeCategory, makeTransaction, setSetting } from '@/tests/support/factories';
import { freezeTime } from '@/tests/support/time';

const countRows = (table: string): number => (db.getFirstSync(`SELECT COUNT(*) AS c FROM ${table}`) as any).c;

describe('transactionService', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  describe('addTransaction validation', () => {
    const valid = { amount: 10, type: 'expense' as const, date: '2026-03-15' };

    it('stores a valid transaction and returns its id', () => {
      const cat = makeCategory();
      const id = transactionService.addTransaction({ ...valid, categoryId: cat, note: 'x' });
      expect(transactionRepository.getById(id)).toMatchObject({ amount: 10, categoryId: cat, note: 'x' });
    });

    it('accepts a transaction without a category', () => {
      expect(() => transactionService.addTransaction(valid)).not.toThrow();
    });

    it.each([
      ['zero', 0],
      ['negative', -5],
      ['NaN', NaN],
      ['Infinity', Infinity],
      ['a string', '5' as unknown as number],
      ['missing', undefined as unknown as number],
    ])('rejects an amount that is %s', (_label, amount) => {
      expect(() => transactionService.addTransaction({ ...valid, amount })).toThrow('Amount must be a positive number.');
      expect(countRows('transactions')).toBe(0);
    });

    it.each(['transfer', '', 'Income'])('rejects the type %p', (type) => {
      expect(() => transactionService.addTransaction({ ...valid, type: type as any })).toThrow("Type must be 'income' or 'expense'.");
    });

    it.each(['', 'not a date', '2026-13-45'])('rejects the date %p', (date) => {
      expect(() => transactionService.addTransaction({ ...valid, date })).toThrow('Date must be a valid ISO string.');
    });

    it('accepts a full ISO date-time', () => {
      expect(() => transactionService.addTransaction({ ...valid, date: '2026-03-15T23:59:00.000Z' })).not.toThrow();
    });

    it('rejects a category that does not exist', () => {
      expect(() => transactionService.addTransaction({ ...valid, categoryId: 999 })).toThrow('Category with id 999 does not exist.');
    });
  });

  describe('addTransactions (all or nothing)', () => {
    const valid = { amount: 10, type: 'expense' as const, date: '2026-03-15' };

    it('stores every item and returns their ids in order', () => {
      const a = makeCategory();
      const b = makeCategory();
      const ids = transactionService.addTransactions([
        { ...valid, amount: 3.5, categoryId: a, note: 'first' },
        { ...valid, amount: 6.5, categoryId: b },
      ]);
      expect(ids).toHaveLength(2);
      expect(transactionRepository.getById(ids[0])).toMatchObject({ amount: 3.5, categoryId: a, note: 'first' });
      expect(transactionRepository.getById(ids[1])).toMatchObject({ amount: 6.5, categoryId: b });
      expect(ids[1]).not.toBe(ids[0]);
    });

    it('an empty list does nothing and returns an empty list', () => {
      expect(transactionService.addTransactions([])).toEqual([]);
      expect(countRows('transactions')).toBe(0);
    });

    it('saves nothing when any item is invalid, even the last one, and says why', () => {
      const cat = makeCategory();
      expect(() =>
        transactionService.addTransactions([
          { ...valid, categoryId: cat },
          { ...valid, categoryId: cat },
          { ...valid, amount: 0, categoryId: cat },
        ])
      ).toThrow('Amount must be a positive number.');
      expect(countRows('transactions')).toBe(0);
    });

    it('uses the same checks as addTransaction: type, date and category', () => {
      expect(() => transactionService.addTransactions([{ ...valid }, { ...valid, type: 'transfer' as any }])).toThrow(
        "Type must be 'income' or 'expense'."
      );
      expect(() => transactionService.addTransactions([{ ...valid }, { ...valid, date: 'nope' }])).toThrow(
        'Date must be a valid ISO string.'
      );
      expect(() => transactionService.addTransactions([{ ...valid }, { ...valid, categoryId: 999 }])).toThrow(
        'Category with id 999 does not exist.'
      );
      expect(countRows('transactions')).toBe(0);
    });

    it('validates before it writes anything (no transaction is even opened for invalid input)', () => {
      const execSync = jest.spyOn(db, 'execSync');
      expect(() => transactionService.addTransactions([{ ...valid, amount: -1 }])).toThrow();
      expect(execSync).not.toHaveBeenCalled();
    });

    it('rolls everything back and rethrows when an insert fails part way', () => {
      const cat = makeCategory();
      const create = transactionRepository.create;
      let calls = 0;
      jest.spyOn(transactionRepository, 'create').mockImplementation((t) => {
        calls += 1;
        if (calls === 3) throw new Error('insert failed');
        return create(t);
      });
      expect(() =>
        transactionService.addTransactions([
          { ...valid, categoryId: cat },
          { ...valid, categoryId: cat },
          { ...valid, categoryId: cat },
        ])
      ).toThrow('insert failed');
      expect(calls).toBe(3);
      expect(countRows('transactions')).toBe(0);
      // The database transaction was closed: starting a new one works.
      expect(() => db.execSync('BEGIN TRANSACTION')).not.toThrow();
      db.execSync('ROLLBACK');
    });

    it('leaves earlier transactions alone when it fails', () => {
      makeTransaction({ note: 'already there' });
      jest.spyOn(transactionRepository, 'create').mockImplementation(() => {
        throw new Error('insert failed');
      });
      expect(() => transactionService.addTransactions([valid])).toThrow('insert failed');
      expect(countRows('transactions')).toBe(1);
    });
  });

  describe('updateTransaction', () => {
    it('changes the given fields and keeps the rest', () => {
      const cat = makeCategory();
      const id = makeTransaction({ amount: 10, note: 'keep', categoryId: cat });
      transactionService.updateTransaction(id, { amount: 20 });
      expect(transactionRepository.getById(id)).toMatchObject({ amount: 20, note: 'keep', categoryId: cat });
    });

    it('fails for an unknown id', () => {
      expect(() => transactionService.updateTransaction(999, { amount: 1 })).toThrow('Transaction with id 999 does not exist.');
    });

    it('validates the result, not just the changes', () => {
      const id = makeTransaction({ amount: 10 });
      expect(() => transactionService.updateTransaction(id, { amount: -1 })).toThrow('Amount must be a positive number.');
      expect(() => transactionService.updateTransaction(id, { type: 'x' as any })).toThrow("Type must be 'income' or 'expense'.");
      expect(() => transactionService.updateTransaction(id, { date: 'nope' })).toThrow('Date must be a valid ISO string.');
      expect(() => transactionService.updateTransaction(id, { categoryId: 999 })).toThrow('does not exist');
      expect(transactionRepository.getById(id)?.amount).toBe(10);
    });

    it('accepts an existing transaction that has no category', () => {
      const id = makeTransaction({ categoryId: null });
      expect(() => transactionService.updateTransaction(id, { note: 'now with a note' })).not.toThrow();
    });
  });

  describe('deleteTransaction', () => {
    it('removes the transaction and records a tombstone with the time of deletion', () => {
      freezeTime(2026, 4, 2, 8, 0, 0);
      const id = makeTransaction();
      transactionService.deleteTransaction(id);
      expect(transactionRepository.getById(id)).toBeNull();
      expect(syncDeletionRepository.getDeletedSince('2000-01-01T00:00:00.000Z')).toEqual([
        { transactionId: id, deletedAt: new Date(2026, 3, 2, 8, 0, 0).toISOString() },
      ]);
    });

    it('deleting through the repository directly leaves no tombstone (GOTCHAS)', () => {
      const id = makeTransaction();
      transactionRepository.delete(id);
      expect(countRows('sync_deletions')).toBe(0);
    });

    it('does nothing, and records no tombstone, for an id that does not exist', () => {
      makeTransaction();
      expect(() => transactionService.deleteTransaction(999)).not.toThrow();
      expect(countRows('sync_deletions')).toBe(0);
      expect(countRows('transactions')).toBe(1);
    });

    it('a second delete of the same transaction keeps the first tombstone time', () => {
      freezeTime(2026, 4, 2, 8, 0, 0);
      const id = makeTransaction();
      transactionService.deleteTransaction(id);
      freezeTime(2026, 4, 9, 8, 0, 0);
      transactionService.deleteTransaction(id);
      expect(syncDeletionRepository.getDeletedSince('2000-01-01T00:00:00.000Z')).toEqual([
        { transactionId: id, deletedAt: new Date(2026, 3, 2, 8, 0, 0).toISOString() },
      ]);
    });

    it('rolls everything back and rethrows when recording the tombstone fails', () => {
      const id = makeTransaction();
      jest.spyOn(syncDeletionRepository, 'recordTransactionDeletion').mockImplementation(() => {
        throw new Error('tombstone failed');
      });
      expect(() => transactionService.deleteTransaction(id)).toThrow('tombstone failed');
      expect(transactionRepository.getById(id)).not.toBeNull();
      // The transaction was closed: starting a new one works.
      expect(() => db.execSync('BEGIN TRANSACTION')).not.toThrow();
      db.execSync('ROLLBACK');
    });

    it('rolls the tombstone back when the delete itself fails', () => {
      const id = makeTransaction();
      jest.spyOn(transactionRepository, 'delete').mockImplementation(() => {
        throw new Error('delete failed');
      });
      expect(() => transactionService.deleteTransaction(id)).toThrow('delete failed');
      expect(countRows('sync_deletions')).toBe(0);
      expect(transactionRepository.getById(id)).not.toBeNull();
    });
  });

  describe('summaries', () => {
    beforeEach(() => {
      makeTransaction({ type: 'income', amount: 2000, date: '2026-03-01' });
      makeTransaction({ type: 'expense', amount: 300.5, date: '2026-03-10' });
      makeTransaction({ type: 'expense', amount: 50, date: '2026-03-31T23:59:00.000Z' });
      makeTransaction({ type: 'expense', amount: 999, date: '2026-04-01' });
    });

    it('getSummaryForDateRange totals income and expenses and works out the balance', () => {
      expect(transactionService.getSummaryForDateRange('2026-03-01', '2026-03-31')).toEqual({
        totalIncome: 2000,
        totalExpenses: 350.5,
        balance: 1649.5,
      });
    });

    it('counts a timestamped transaction on the last day of the range', () => {
      expect(transactionService.getSummaryForDateRange('2026-03-31', '2026-03-31').totalExpenses).toBe(50);
    });

    it('returns zeros for an empty range, and a negative balance when spending exceeds income', () => {
      expect(transactionService.getSummaryForDateRange('2027-01-01', '2027-01-31')).toEqual({
        totalIncome: 0,
        totalExpenses: 0,
        balance: 0,
      });
      expect(transactionService.getSummaryForDateRange('2026-04-01', '2026-04-30').balance).toBe(-999);
    });

    it('getCurrentMonthSummary uses the month start day setting (day 1)', () => {
      freezeTime(2026, 3, 20);
      expect(transactionService.getCurrentMonthSummary().totalExpenses).toBe(350.5);
    });

    it('getCurrentMonthSummary uses the month start day setting (day 15)', () => {
      setSetting('monthStartDay', '15');
      makeTransaction({ type: 'expense', amount: 7, date: '2026-03-16' });
      makeTransaction({ type: 'expense', amount: 3, date: '2026-04-14' });
      freezeTime(2026, 3, 20); // period 15 March to 14 April
      expect(transactionService.getCurrentMonthSummary().totalExpenses).toBe(50 + 999 + 7 + 3);
    });

    it('getMonthlySummaries gives one summary per period', () => {
      freezeTime(2026, 5, 1);
      expect(transactionService.getMonthlySummaries('2026-03-01', '2026-04-30')).toEqual([
        { startDate: '2026-03-01', endDate: '2026-03-31', summary: { totalIncome: 2000, totalExpenses: 350.5, balance: 1649.5 } },
        { startDate: '2026-04-01', endDate: '2026-04-30', summary: { totalIncome: 0, totalExpenses: 999, balance: -999 } },
      ]);
    });

    it('getMonthlySummaries follows the month start day', () => {
      setSetting('monthStartDay', '15');
      const periods = transactionService.getMonthlySummaries('2026-03-01', '2026-04-30').map((p) => [p.startDate, p.endDate]);
      expect(periods).toEqual([
        ['2026-03-01', '2026-03-14'],
        ['2026-03-15', '2026-04-14'],
        ['2026-04-15', '2026-04-30'],
      ]);
    });
  });

  describe('lists', () => {
    beforeEach(() => {
      for (let day = 1; day <= 12; day++) {
        makeTransaction({ amount: day, date: `2026-03-${String(day).padStart(2, '0')}`, note: `d${day}` });
      }
    });

    it('getTransactions returns everything, newest first', () => {
      const all = transactionService.getTransactions();
      expect(all).toHaveLength(12);
      expect(all[0].note).toBe('d12');
    });

    it('getRecentTransactions returns the newest 10 by default, or the given limit', () => {
      expect(transactionService.getRecentTransactions()).toHaveLength(10);
      expect(transactionService.getRecentTransactions(3).map((t) => t.note)).toEqual(['d12', 'd11', 'd10']);
    });

    it('getRecentTransactionsForDateRange limits within the range', () => {
      expect(transactionService.getRecentTransactionsForDateRange('2026-03-01', '2026-03-05').map((t) => t.note)).toEqual([
        'd5', 'd4', 'd3', 'd2', 'd1',
      ]);
      expect(transactionService.getRecentTransactionsForDateRange('2026-03-01', '2026-03-12', 2)).toHaveLength(2);
    });

    it('getTransactionsForCurrentMonth returns the current period newest first, optionally limited', () => {
      makeTransaction({ amount: 1, date: '2026-02-20', note: 'last period' });
      freezeTime(2026, 3, 20);
      const all = transactionService.getTransactionsForCurrentMonth();
      expect(all).toHaveLength(12);
      expect(all[0].note).toBe('d12');
      expect(transactionService.getTransactionsForCurrentMonth(2).map((t) => t.note)).toEqual(['d12', 'd11']);
    });
  });

  describe('category queries', () => {
    it('getCategorySpendingForMonth, getSpendingEvolutionForPeriods and getTransactionsForCategory use the date range', () => {
      const food = makeCategory({ emoji: '🍎', name: 'Food' });
      const fun = makeCategory({ emoji: '🎬', name: 'Fun' });
      makeTransaction({ categoryId: food, amount: 10, date: '2026-03-05', note: 'a' });
      makeTransaction({ categoryId: food, amount: 5, date: '2026-04-05', note: 'b' });
      makeTransaction({ categoryId: fun, amount: 20, date: '2026-04-06', note: 'c' });

      expect(transactionService.getCategorySpendingForMonth('2026-04-01', '2026-04-30')).toEqual([
        { categoryId: fun, categoryName: 'Fun', emoji: '🎬', totalSpent: 20 },
        { categoryId: food, categoryName: 'Food', emoji: '🍎', totalSpent: 5 },
      ]);

      const periods = [
        { start: '2026-03-01', end: '2026-03-31' },
        { start: '2026-04-01', end: '2026-04-30' },
      ];
      expect(transactionService.getSpendingEvolutionForPeriods(periods).map((p) => p.total)).toEqual([10, 25]);
      expect(transactionService.getSpendingEvolutionForPeriods(periods, food).map((p) => p.total)).toEqual([10, 5]);
      expect(transactionService.getSpendingEvolutionForPeriods(periods, null).map((p) => p.total)).toEqual([10, 25]);

      expect(transactionService.getTransactionsForCategory(food, '2026-03-01', '2026-04-30').map((t) => t.note)).toEqual(['b', 'a']);
    });

    it('can report income instead of expenses', () => {
      const salary = makeCategory({ name: 'Salary', type: 'income' });
      makeTransaction({ categoryId: salary, type: 'income', amount: 1000, date: '2026-03-05' });
      expect(transactionService.getCategorySpendingForMonth('2026-03-01', '2026-03-31', 'income')[0].totalSpent).toBe(1000);
      expect(transactionService.getSpendingEvolutionForPeriods([{ start: '2026-03-01', end: '2026-03-31' }], null, 'income')[0].total).toBe(1000);
    });
  });

  describe('rows for Google sync', () => {
    it('getRowsForGoogleSync leaves out other people\'s read-only transactions and describes the category as text', () => {
      const food = makeCategory({ emoji: '🍎', name: 'Groceries' });
      const plain = makeCategory({ emoji: null, name: 'Plain' });
      makeTransaction({ categoryId: food, note: '  apples  ', amount: 3, date: '2026-03-01', updatedAt: '2026-03-01T10:00:00.000Z' });
      makeTransaction({ categoryId: plain, note: '   ', date: '2026-03-02' });
      makeTransaction({ categoryId: null, note: null, date: '2026-03-03' });
      makeTransaction({ note: 'bob\'s', ownerKey: 'bob', isReadOnly: 1 });

      const rows = transactionService.getRowsForGoogleSync();
      expect(rows).toHaveLength(3);
      expect(rows.find((r) => r.datetime === '2026-03-01')).toMatchObject({ name: 'apples', category: '🍎 Groceries', amount: 3, type: 'expense' });
      expect(rows.find((r) => r.datetime === '2026-03-02')).toMatchObject({ name: 'Untitled transaction', category: 'Plain' });
      expect(rows.find((r) => r.datetime === '2026-03-03')).toMatchObject({ name: 'Untitled transaction', category: 'Uncategorized' });
    });

    it('normalises the database default timestamp format to ISO (GOTCHAS)', () => {
      makeTransaction({ updatedAt: '2026-03-15 10:00:00', date: '2026-03-01' });
      makeTransaction({ updatedAt: '2026-03-16T10:00:00.000Z', date: '2026-03-02' });
      makeTransaction({ updatedAt: null, date: '2026-03-03' });
      const rows = transactionService.getRowsForGoogleSync();
      expect(rows.find((r) => r.datetime === '2026-03-01')?.updatedAt).toBe('2026-03-15T10:00:00Z');
      expect(rows.find((r) => r.datetime === '2026-03-02')?.updatedAt).toBe('2026-03-16T10:00:00.000Z');
      expect(rows.find((r) => r.datetime === '2026-03-03')?.updatedAt).toBe('');
    });

    it('getRowsChangedSince returns only changed, own transactions', () => {
      makeTransaction({ note: 'old', updatedAt: '2026-03-01T00:00:00.000Z' });
      makeTransaction({ note: 'new', updatedAt: '2026-03-20T00:00:00.000Z' });
      makeTransaction({ note: 'foreign', updatedAt: '2026-03-20T00:00:00.000Z', ownerKey: 'bob', isReadOnly: 1 });
      expect(transactionService.getRowsChangedSince('2026-03-10T00:00:00.000Z').map((r) => r.name)).toEqual(['new']);
    });

    it('getDeletedRowsChangedSince lists tombstones after the given time with ISO timestamps', () => {
      db.runSync(`INSERT INTO sync_deletions (transactionId, deletedAt) VALUES (1, '2026-03-05 10:00:00')`);
      db.runSync(`INSERT INTO sync_deletions (transactionId, deletedAt) VALUES (2, '2026-03-12T10:00:00.000Z')`);
      expect(transactionService.getDeletedRowsChangedSince('2026-03-01')).toEqual([
        { id: 1, deletedAt: '2026-03-05T10:00:00Z' },
        { id: 2, deletedAt: '2026-03-12T10:00:00.000Z' },
      ]);
    });
  });
});
