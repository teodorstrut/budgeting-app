import db from '@/database/connection';
import { budgetService } from '@/services/budgetService';
import { budgetRepository } from '@/database/repositories/budgetRepository';
import { transactionService } from '@/services/transactionService';
import { freshDb } from '@/tests/support/db';
import { makeBudget, makeCategory, makeTransaction } from '@/tests/support/factories';

const PERIOD: [string, string] = ['2026-03-01', '2026-03-31'];

describe('budgetService', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  describe('getBudgetsWithCategories', () => {
    it('adds the category name and emoji to each budget', () => {
      const cat = makeCategory({ emoji: '🍎', name: 'Food' });
      makeBudget(cat, 200);
      expect(budgetService.getBudgetsWithCategories()).toEqual([
        { categoryId: cat, categoryName: 'Food', emoji: '🍎', amount: 200 },
      ]);
    });

    it('shows 💰 for a category without an emoji', () => {
      makeBudget(makeCategory({ emoji: null, name: 'Plain' }), 10);
      expect(budgetService.getBudgetsWithCategories()[0].emoji).toBe('💰');
    });

    it('skips a budget whose category no longer exists', () => {
      const gone = makeCategory({ name: 'Gone' });
      const kept = makeCategory({ name: 'Kept' });
      makeBudget(gone, 10);
      makeBudget(kept, 20);
      db.execSync('PRAGMA foreign_keys = OFF');
      db.runSync('DELETE FROM categories WHERE id = ?', [gone]);
      db.execSync('PRAGMA foreign_keys = ON');
      expect(budgetService.getBudgetsWithCategories().map((b) => b.categoryName)).toEqual(['Kept']);
    });

    it('returns an empty list when there are no budgets', () => {
      expect(budgetService.getBudgetsWithCategories()).toEqual([]);
    });
  });

  describe('saveBudgets', () => {
    it('replaces all existing budgets with the given ones', () => {
      const a = makeCategory();
      const b = makeCategory();
      const c = makeCategory();
      makeBudget(a, 10);
      makeBudget(b, 20);
      budgetService.saveBudgets([{ categoryId: c, amount: 30 }, { categoryId: b, amount: 25 }]);
      expect(budgetRepository.getAll().map((x) => [x.categoryId, x.amount]).sort()).toEqual(
        [[b, 25], [c, 30]].sort()
      );
    });

    it('treats an amount of zero or less as "no budget"', () => {
      const a = makeCategory();
      const b = makeCategory();
      const c = makeCategory();
      makeBudget(a, 10);
      budgetService.saveBudgets([{ categoryId: a, amount: 0 }, { categoryId: b, amount: -5 }, { categoryId: c, amount: 12 }]);
      expect(budgetRepository.getAll().map((x) => x.categoryId)).toEqual([c]);
    });

    it('saving an empty list removes every budget', () => {
      makeBudget(makeCategory(), 10);
      budgetService.saveBudgets([]);
      expect(budgetService.hasBudgets()).toBe(false);
    });

    it('is all or nothing: a failure part-way leaves the old budgets exactly as they were', () => {
      const a = makeCategory();
      const b = makeCategory();
      makeBudget(a, 10);
      makeBudget(b, 20);
      expect(() => budgetService.saveBudgets([{ categoryId: a, amount: 99 }, { categoryId: 999, amount: 5 }])).toThrow(/FOREIGN KEY/);
      expect(budgetRepository.getAll().map((x) => [x.categoryId, x.amount])).toEqual([[a, 10], [b, 20]]);
      // the transaction was closed, so a new one can start
      expect(() => db.execSync('BEGIN TRANSACTION')).not.toThrow();
      db.execSync('ROLLBACK');
    });
  });

  describe('hasBudgets', () => {
    it('is false without budgets and true with at least one', () => {
      expect(budgetService.hasBudgets()).toBe(false);
      makeBudget(makeCategory(), 1);
      expect(budgetService.hasBudgets()).toBe(true);
    });
  });

  describe('getBudgetHealthData', () => {
    it('reports spent and delta (spent minus budget) for budgeted categories', () => {
      const cat = makeCategory({ emoji: '🍎', name: 'Food' });
      makeBudget(cat, 100);
      makeTransaction({ categoryId: cat, amount: 60, date: '2026-03-10' });
      makeTransaction({ categoryId: cat, amount: 55, date: '2026-03-12' });
      expect(budgetService.getBudgetHealthData(...PERIOD)).toEqual([
        { categoryId: cat, categoryName: 'Food', emoji: '🍎', amount: 100, spent: 115, delta: 15 },
      ]);
    });

    it('shows a negative delta when under budget', () => {
      const cat = makeCategory();
      makeBudget(cat, 100);
      makeTransaction({ categoryId: cat, amount: 40, date: '2026-03-10' });
      expect(budgetService.getBudgetHealthData(...PERIOD)[0].delta).toBe(-60);
    });

    it('leaves out budgeted categories with no spending in the period', () => {
      makeBudget(makeCategory(), 100);
      expect(budgetService.getBudgetHealthData(...PERIOD)).toEqual([]);
    });

    it('counts only expenses inside the period', () => {
      const cat = makeCategory();
      makeBudget(cat, 100);
      makeTransaction({ categoryId: cat, amount: 10, date: '2026-03-10' });
      makeTransaction({ categoryId: cat, amount: 500, type: 'income', date: '2026-03-10' });
      makeTransaction({ categoryId: cat, amount: 700, date: '2026-02-28' });
      makeTransaction({ categoryId: cat, amount: 900, date: '2026-04-01' });
      expect(budgetService.getBudgetHealthData(...PERIOD)[0].spent).toBe(10);
    });

    it('counts a date-only transaction on the first and last day', () => {
      const cat = makeCategory();
      makeBudget(cat, 100);
      makeTransaction({ categoryId: cat, amount: 1, date: '2026-03-01' });
      makeTransaction({ categoryId: cat, amount: 2, date: '2026-03-31' });
      expect(budgetService.getBudgetHealthData(...PERIOD)[0].spent).toBe(3);
    });

    it('counts a timestamped transaction on the first day', () => {
      const cat = makeCategory();
      makeBudget(cat, 100);
      makeTransaction({ categoryId: cat, amount: 4, date: '2026-03-01T00:00:00.000Z' });
      expect(budgetService.getBudgetHealthData(...PERIOD)[0].spent).toBe(4);
    });

    it('counts a timestamped transaction on the LAST day of the period, like History and Reports do', () => {
      const cat = makeCategory();
      makeBudget(cat, 100);
      makeTransaction({ categoryId: cat, amount: 25, date: '2026-03-31T23:59:00.000Z' });
      makeTransaction({ categoryId: cat, amount: 5, date: '2026-03-31T00:00:00.000Z' });
      makeTransaction({ categoryId: cat, amount: 1000, date: '2026-04-01T00:00:00.000Z' }); // next period
      expect(budgetService.getBudgetHealthData(...PERIOD)).toEqual([
        expect.objectContaining({ categoryId: cat, spent: 30, delta: -70 }),
      ]);
    });

    it('agrees with the summaries about every category, for random times of day on every day of two period shapes', () => {
      // A small seeded generator keeps the data the same on every run.
      let seed = 12345;
      const random = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };
      const cats = [makeCategory({ name: 'A' }), makeCategory({ name: 'B' }), makeCategory({ name: 'C' })];
      cats.forEach((c, i) => makeBudget(c, 100 * (i + 1)));
      for (let i = 0; i < 300; i++) {
        const dayOffset = Math.floor(random() * 75); // 15 Feb to 30 Apr
        const d = new Date(Date.UTC(2026, 1, 15 + dayOffset, Math.floor(random() * 24), Math.floor(random() * 60)));
        makeTransaction({
          categoryId: cats[Math.floor(random() * 3)],
          amount: Math.round(random() * 5000) / 100 + 1,
          date: d.toISOString(),
        });
      }
      for (const [start, end] of [['2026-03-01', '2026-03-31'], ['2026-03-15', '2026-04-14']] as [string, string][]) {
        const health = new Map(budgetService.getBudgetHealthData(start, end).map((e) => [e.categoryId, e.spent]));
        const summary = new Map(transactionService.getCategorySpendingForMonth(start, end).map((e) => [e.categoryId, e.totalSpent]));
        expect(health.size).toBe(summary.size);
        for (const [id, spent] of summary) expect(health.get(id)).toBeCloseTo(spent, 6);
      }
    });

    it('sorts by how close each category is to its budget (ratio), highest first', () => {
      const low = makeCategory({ name: 'Low' });
      const over = makeCategory({ name: 'Over' });
      const near = makeCategory({ name: 'Near' });
      makeBudget(low, 100);
      makeBudget(over, 50);
      makeBudget(near, 200);
      makeTransaction({ categoryId: low, amount: 10, date: '2026-03-05' }); // 10%
      makeTransaction({ categoryId: over, amount: 75, date: '2026-03-05' }); // 150%
      makeTransaction({ categoryId: near, amount: 180, date: '2026-03-05' }); // 90%
      expect(budgetService.getBudgetHealthData(...PERIOD).map((e) => e.categoryName)).toEqual(['Over', 'Near', 'Low']);
    });

    it('breaks a tie in ratio by the bigger spend', () => {
      const small = makeCategory({ name: 'Small' });
      const big = makeCategory({ name: 'Big' });
      makeBudget(small, 100);
      makeBudget(big, 200);
      makeTransaction({ categoryId: small, amount: 50, date: '2026-03-05' }); // 50%
      makeTransaction({ categoryId: big, amount: 100, date: '2026-03-05' }); // 50%
      expect(budgetService.getBudgetHealthData(...PERIOD).map((e) => e.categoryName)).toEqual(['Big', 'Small']);
    });

    it('handles a budget of zero (ratio treated as 0) without dividing by zero', () => {
      const zero = makeCategory({ name: 'Zero' });
      const other = makeCategory({ name: 'Other' });
      makeBudget(zero, 0);
      makeBudget(other, 100);
      makeTransaction({ categoryId: zero, amount: 30, date: '2026-03-05' });
      makeTransaction({ categoryId: other, amount: 10, date: '2026-03-05' });
      expect(budgetService.getBudgetHealthData(...PERIOD).map((e) => e.categoryName)).toEqual(['Other', 'Zero']);
    });

    it('orders two zero-budget categories by spend', () => {
      const small = makeCategory({ name: 'ZeroSmall' });
      const big = makeCategory({ name: 'ZeroBig' });
      makeBudget(small, 0);
      makeBudget(big, 0);
      makeTransaction({ categoryId: small, amount: 5, date: '2026-03-05' });
      makeTransaction({ categoryId: big, amount: 50, date: '2026-03-05' });
      expect(budgetService.getBudgetHealthData(...PERIOD).map((e) => e.categoryName)).toEqual(['ZeroBig', 'ZeroSmall']);
    });

    it('shows 💰 for a category without an emoji', () => {
      const cat = makeCategory({ emoji: null });
      makeBudget(cat, 10);
      makeTransaction({ categoryId: cat, amount: 1, date: '2026-03-05' });
      expect(budgetService.getBudgetHealthData(...PERIOD)[0].emoji).toBe('💰');
    });
  });

  describe('getAllCategoryBudgetData', () => {
    it('lists budgeted categories first (by ratio), then the others by spend, with budget null', () => {
      const budgetedLow = makeCategory({ emoji: '🅰️', name: 'BudgetedLow' });
      const budgetedHigh = makeCategory({ emoji: '🅱️', name: 'BudgetedHigh' });
      const unbudgetedBig = makeCategory({ emoji: '🎬', name: 'UnbudgetedBig' });
      const unbudgetedSmall = makeCategory({ emoji: null, name: 'UnbudgetedSmall' });
      makeBudget(budgetedLow, 100);
      makeBudget(budgetedHigh, 100);
      makeTransaction({ categoryId: budgetedLow, amount: 20, date: '2026-03-05' });
      makeTransaction({ categoryId: budgetedHigh, amount: 90, date: '2026-03-05' });
      makeTransaction({ categoryId: unbudgetedBig, amount: 500, date: '2026-03-05' });
      makeTransaction({ categoryId: unbudgetedSmall, amount: 5, date: '2026-03-05' });

      expect(budgetService.getAllCategoryBudgetData(...PERIOD)).toEqual([
        { categoryId: budgetedHigh, categoryName: 'BudgetedHigh', emoji: '🅱️', spent: 90, budget: 100 },
        { categoryId: budgetedLow, categoryName: 'BudgetedLow', emoji: '🅰️', spent: 20, budget: 100 },
        { categoryId: unbudgetedBig, categoryName: 'UnbudgetedBig', emoji: '🎬', spent: 500, budget: null },
        { categoryId: unbudgetedSmall, categoryName: 'UnbudgetedSmall', emoji: '💰', spent: 5, budget: null },
      ]);
    });

    it('returns an empty list when nothing was spent', () => {
      makeBudget(makeCategory(), 10);
      expect(budgetService.getAllCategoryBudgetData(...PERIOD)).toEqual([]);
    });

    it('keeps a budgeted category budgeted when its only spending is late on the last day', () => {
      const cat = makeCategory({ name: 'Late' });
      makeBudget(cat, 100);
      makeTransaction({ categoryId: cat, amount: 25, date: '2026-03-31T23:59:00.000Z' });
      expect(budgetService.getAllCategoryBudgetData(...PERIOD)).toEqual([
        expect.objectContaining({ categoryId: cat, spent: 25, budget: 100 }),
      ]);
    });
  });
});
