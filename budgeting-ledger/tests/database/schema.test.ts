import db from '@/database/connection';
import { createTables, initDatabase, resetAndReseed } from '@/database/schema';
import { freshDb } from '@/tests/support/db';
import { makeBudget, makeCategory, makeTransaction } from '@/tests/support/factories';

const columnsOf = (table: string): string[] =>
  db.getAllSync(`PRAGMA table_info(${table})`).map((c: any) => c.name);

const tableNames = (): string[] =>
  db
    .getAllSync(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .map((t: any) => t.name);

const SEED_NAMES = ['Groceries', 'Rent', 'Utilities', 'Dining Out', 'Transport'];

/** The tables as the very first installs created them: no foreign-user columns. */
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
    expect(tableNames()).toEqual(['budgets', 'categories', 'settings', 'sync_configs', 'sync_deletions', 'transactions']);
    const indexes = db
      .getAllSync(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name`)
      .map((i: any) => i.name);
    expect(indexes).toEqual(['idx_transactions_categoryId', 'idx_transactions_date', 'idx_transactions_type']);
  });

  it('includes the foreign-user columns', () => {
    createTables();
    expect(columnsOf('transactions')).toEqual(expect.arrayContaining(['ownerKey', 'isReadOnly']));
    expect(columnsOf('categories')).toEqual(expect.arrayContaining(['ownerKey', 'isAdopted']));
  });

  it('is safe to run again and again (it runs on every app start)', () => {
    createTables();
    makeCategory({ name: 'Kept' });
    expect(() => {
      createTables();
      createTables();
    }).not.toThrow();
    expect(db.getAllSync('SELECT name FROM categories')).toEqual([{ name: 'Kept' }]);
    expect(columnsOf('transactions').filter((c) => c === 'ownerKey')).toHaveLength(1);
  });

  it('applies the column defaults: isReadOnly 0, isAdopted 0', () => {
    createTables();
    db.runSync(`INSERT INTO categories (name, type) VALUES ('X', 'expense')`);
    db.runSync(`INSERT INTO transactions (amount, type, date) VALUES (1, 'expense', '2026-03-15')`);
    expect(db.getFirstSync('SELECT isAdopted FROM categories')).toEqual({ isAdopted: 0 });
    expect(db.getFirstSync('SELECT isReadOnly FROM transactions')).toEqual({ isReadOnly: 0 });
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

  it('adds the missing columns and keeps every existing row', () => {
    createOldSchema(false);
    db.runSync(`INSERT INTO categories (emoji, name, type) VALUES ('🍎', 'Groceries', 'expense')`);
    db.runSync(`INSERT INTO transactions (amount, type, categoryId, note, date) VALUES (9.5, 'expense', 1, 'apples', '2026-03-15')`);
    db.runSync(`INSERT INTO settings (key, value) VALUES ('monthStartDay', '15')`);

    createTables();

    expect(columnsOf('transactions')).toEqual(expect.arrayContaining(['ownerKey', 'isReadOnly']));
    expect(columnsOf('categories')).toEqual(expect.arrayContaining(['ownerKey', 'isAdopted']));
    expect(db.getFirstSync('SELECT * FROM transactions')).toMatchObject({ amount: 9.5, note: 'apples', ownerKey: null, isReadOnly: 0 });
    expect(db.getFirstSync('SELECT * FROM categories')).toMatchObject({ name: 'Groceries', ownerKey: null, isAdopted: 0 });
    expect(db.getFirstSync(`SELECT value FROM settings WHERE key = 'monthStartDay'`)).toEqual({ value: '15' });
    expect(tableNames()).toEqual(['budgets', 'categories', 'settings', 'sync_configs', 'sync_deletions', 'transactions']);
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
    db.runSync(`INSERT INTO sync_deletions (transactionId, deletedAt) VALUES (1, '2026-03-01T00:00:00.000Z')`);

    resetAndReseed();

    expect(db.getAllSync('SELECT name FROM categories ORDER BY id').map((c: any) => c.name)).toEqual(SEED_NAMES);
    for (const table of ['transactions', 'budgets', 'sync_deletions']) {
      expect(db.getFirstSync(`SELECT COUNT(*) AS c FROM ${table}`)).toEqual({ c: 0 });
    }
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
