/**
 * Phase 3, step 3.2: the tables for a household, and updating to them from every earlier version.
 */
import db from '@/database/connection';
import { initDatabase } from '@/database/schema';
import { removeSheetsLeftovers } from '@/database/sheetsCleanup';
import { snapshotWholeDb } from '../support/backupAssertions';
import { freshDb, injectFault } from '../support/db';
import { makeCategory, makeTransaction } from '../support/factories';
import { fillOldDatabase, OLD_DATABASES } from '../support/oldDatabases';

jest.mock('expo-secure-store', () => ({ deleteItemAsync: jest.fn().mockResolvedValue(undefined) }));

const NEW_TABLES = ['household', 'household_categories', 'household_members', 'household_outbox', 'household_transactions', 'sync_cursors'];

const tables = (): string[] =>
  db.getAllSync(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).map((t: { name: string }) => t.name);

/** Tables, columns with type, default and NOT NULL, foreign keys, and indexes. */
const layout = () => ({
  tables: Object.fromEntries(
    tables().map((t) => [t, [db.getAllSync(`PRAGMA table_info(${t})`), db.getAllSync(`PRAGMA foreign_key_list(${t})`)]])
  ),
  indexes: db.getAllSync(`SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name`),
});

const userData = () => ({
  categories: db.getAllSync('SELECT id, emoji, name, type FROM categories ORDER BY id'),
  transactions: db.getAllSync('SELECT id, amount, type, categoryId, note, date, createdAt, updatedAt FROM transactions ORDER BY id'),
  settings: db.getAllSync('SELECT key, value FROM settings ORDER BY key'),
});
const budgets = () => db.getAllSync('SELECT categoryId, amount FROM budgets ORDER BY categoryId');

/** What the app does at every start. */
const start = async () => {
  initDatabase();
  await removeSheetsLeftovers();
};

describe.each(OLD_DATABASES)('updating from $version', (old) => {
  beforeEach(() => {
    freshDb({ schema: false });
    old.create();
    fillOldDatabase(old);
  });

  it('keeps every row, shares nothing, and adds the household tables empty', async () => {
    const before = userData();
    expect([before.categories.length, before.transactions.length]).toEqual([3, 4]);
    await start();
    expect(userData()).toEqual(before);
    expect(budgets()).toEqual(old.keepsBudgets ? [{ categoryId: 1, amount: 300 }, { categoryId: 9, amount: 40.5 }] : []);
    for (const table of ['categories', 'transactions']) {
      expect(db.getFirstSync(`SELECT COUNT(remoteId) AS shared FROM ${table}`)).toEqual({ shared: 0 });
    }
    expect(tables()).toEqual(expect.arrayContaining(NEW_TABLES));
    NEW_TABLES.forEach((table) => expect(db.getAllSync(`SELECT * FROM ${table}`)).toEqual([]));
    expect(db.getAllSync('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(db.getAllSync('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('changes nothing at all on the next start', async () => {
    await start();
    const data = snapshotWholeDb();
    const version = db.getFirstSync('PRAGMA schema_version'); // SQLite counts every change of a table or index
    await start();
    expect(snapshotWholeDb()).toEqual(data);
    expect(db.getFirstSync('PRAGMA schema_version')).toEqual(version);
  });

  it('finishes on the next start when it was interrupted, wherever that was', async () => {
    const before = userData();
    const probe = injectFault(() => false);
    initDatabase();
    const steps = probe.statements.length;
    probe.restore();
    await removeSheetsLeftovers();
    const complete = layout();

    for (let failing = 1; failing <= steps; failing += 1) {
      freshDb({ schema: false });
      old.create();
      fillOldDatabase(old);
      const fault = injectFault((n) => n >= failing); // the app was closed here: nothing after it runs
      expect(() => initDatabase()).toThrow('injected fault');
      fault.restore();
      expect(userData()).toEqual(before);
      await start();
      expect(layout()).toEqual(complete);
      expect(userData()).toEqual(before);
    }
  });

  if (old.endsLikeNewInstall) {
    it('ends with the same tables as a new install', async () => {
      await start();
      const updated = layout();
      freshDb();
      expect(updated).toEqual(layout());
    });
  }
});

describe('the rules the database itself enforces', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  type Case = [table: string, change: Record<string, unknown>];

  const insert = (table: string, row: Record<string, unknown>) =>
    db.runSync(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row));

  const valid: Record<string, Record<string, unknown>> = {
    household: { id: 1, projectId: 'p', apiKey: 'k', appId: 'a', myRole: 'member', status: 'connected' },
    household_members: { uid: 'u1', email: 'a@example.com', displayName: 'Ana', role: 'owner', status: 'active' },
    household_categories: { remoteId: 'c1', emoji: '🍎', name: 'Food', type: 'expense', budget: 100 },
    household_transactions: { memberUid: 'u1', remoteId: 't1', remoteCategoryId: 'c1', amount: 5, type: 'expense', note: 'x', date: '2026-12-26' },
    household_outbox: { remoteId: 't1', action: 'save', queuedAt: '2026-12-26T00:00:00.000Z' },
    sync_cursors: { memberUid: 'u1', serverTime: '2026-12-26T00:00:00.123456Z', lastRemoteId: 't1' },
  };

  it.each<Case>([
    ...['connected', 'restored', 'removed', 'disconnected', 'ended'].map((status): Case => ['household', { status }]),
    ['household', { myRole: null }], // known only after signing in
    ...['owner', 'manager', 'member'].map((role): Case => ['household_members', { role }]),
    ...['active', 'left', 'removed'].map((status): Case => ['household_members', { status }]),
    ['household_members', { status: 'deleted', email: null, displayName: null }],
    ['household_categories', { type: 'income', budget: null, emoji: null }],
    ['household_transactions', { note: null, amount: 0, remoteCategoryId: 'not here yet' }], // arrives before its category
    ['household_transactions', { memberUid: 'nobody we know' }],
    ['household_outbox', { action: 'withdraw' }],
    ['sync_cursors', {}],
  ])('%s accepts %j', (table, change) => {
    expect(insert(table, { ...valid[table], ...change }).changes).toBe(1);
  });

  it.each<Case>([
    ['household', { id: 2 }],
    ['household', { status: 'other' }],
    ['household', { status: null }],
    ['household', { myRole: 'boss' }],
    ['household', { projectId: null }],
    ['household_members', { uid: null }],
    ['household_members', { role: 'boss' }],
    ['household_members', { status: 'asleep' }],
    ['household_categories', { remoteId: null }],
    ['household_categories', { name: null }],
    ['household_categories', { type: 'other' }],
    ['household_categories', { budget: -1 }],
    ['household_transactions', { memberUid: null }],
    ['household_transactions', { remoteId: null }],
    ['household_transactions', { remoteCategoryId: null }],
    ['household_transactions', { amount: -0.01 }],
    ['household_transactions', { type: 'other' }],
    ['household_transactions', { date: null }],
    ['household_outbox', { remoteId: null }],
    ['household_outbox', { action: 'delete' }],
    ['household_outbox', { queuedAt: null }],
    ['sync_cursors', { memberUid: null }],
    ['sync_cursors', { serverTime: null }],
    ['sync_cursors', { lastRemoteId: null }],
  ])('%s refuses %j', (table, change) => {
    expect(() => insert(table, { ...valid[table], ...change })).toThrow(/constraint failed/);
  });

  it.each(Object.keys(valid))('%s holds one row per key', (table) => {
    insert(table, valid[table]);
    expect(() => insert(table, valid[table])).toThrow(/UNIQUE/);
  });

  it('two members can have a transaction with the same cloud id', () => {
    insert('household_transactions', valid.household_transactions);
    expect(insert('household_transactions', { ...valid.household_transactions, memberUid: 'u2' }).changes).toBe(1);
  });

  it.each(['categories', 'transactions'])('%s: any number of private rows, but a cloud id only once', (table) => {
    const category = makeCategory({ name: 'A' });
    makeCategory({ name: 'B' });
    makeTransaction({ categoryId: category });
    makeTransaction({ categoryId: category });
    expect(db.getFirstSync(`SELECT COUNT(*) AS n FROM ${table} WHERE remoteId IS NULL`)).toEqual({ n: 2 });
    db.runSync(`UPDATE ${table} SET remoteId = 'x' WHERE id = 1`);
    expect(() => db.runSync(`UPDATE ${table} SET remoteId = 'x' WHERE id = 2`)).toThrow(/UNIQUE/);
  });
});
