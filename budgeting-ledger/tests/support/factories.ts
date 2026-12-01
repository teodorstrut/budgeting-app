/**
 * Builders for test data. They insert straight into the test database with
 * plain SQL (not through the repositories), so a bug in a repository cannot
 * hide in the arrange step of its own test. Every builder returns the new id.
 * Call freshDb() first (see tests/support/db.ts).
 */
import db from '@/database/connection';

export interface CategoryInput {
  emoji?: string | null;
  name?: string;
  type?: 'income' | 'expense';
  ownerKey?: string | null;
  isAdopted?: number;
}

export interface TransactionInput {
  amount?: number;
  type?: 'income' | 'expense';
  categoryId?: number | null;
  note?: string | null;
  /** ISO date or date-time string. Default is a fixed date so tests do not depend on today. */
  date?: string;
  /** Pass null to store NULL (the column default only applies when the column is left out). */
  createdAt?: string | null;
  updatedAt?: string | null;
  ownerKey?: string | null;
  isReadOnly?: number;
}

let counter = 0;

export const makeCategory = (input: CategoryInput = {}): number => {
  counter += 1;
  const row = {
    emoji: null,
    name: `Category ${counter}`,
    type: 'expense',
    ownerKey: null,
    isAdopted: 0,
    ...input,
  };
  return db.runSync(
    `INSERT INTO categories (emoji, name, type, ownerKey, isAdopted) VALUES (?, ?, ?, ?, ?)`,
    [row.emoji, row.name, row.type, row.ownerKey, row.isAdopted]
  ).lastInsertRowId;
};

export const makeTransaction = (input: TransactionInput = {}): number => {
  const row = {
    amount: 10,
    type: 'expense',
    categoryId: null,
    note: null,
    date: '2026-03-15',
    createdAt: '2026-03-15T12:00:00.000Z',
    updatedAt: '2026-03-15T12:00:00.000Z',
    ownerKey: null,
    isReadOnly: 0,
    ...input,
  };
  return db.runSync(
    `INSERT INTO transactions (amount, type, categoryId, note, date, createdAt, updatedAt, ownerKey, isReadOnly)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.amount, row.type, row.categoryId, row.note, row.date, row.createdAt, row.updatedAt, row.ownerKey, row.isReadOnly]
  ).lastInsertRowId;
};

export const makeBudget = (categoryId: number, amount: number): number =>
  db.runSync(`INSERT INTO budgets (categoryId, amount) VALUES (?, ?)`, [categoryId, amount]).lastInsertRowId;

export const setSetting = (key: string, value: string): void => {
  db.runSync(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [key, value]);
};
