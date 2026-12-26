import db from '../connection';
import { isValidTransactionType } from '../../utils/validators';
import { buildSetClause } from './queryHelpers';

export interface Category {
  id?: number;
  emoji?: string;
  name: string;
  type: 'income' | 'expense';
  /** Which shared category this is. Null = private. */
  remoteId?: string | null;
}

export const categoryRepository = {
  create: (category: Omit<Category, 'id'>) => {
    const name = category.name?.trim();
    if (!name) {
      throw new Error('Category name is required.');
    }
    if (!isValidTransactionType(category.type)) {
      throw new Error("Category type must be 'income' or 'expense'.");
    }
    const result = db.runSync(
      `INSERT INTO categories (emoji, name, type) VALUES (?, ?, ?)`,
      [category.emoji, name, category.type]
    );
    return result.lastInsertRowId;
  },

  getAll: (): Category[] => {
    const result = db.getAllSync('SELECT * FROM categories');
    return result as Category[];
  },

  getAllSortedByUsage: (): Category[] => {
    const result = db.getAllSync(
      `SELECT c.* FROM categories c
       LEFT JOIN transactions t ON t.categoryId = c.id
       GROUP BY c.id
       ORDER BY COUNT(t.id) DESC, c.name ASC`
    );
    return result as Category[];
  },

  getById: (id: number): Category | null => {
    const result = db.getFirstSync('SELECT * FROM categories WHERE id = ?', [id]);
    return result as Category | null;
  },

  /**
   * Changes the given fields only. A field that is undefined is left alone; the emoji is
   * cleared by passing null. The name is trimmed and, as in create, must not be blank.
   */
  update: (id: number, category: Partial<Omit<Category, 'id' | 'emoji'>> & { emoji?: string | null }) => {
    let name = category.name;
    if (name !== undefined) {
      name = name?.trim();
      if (!name) {
        throw new Error('Category name is required.');
      }
    }
    if (category.type !== undefined && !isValidTransactionType(category.type)) {
      throw new Error("Category type must be 'income' or 'expense'.");
    }
    const { clause, values } = buildSetClause({
      emoji: category.emoji,
      name,
      type: category.type,
    });
    if (!clause) return; // nothing to change
    db.runSync(`UPDATE categories SET ${clause} WHERE id = ?`, [...values, id]);
  },

  delete: (id: number) => {
    db.runSync('DELETE FROM categories WHERE id = ?', [id]);
  },
};
