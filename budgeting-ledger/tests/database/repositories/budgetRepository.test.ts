import db from '@/database/connection';
import { budgetRepository } from '@/database/repositories/budgetRepository';
import { freshDb } from '@/tests/support/db';
import { makeBudget, makeCategory } from '@/tests/support/factories';

describe('budgetRepository', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  it('upsert inserts a budget for a category', () => {
    const cat = makeCategory();
    budgetRepository.upsert(cat, 250);
    expect(budgetRepository.getByCategory(cat)).toMatchObject({ categoryId: cat, amount: 250 });
  });

  it('upsert replaces the amount: one budget per category', () => {
    const cat = makeCategory();
    budgetRepository.upsert(cat, 100);
    budgetRepository.upsert(cat, 300);
    expect(budgetRepository.getAll()).toHaveLength(1);
    expect(budgetRepository.getByCategory(cat)?.amount).toBe(300);
  });

  it('upsert is INSERT OR REPLACE, so the row id changes on every update (GOTCHAS)', () => {
    const cat = makeCategory();
    budgetRepository.upsert(cat, 100);
    const before = budgetRepository.getByCategory(cat)!.id;
    budgetRepository.upsert(cat, 200);
    const after = budgetRepository.getByCategory(cat)!.id;
    expect(after).not.toBe(before);
  });

  it('allows a budget of zero but not a negative one', () => {
    const cat = makeCategory();
    budgetRepository.upsert(cat, 0);
    expect(budgetRepository.getByCategory(cat)?.amount).toBe(0);
    expect(() => budgetRepository.upsert(cat, -1)).toThrow(/CHECK/);
  });

  it('refuses a budget for a category that does not exist', () => {
    expect(() => budgetRepository.upsert(999, 10)).toThrow(/FOREIGN KEY/);
  });

  it('getByCategory returns null when there is no budget', () => {
    expect(budgetRepository.getByCategory(makeCategory())).toBeNull();
  });

  it('getAll lists every budget', () => {
    const a = makeCategory();
    const b = makeCategory();
    makeBudget(a, 10);
    makeBudget(b, 20);
    expect(budgetRepository.getAll().map((x) => [x.categoryId, x.amount])).toEqual([
      [a, 10],
      [b, 20],
    ]);
  });

  it('delete removes one category budget and leaves the others', () => {
    const a = makeCategory();
    const b = makeCategory();
    makeBudget(a, 10);
    makeBudget(b, 20);
    budgetRepository.delete(a);
    expect(budgetRepository.getAll().map((x) => x.categoryId)).toEqual([b]);
  });

  it('deleteAll empties the table', () => {
    makeBudget(makeCategory(), 10);
    makeBudget(makeCategory(), 20);
    budgetRepository.deleteAll();
    expect(db.getFirstSync('SELECT COUNT(*) AS c FROM budgets')).toEqual({ c: 0 });
  });

  it('a category with a budget cannot be deleted', () => {
    const cat = makeCategory();
    makeBudget(cat, 10);
    expect(() => db.runSync('DELETE FROM categories WHERE id = ?', [cat])).toThrow(/FOREIGN KEY/);
  });
});
