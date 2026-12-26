/**
 * The baseline dataset against the app's own calculations (phase-1-backup.md 8.3), and the helpers the
 * backup tests stand on: a comparison or a fault that does not work would make those tests worthless.
 */
import db from '@/database/connection';
import { freshDb, injectFault } from '../support/db';
import { expectBaselineTotals, snapshotDb, snapshotWholeDb } from '../support/backupAssertions';
import { baselineTotals, baselineTransactions, loadBaseline } from '../support/fixtures/baseline';

beforeEach(() => {
  freshDb({ seed: false });
  loadBaseline();
});

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('baseline dataset', () => {
  it('gives the hand-calculated totals for month start day 1 and 15', () => {
    expect(baselineTransactions).toHaveLength(40);
    expectBaselineTotals();
  });

  it('has hand-calculated totals that agree with each other', () => {
    // every transaction is in exactly one period, so both views add up to the same money
    ([1, 15] as const).forEach((day) => {
      expect(sum(baselineTotals[day].map((p) => p.income))).toBeCloseTo(12515.5, 6);
      expect(sum(baselineTotals[day].map((p) => p.expenses))).toBeCloseTo(5341.9, 6);
    });
  });
});

describe('snapshots', () => {
  it.each([
    ['a category', `UPDATE categories SET name = 'x' WHERE id = 1`],
    ['a budget', 'UPDATE budgets SET amount = 1 WHERE categoryId = 1'],
    ['one cent in a transaction', 'UPDATE transactions SET amount = amount + 0.01 WHERE id = 40'],
    ['a timestamp', 'UPDATE transactions SET updatedAt = NULL WHERE id = 1'],
    ['a preference', `UPDATE settings SET value = 'light' WHERE key = 'theme'`],
  ])('notice a change to %s', (_, sql) => {
    const before = snapshotDb();
    const wholeBefore = snapshotWholeDb();
    db.runSync(sql);
    expect(snapshotDb()).not.toEqual(before);
    expect(snapshotWholeDb()).not.toEqual(wholeBefore);
  });

  it('the whole-database one also covers the Sheets tables and the id counters', () => {
    expect(Object.keys(snapshotWholeDb())).toEqual([
      'budgets', 'categories', 'settings', 'sqlite_sequence', 'sync_configs', 'sync_deletions', 'transactions',
    ]);
  });
});

describe('injectFault', () => {
  it('counts statements of all four methods and fails only the chosen one, without running it', () => {
    const fault = injectFault((n) => n === 2);
    expect(db.getFirstSync('SELECT 1 AS one')).toEqual({ one: 1 });
    expect(() => db.runSync('DELETE FROM budgets')).toThrow('injected fault');
    expect(db.getAllSync('SELECT * FROM budgets')).toHaveLength(3);
    db.execSync('DELETE FROM budgets');
    expect(fault.statements).toHaveLength(4);
    fault.restore();
    expect(db.getAllSync('SELECT * FROM budgets')).toHaveLength(0);
    expect(fault.statements).toHaveLength(4);
  });
});
