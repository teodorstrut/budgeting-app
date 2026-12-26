/**
 * The demo-data generator is developer-only. These tests pin what it does and
 * that it refuses to run outside development, before it is moved behind a
 * development-only require in app/settings.tsx (docs/v2/tech/phase-0-testing.md 3.2).
 * Values are random, so the tests check ranges and invariants.
 */
import db from '@/database/connection';
import { seedMockData } from '@/database/mockData';
import { freshDb } from '@/tests/support/db';
import { makeBudget, makeCategory, makeTransaction } from '@/tests/support/factories';
import { freezeTime } from '@/tests/support/time';

const count = (table: string): number => (db.getFirstSync(`SELECT COUNT(*) AS c FROM ${table}`) as any).c;

describe('seedMockData', () => {
  beforeEach(() => {
    freshDb();
    freezeTime(2026, 6, 15, 12);
  });

  it('loads 25 categories, 15 budgets and a plausible number of transactions, and reports them', () => {
    const summary = seedMockData();
    expect(summary.categories).toBe(25);
    expect(summary.budgets).toBe(15);
    // 6 months of 20 to 40 transactions each
    expect(summary.transactions).toBeGreaterThanOrEqual(120);
    expect(summary.transactions).toBeLessThanOrEqual(240);
    expect(count('categories')).toBe(25);
    expect(count('budgets')).toBe(15);
    expect(count('transactions')).toBe(summary.transactions);
  });

  it('replaces whatever data was there', () => {
    const old = makeCategory({ name: 'Old category' });
    makeTransaction({ categoryId: old });
    makeBudget(old, 5);
    seedMockData();
    expect(db.getFirstSync(`SELECT COUNT(*) AS c FROM categories WHERE name = 'Old category'`)).toEqual({ c: 0 });
  });

  it('gives every month a salary, and every transaction a valid category, type, amount and date', () => {
    seedMockData();
    const rows = db.getAllSync(
      `SELECT t.amount, t.type, t.date, c.type AS categoryType, c.name AS categoryName
       FROM transactions t JOIN categories c ON c.id = t.categoryId`
    );
    expect(rows).toHaveLength(count('transactions'));
    for (const r of rows) {
      expect(r.amount).toBeGreaterThan(0);
      expect(r.type).toBe(r.categoryType);
      expect(r.date <= new Date().toISOString()).toBe(true);
    }
    // Grouped by LOCAL month, as the generator picks its dates: a salary in the first or last hours of a
    // month has a UTC date in the neighbouring month, which made this fail at random in test:tz.
    const localMonth = (iso: string) => {
      const d = new Date(iso);
      return `${d.getFullYear()}-${d.getMonth()}`;
    };
    const salaryMonths = new Set(rows.filter((r: any) => r.categoryName === 'Salary').map((r: any) => localMonth(r.date)));
    expect(salaryMonths.size).toBe(6);
  });

  it('only budgets expense categories', () => {
    seedMockData();
    expect(
      db.getFirstSync(`SELECT COUNT(*) AS c FROM budgets b JOIN categories c ON c.id = b.categoryId WHERE c.type = 'income'`)
    ).toEqual({ c: 0 });
  });

  it('refuses to run when not in development', () => {
    const original = (global as any).__DEV__;
    (global as any).__DEV__ = false;
    try {
      expect(() => seedMockData()).toThrow('dev-only');
    } finally {
      (global as any).__DEV__ = original;
    }
  });
});
