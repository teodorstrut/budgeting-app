import db from '@/database/connection';
import { categoryRepository } from '@/database/repositories/categoryRepository';
import { freshDb } from '@/tests/support/db';
import { makeCategory, makeTransaction } from '@/tests/support/factories';

describe('categoryRepository', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  describe('create', () => {
    it('stores the category and returns its id', () => {
      const id = categoryRepository.create({ emoji: '🍎', name: 'Fruit', type: 'expense' });
      expect(categoryRepository.getById(id)).toMatchObject({ id, emoji: '🍎', name: 'Fruit', type: 'expense' });
    });

    it('trims the name', () => {
      const id = categoryRepository.create({ emoji: '🍎', name: '  Fruit  ', type: 'expense' });
      expect(categoryRepository.getById(id)?.name).toBe('Fruit');
    });

    it('stores a missing emoji as NULL', () => {
      const id = categoryRepository.create({ name: 'No emoji', type: 'income' });
      expect(categoryRepository.getById(id)?.emoji).toBeNull();
    });

    it.each([['empty', ''], ['blank', '   '], ['missing', undefined]])('rejects a %s name', (_label, name) => {
      expect(() => categoryRepository.create({ name: name as string, type: 'expense' })).toThrow('Category name is required.');
    });

    it('rejects a type that is not income or expense', () => {
      expect(() => categoryRepository.create({ name: 'X', type: 'transfer' as any })).toThrow(
        "Category type must be 'income' or 'expense'."
      );
    });

    it('does not enforce unique names (duplicates are allowed)', () => {
      categoryRepository.create({ name: 'Same', type: 'expense' });
      categoryRepository.create({ name: 'Same', type: 'expense' });
      expect(categoryRepository.getAll()).toHaveLength(2);
    });
  });

  describe('getAll and getById', () => {
    it('returns every category, and null for an unknown id', () => {
      makeCategory({ name: 'A' });
      makeCategory({ name: 'B' });
      expect(categoryRepository.getAll().map((c) => c.name)).toEqual(['A', 'B']);
      expect(categoryRepository.getById(999)).toBeNull();
    });
  });

  describe('getAllSortedByUsage', () => {
    it('orders by number of transactions (most used first), then by name', () => {
      const rare = makeCategory({ name: 'Rare' });
      const often = makeCategory({ name: 'Often' });
      makeCategory({ name: 'Unused B' });
      makeCategory({ name: 'Unused A' });
      makeTransaction({ categoryId: rare });
      makeTransaction({ categoryId: often });
      makeTransaction({ categoryId: often });
      makeTransaction({ categoryId: often });

      expect(categoryRepository.getAllSortedByUsage().map((c) => c.name)).toEqual([
        'Often',
        'Rare',
        'Unused A',
        'Unused B',
      ]);
    });

    it('lists a category once however many transactions it has', () => {
      const id = makeCategory({ name: 'Once' });
      for (let i = 0; i < 5; i++) makeTransaction({ categoryId: id });
      expect(categoryRepository.getAllSortedByUsage()).toHaveLength(1);
    });
  });

  describe('update', () => {
    it('changes only the fields that are given', () => {
      const id = makeCategory({ emoji: '🍎', name: 'Old', type: 'expense' });
      categoryRepository.update(id, { name: 'New' });
      expect(categoryRepository.getById(id)).toMatchObject({ emoji: '🍎', name: 'New', type: 'expense' });
    });

    it('can change emoji and type', () => {
      const id = makeCategory({ emoji: '🍎', name: 'X', type: 'expense' });
      categoryRepository.update(id, { emoji: '💼', type: 'income' });
      expect(categoryRepository.getById(id)).toMatchObject({ emoji: '💼', type: 'income' });
    });

    it('does nothing when there is nothing to update', () => {
      const id = makeCategory({ emoji: '🍎', name: 'Same' });
      expect(() => categoryRepository.update(id, {})).not.toThrow();
      expect(() => categoryRepository.update(id, { emoji: undefined, name: undefined })).not.toThrow();
      expect(categoryRepository.getById(id)).toMatchObject({ emoji: '🍎', name: 'Same' });
    });

    it('leaves the emoji alone when it is undefined, and clears it when it is null', () => {
      const id = makeCategory({ emoji: '🍎', name: 'X' });
      categoryRepository.update(id, { name: 'Y', emoji: undefined });
      expect(categoryRepository.getById(id)?.emoji).toBe('🍎');
      categoryRepository.update(id, { emoji: null });
      expect(categoryRepository.getById(id)?.emoji).toBeNull();
    });

    it('trims the name, like create does', () => {
      const id = makeCategory({ name: 'Old' });
      categoryRepository.update(id, { name: '  New  ' });
      expect(categoryRepository.getById(id)?.name).toBe('New');
    });

    it.each([['empty', ''], ['blank', '   ']])('rejects a %s name and changes nothing', (_label, name) => {
      const id = makeCategory({ emoji: '🍎', name: 'Old' });
      expect(() => categoryRepository.update(id, { name, emoji: '🍇' })).toThrow('Category name is required.');
      expect(categoryRepository.getById(id)).toMatchObject({ emoji: '🍎', name: 'Old' });
    });

    it('rejects a type that is not income or expense', () => {
      const id = makeCategory({ type: 'expense' });
      expect(() => categoryRepository.update(id, { type: 'transfer' as any })).toThrow(
        "Category type must be 'income' or 'expense'."
      );
      expect(categoryRepository.getById(id)?.type).toBe('expense');
    });
  });

  describe('delete', () => {
    it('removes the category', () => {
      const id = makeCategory();
      categoryRepository.delete(id);
      expect(categoryRepository.getById(id)).toBeNull();
    });

    it('is refused by the foreign key while transactions still use it', () => {
      const id = makeCategory();
      makeTransaction({ categoryId: id });
      expect(() => categoryRepository.delete(id)).toThrow(/FOREIGN KEY/);
      expect(categoryRepository.getById(id)).not.toBeNull();
    });

    it('does nothing for an unknown id', () => {
      expect(() => categoryRepository.delete(999)).not.toThrow();
    });
  });
});
