/**
 * Comparing databases in the backup tests (docs/v2/tech/phase-1-backup.md 8.1). Plain SQL on purpose,
 * so the comparison does not share a bug with the code it checks.
 */
import db from '@/database/connection';
import { transactionService } from '@/services/transactionService';
import { baselineTotals } from './fixtures/baseline';

/** What a backup carries: every row and column of the three tables (not budgets.id) and the two preferences. */
export const snapshotDb = (): Record<'categories' | 'budgets' | 'transactions' | 'settings', any[]> => ({
  categories: db.getAllSync('SELECT * FROM categories ORDER BY id'),
  budgets: db.getAllSync('SELECT categoryId, amount FROM budgets ORDER BY categoryId'),
  transactions: db.getAllSync('SELECT * FROM transactions ORDER BY id'),
  settings: db.getAllSync(`SELECT key, value FROM settings WHERE key IN ('monthStartDay', 'theme') ORDER BY key`),
});

/** Everything in the database, counters and Sheets tables included: for "nothing was changed". */
export const snapshotWholeDb = (): Record<string, unknown[]> => {
  const tables = db.getAllSync(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`) as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name, db.getAllSync(`SELECT rowid AS _rowid, * FROM "${name}" ORDER BY rowid`)]));
};

export const expectSameData = (actual: ReturnType<typeof snapshotDb>, expected: ReturnType<typeof snapshotDb>): void => {
  expect(actual).toEqual(expected);
};

/** The app's own summaries of the current database equal the hand-calculated baseline totals. */
export const expectBaselineTotals = (): void => {
  ([1, 15] as const).forEach((startDay) => {
    db.runSync(`UPDATE settings SET value = ? WHERE key = 'monthStartDay'`, [String(startDay)]);
    const periods = baselineTotals[startDay];
    const summaries = transactionService.getMonthlySummaries(periods[0].start, periods[periods.length - 1].end);
    expect(summaries.map(({ startDate, endDate }) => [startDate, endDate])).toEqual(periods.map((p) => [p.start, p.end]));
    periods.forEach((period, i) => {
      expect(summaries[i].summary.totalIncome).toBeCloseTo(period.income, 6);
      expect(summaries[i].summary.totalExpenses).toBeCloseTo(period.expenses, 6);
      expect(summaries[i].summary.balance).toBeCloseTo(period.balance, 6);
      const spent = transactionService.getCategorySpendingForMonth(period.start, period.end);
      expect(spent.map((s) => s.categoryId).sort()).toEqual(Object.keys(period.byCategory).map(Number).sort());
      spent.forEach((s) => expect(s.totalSpent).toBeCloseTo(period.byCategory[s.categoryId], 6));
    });
  });
};
