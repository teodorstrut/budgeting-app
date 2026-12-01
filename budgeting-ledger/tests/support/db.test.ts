/**
 * Phase 0, step 0.2: proves the test database behaves like the expo-sqlite
 * wrapper for every way the app calls it, and that the production schema
 * builds on it. Behaviour references: node_modules/expo-sqlite/src/paramUtils.ts.
 */
import db from '@/database/connection';
import { createTestDb, freshDb } from '@/tests/support/db';
import { makeBudget, makeCategory, makeTransaction, setSetting } from '@/tests/support/factories';

describe('test database adapter', () => {
  beforeEach(() => {
    freshDb({ schema: false });
    db.execSync('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, n REAL, b BLOB)');
  });

  it('runSync returns plain numbers for lastInsertRowId and changes', () => {
    const first = db.runSync('INSERT INTO t (name) VALUES (?)', ['a']);
    const second = db.runSync('INSERT INTO t (name) VALUES (?)', ['b']);
    expect(first).toEqual({ lastInsertRowId: 1, changes: 1 });
    expect(typeof second.lastInsertRowId).toBe('number');
    expect(db.runSync('UPDATE t SET name = ?', ['z']).changes).toBe(2);
  });

  it('accepts parameters as an array, as one loose value, or as several loose values', () => {
    db.runSync('INSERT INTO t (name, n) VALUES (?, ?)', ['a', 1]);
    db.runSync('INSERT INTO t (name, n) VALUES (?, ?)', 'b', 2);
    db.runSync('INSERT INTO t (name) VALUES (?)', 'c');
    expect(db.getAllSync('SELECT name, n FROM t ORDER BY id')).toEqual([
      { name: 'a', n: 1 },
      { name: 'b', n: 2 },
      { name: 'c', n: null },
    ]);
  });

  it('accepts named parameters with the $, : or @ prefix', () => {
    db.runSync('INSERT INTO t (name, n) VALUES ($name, :n)', { $name: 'named', ':n': 5 });
    expect(db.getFirstSync('SELECT name, n FROM t WHERE name = @name', { '@name': 'named' })).toEqual({
      name: 'named',
      n: 5,
    });
  });

  it('binds booleans as 1 and 0, like expo-sqlite', () => {
    db.runSync('INSERT INTO t (n) VALUES (?)', [true]);
    db.runSync('INSERT INTO t (n) VALUES (?)', [false]);
    expect(db.getAllSync('SELECT n FROM t ORDER BY id').map((r: any) => r.n)).toEqual([1, 0]);
  });

  it('binds undefined and null as NULL, like expo-sqlite', () => {
    db.runSync('INSERT INTO t (name, n) VALUES (?, ?)', [undefined, null]);
    expect(db.getFirstSync('SELECT name, n FROM t')).toEqual({ name: null, n: null });
  });

  it('stores binary values', () => {
    db.runSync('INSERT INTO t (b) VALUES (?)', [new Uint8Array([1, 2, 3])]);
    db.runSync('INSERT INTO t (b) VALUES (?)', [new Uint8Array([4, 5]).buffer]);
    const rows = db.getAllSync('SELECT b FROM t ORDER BY id');
    expect(Array.from(rows[0].b)).toEqual([1, 2, 3]);
    expect(Array.from(rows[1].b)).toEqual([4, 5]);
  });

  it('getFirstSync returns null when no row matches and the first row otherwise', () => {
    expect(db.getFirstSync('SELECT * FROM t WHERE id = ?', [1])).toBeNull();
    db.runSync('INSERT INTO t (name) VALUES (?)', ['a']);
    db.runSync('INSERT INTO t (name) VALUES (?)', ['b']);
    expect(db.getFirstSync('SELECT name FROM t ORDER BY id')).toEqual({ name: 'a' });
  });

  it('getAllSync returns an empty list when nothing matches', () => {
    expect(db.getAllSync('SELECT * FROM t')).toEqual([]);
  });

  it('getAllSync and getFirstSync tolerate statements that return no columns', () => {
    expect(db.getAllSync('INSERT INTO t (name) VALUES (?)', ['x'])).toEqual([]);
    expect(db.getFirstSync('INSERT INTO t (name) VALUES (?)', ['y'])).toBeNull();
    expect(db.getAllSync('SELECT COUNT(*) AS c FROM t')).toEqual([{ c: 2 }]);
  });

  it('execSync runs several statements and supports BEGIN, COMMIT and ROLLBACK', () => {
    db.execSync('BEGIN TRANSACTION');
    db.runSync('INSERT INTO t (name) VALUES (?)', ['kept']);
    db.execSync('COMMIT');
    db.execSync('BEGIN TRANSACTION');
    db.runSync('INSERT INTO t (name) VALUES (?)', ['dropped']);
    db.execSync('ROLLBACK');
    expect(db.getAllSync('SELECT name FROM t')).toEqual([{ name: 'kept' }]);
  });

  it('reads PRAGMA table_info the way schema.ts does', () => {
    const columns = db.getAllSync('PRAGMA table_info(t)').map((c: any) => c.name);
    expect(columns).toEqual(['id', 'name', 'n', 'b']);
    expect(db.getAllSync('PRAGMA table_info(missing_table)')).toEqual([]);
  });

  it('surfaces SQL errors as exceptions', () => {
    expect(() => db.runSync('INSERT INTO nope (x) VALUES (1)')).toThrow(/no such table/);
  });

  it.each([
    ['execSync', () => db.execSync('DROP TABLE nope')],
    ['runSync', () => db.runSync('INSERT INTO nope (x) VALUES (1)')],
    ['getAllSync', () => db.getAllSync('SELECT * FROM nope')],
    ['getFirstSync', () => db.getFirstSync('SELECT * FROM nope')],
  ])('%s throws a real Error with the SQLite message, so app code can use instanceof Error', (_name, run) => {
    // better-sqlite3 is a native addon shared by every test file in a process; without the adapter's
    // re-throw its errors can come from another test file's realm and fail this check (jest -i showed it).
    let thrown: unknown;
    try {
      run();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toMatch(/no such table: nope/);
    expect((thrown as { code?: string }).code).toBe('SQLITE_ERROR');
  });

  it('enforces foreign keys like production (PRAGMA foreign_keys = ON)', () => {
    db.execSync('CREATE TABLE parent (id INTEGER PRIMARY KEY)');
    db.execSync('CREATE TABLE child (id INTEGER PRIMARY KEY, parentId INTEGER REFERENCES parent(id))');
    expect(() => db.runSync('INSERT INTO child (parentId) VALUES (?)', [99])).toThrow(/FOREIGN KEY/);
  });
});

describe('freshDb', () => {
  it('builds the production schema and seeds the five default categories', () => {
    freshDb();
    const names = db.getAllSync('SELECT name FROM categories ORDER BY id').map((c: any) => c.name);
    expect(names).toEqual(['Groceries', 'Rent', 'Utilities', 'Dining Out', 'Transport']);
    const tables = db
      .getAllSync(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .map((t: any) => t.name);
    expect(tables).toEqual(['budgets', 'categories', 'settings', 'sync_configs', 'sync_deletions', 'transactions']);
  });

  it('can skip seeding', () => {
    freshDb({ seed: false });
    expect(db.getFirstSync('SELECT COUNT(*) AS c FROM categories')).toEqual({ c: 0 });
  });

  it('gives each call a new empty database', () => {
    freshDb({ seed: false });
    makeCategory({ name: 'Left over' });
    freshDb({ seed: false });
    expect(db.getFirstSync('SELECT COUNT(*) AS c FROM categories')).toEqual({ c: 0 });
  });

  it('fails with a clear message when no database was created', () => {
    // afterEach in tests/support/setup.ts closes the database; simulate a test that forgot freshDb().
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/tests/support/db').closeDb();
    expect(() => db.getAllSync('SELECT 1')).toThrow(/Call freshDb\(\)/);
  });

  it('createTestDb makes independent databases', () => {
    const a = createTestDb();
    const b = createTestDb();
    a.execSync('CREATE TABLE only_a (id INTEGER)');
    expect(() => b.getAllSync('SELECT * FROM only_a')).toThrow(/no such table/);
    a.close();
    b.close();
  });
});

describe('factories', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  it('insert rows with sensible defaults and return their ids', () => {
    const categoryId = makeCategory({ emoji: '🍎', name: 'Fruit' });
    const transactionId = makeTransaction({ categoryId, amount: 4.5 });
    const budgetId = makeBudget(categoryId, 100);
    setSetting('monthStartDay', '15');

    expect(db.getFirstSync('SELECT * FROM categories WHERE id = ?', [categoryId])).toMatchObject({
      emoji: '🍎',
      name: 'Fruit',
      type: 'expense',
      ownerKey: null,
      isAdopted: 0,
    });
    expect(db.getFirstSync('SELECT * FROM transactions WHERE id = ?', [transactionId])).toMatchObject({
      amount: 4.5,
      type: 'expense',
      categoryId,
      date: '2026-03-15',
      isReadOnly: 0,
    });
    expect(db.getFirstSync('SELECT * FROM budgets WHERE id = ?', [budgetId])).toMatchObject({ categoryId, amount: 100 });
    expect(db.getFirstSync('SELECT value FROM settings WHERE key = ?', ['monthStartDay'])).toEqual({ value: '15' });
  });

  it('give unnamed categories distinct names', () => {
    makeCategory();
    makeCategory();
    const names = db.getAllSync('SELECT name FROM categories').map((c: any) => c.name);
    expect(new Set(names).size).toBe(2);
  });

  it('setSetting overwrites an existing key', () => {
    setSetting('k', 'a');
    setSetting('k', 'b');
    expect(db.getAllSync('SELECT value FROM settings WHERE key = ?', ['k'])).toEqual([{ value: 'b' }]);
  });
});
