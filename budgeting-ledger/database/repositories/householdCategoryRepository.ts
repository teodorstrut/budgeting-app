import db from '../connection';

export interface HouseholdCategory {
  remoteId: string;
  emoji: string | null;
  name: string;
  type: 'income' | 'expense';
  /** Null = no budget. */
  budget: number | null;
  updatedAt: string | null;
}

export const householdCategoryRepository = {
  getAll: (): HouseholdCategory[] =>
    db.getAllSync('SELECT remoteId, emoji, name, type, budget, updatedAt FROM household_categories ORDER BY name, remoteId') as HouseholdCategory[],

  /** The cloud list is read in full every time, so it replaces the copy. Call it inside inTransaction. */
  replaceAll: (categories: HouseholdCategory[]): void => {
    db.runSync('DELETE FROM household_categories');
    for (const c of categories) {
      db.runSync(
        'INSERT INTO household_categories (remoteId, emoji, name, type, budget, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
        [c.remoteId, c.emoji, c.name, c.type, c.budget, c.updatedAt]
      );
    }
  },
};
