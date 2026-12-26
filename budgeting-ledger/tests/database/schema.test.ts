import db from '@/database/connection';
import { householdRepository } from '@/database/repositories/householdRepository';
import { createTables, initDatabase, resetAndReseed } from '@/database/schema';
import { snapshotWholeDb } from '@/tests/support/backupAssertions';
import { freshDb, injectFault } from '@/tests/support/db';
import { makeBudget, makeCategory, makeTransaction } from '@/tests/support/factories';

const columnsOf = (table: string): string[] =>
  db.getAllSync(`PRAGMA table_info(${table})`).map((c: any) => c.name);

const tableNames = (): string[] =>
  db
    .getAllSync(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .map((t: any) => t.name);

const ALL_TABLES = [
  'budgets', 'categories', 'household', 'household_categories', 'household_members', 'household_outbox',
  'household_transactions', 'settings', 'sync_cursors', 'transactions',
];

const SEED_NAMES = ['Groceries', 'Rent', 'Utilities', 'Dining Out', 'Transport'];

/** The tables as the very first installs created them. */
const createOldSchema = (withLegacyPeriodOnBudgets: boolean) => {
  db.execSync(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, emoji TEXT, name TEXT NOT NULL, type TEXT NOT NULL);
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount REAL NOT NULL CHECK (amount >= 0),
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      categoryId INTEGER, note TEXT, date TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP, updatedAt TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (categoryId) REFERENCES categories (id)
    );
    CREATE TABLE settings (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, value TEXT);
  `);
  if (withLegacyPeriodOnBudgets) {
    db.execSync(`
      CREATE TABLE budgets (
        id INTEGER PRIMARY KEY AUTOINCREMENT, categoryId INTEGER NOT NULL,
        amount REAL NOT NULL, period TEXT NOT NULL DEFAULT 'monthly'
      );
    `);
  }
};

describe('createTables', () => {
  beforeEach(() => {
    freshDb({ schema: false });
  });

  it('creates every table and index on an empty database', () => {
    createTables();
    expect(tableNames()).toEqual(ALL_TABLES);
    const indexes = db
      .getAllSync(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name`)
      .map((i: any) => i.name);
    expect(indexes).toEqual([
      'idx_categories_remoteId', 'idx_household_transactions_category', 'idx_household_transactions_date',
      'idx_transactions_categoryId', 'idx_transactions_date', 'idx_transactions_remoteId', 'idx_transactions_type',
    ]);
  });

  it('is safe to run again and again (it runs on every app start)', () => {
    createTables();
    makeCategory({ name: 'Kept' });
    expect(() => {
      createTables();
      createTables();
    }).not.toThrow();
    expect(db.getAllSync('SELECT name FROM categories')).toEqual([{ name: 'Kept' }]);
  });

  it('enforces one setting per key and one budget per category', () => {
    createTables();
    db.runSync(`INSERT INTO settings (key, value) VALUES ('a', '1')`);
    expect(() => db.runSync(`INSERT INTO settings (key, value) VALUES ('a', '2')`)).toThrow(/UNIQUE/);
    const cat = makeCategory();
    makeBudget(cat, 10);
    expect(() => makeBudget(cat, 20)).toThrow(/UNIQUE/);
  });
});

describe('createTables on a database from an older version', () => {
  beforeEach(() => {
    freshDb({ schema: false });
  });

  it('adds the missing table and keeps every existing row', () => {
    createOldSchema(false);
    db.runSync(`INSERT INTO categories (emoji, name, type) VALUES ('🍎', 'Groceries', 'expense')`);
    db.runSync(`INSERT INTO transactions (amount, type, categoryId, note, date) VALUES (9.5, 'expense', 1, 'apples', '2026-03-15')`);
    db.runSync(`INSERT INTO settings (key, value) VALUES ('monthStartDay', '15')`);

    createTables();

    expect(db.getFirstSync('SELECT * FROM transactions')).toMatchObject({ amount: 9.5, note: 'apples' });
    expect(db.getFirstSync('SELECT * FROM categories')).toMatchObject({ name: 'Groceries' });
    expect(db.getFirstSync(`SELECT value FROM settings WHERE key = 'monthStartDay'`)).toEqual({ value: '15' });
    expect(tableNames()).toEqual(ALL_TABLES);
  });

  it('drops and recreates budgets when the legacy period column exists (data is discarded, GOTCHAS)', () => {
    createOldSchema(true);
    db.runSync(`INSERT INTO categories (name, type) VALUES ('Food', 'expense')`);
    db.runSync(`INSERT INTO budgets (categoryId, amount, period) VALUES (1, 100, 'monthly')`);

    createTables();

    expect(columnsOf('budgets')).toEqual(['id', 'categoryId', 'amount']);
    expect(db.getFirstSync('SELECT COUNT(*) AS c FROM budgets')).toEqual({ c: 0 });
    expect(db.getFirstSync('SELECT COUNT(*) AS c FROM categories')).toEqual({ c: 1 }); // nothing else is touched
  });

  it('keeps budgets when there is no legacy period column', () => {
    createTables();
    const cat = makeCategory();
    makeBudget(cat, 50);
    createTables();
    expect(db.getFirstSync('SELECT amount FROM budgets')).toEqual({ amount: 50 });
  });
});

describe('initDatabase and seeding', () => {
  beforeEach(() => {
    freshDb({ schema: false });
  });

  it('seeds the five default expense categories on an empty database', () => {
    initDatabase();
    const rows = db.getAllSync('SELECT emoji, name, type FROM categories ORDER BY id');
    expect(rows.map((r: any) => r.name)).toEqual(SEED_NAMES);
    expect(rows.every((r: any) => r.type === 'expense' && r.emoji)).toBe(true);
  });

  it('does not seed again, and does not seed over existing categories', () => {
    initDatabase();
    initDatabase();
    expect(db.getFirstSync('SELECT COUNT(*) AS c FROM categories')).toEqual({ c: 5 });

    freshDb({ schema: false });
    createTables();
    makeCategory({ name: 'Mine' });
    initDatabase();
    expect(db.getAllSync('SELECT name FROM categories')).toEqual([{ name: 'Mine' }]);
  });
});

describe('resetAndReseed', () => {
  beforeEach(() => {
    freshDb();
  });

  it('erases all financial data and restores the default categories', () => {
    const cat = makeCategory({ name: 'Extra' });
    makeTransaction({ categoryId: cat });
    makeBudget(cat, 10);

    resetAndReseed();

    expect(db.getAllSync('SELECT name FROM categories ORDER BY id').map((c: any) => c.name)).toEqual(SEED_NAMES);
    for (const table of ['transactions', 'budgets']) {
      expect(db.getFirstSync(`SELECT COUNT(*) AS c FROM ${table}`)).toEqual({ c: 0 });
    }
  });

  it('forgets the household, and changes nothing if it fails half-way', () => {
    householdRepository.save({ projectId: 'p', apiKey: 'k', appId: 'a', status: 'connected' });
    const before = snapshotWholeDb();
    const fault = injectFault((_, sql) => sql.startsWith('INSERT INTO categories'));
    expect(() => resetAndReseed()).toThrow('injected fault');
    fault.restore();
    expect(snapshotWholeDb()).toEqual(before);
    resetAndReseed();
    expect(householdRepository.get()).toBeNull();
  });

  it('restarts the ids at 1', () => {
    makeCategory();
    resetAndReseed();
    expect(db.getFirstSync('SELECT MIN(id) AS firstId FROM categories')).toEqual({ firstId: 1 });
    expect(makeTransaction()).toBe(1);
  });

  it('keeps the settings (the month start day survives a reset)', () => {
    db.runSync(`INSERT INTO settings (key, value) VALUES ('monthStartDay', '15')`);
    resetAndReseed();
    expect(db.getFirstSync(`SELECT value FROM settings WHERE key = 'monthStartDay'`)).toEqual({ value: '15' });
  });
});
