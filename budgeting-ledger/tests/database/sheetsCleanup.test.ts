/**
 * Updating a phone that had Google Sheets sync (database/sheetsCleanup.ts): every transaction, category
 * and budget stays, and everything that belonged to the sync goes.
 */
import * as SecureStore from 'expo-secure-store';
import db from '@/database/connection';
import { categoryRepository } from '@/database/repositories/categoryRepository';
import { transactionRepository } from '@/database/repositories/transactionRepository';
import { initDatabase, resetAndReseed } from '@/database/schema';
import { removeSheetsLeftovers } from '@/database/sheetsCleanup';
import { backupService } from '@/services/backupService';
import { transactionService } from '@/services/transactionService';
import { freshDb, injectFault } from '../support/db';
import { snapshotWholeDb } from '../support/backupAssertions';
import { createSheetsEraDb, fillSheetsEraDb } from '../support/sheetsEraDb';

jest.mock('expo-secure-store', () => ({ deleteItemAsync: jest.fn() }));
const forget = jest.mocked(SecureStore.deleteItemAsync);

/** Every value a person entered or the app wrote about it: the sync's own columns are not among them. */
const userData = () => ({
  categories: db.getAllSync('SELECT id, emoji, name, type FROM categories ORDER BY id'),
  transactions: db.getAllSync('SELECT id, amount, type, categoryId, note, date, createdAt, updatedAt FROM transactions ORDER BY id'),
  budgets: db.getAllSync('SELECT id, categoryId, amount FROM budgets ORDER BY id'),
});

const names = (type: 'table' | 'index') =>
  db.getAllSync(`SELECT name FROM sqlite_master WHERE type = '${type}' AND name NOT LIKE 'sqlite_%' ORDER BY name`).map((r: any) => r.name);

/** Every table with its columns, in order. */
const columns = () => Object.fromEntries(names('table').map((table: string) => [table, db.getAllSync(`PRAGMA table_info(${table})`)]));

/** What happens when the updated app starts for the first time. */
const start = async () => {
  initDatabase();
  await removeSheetsLeftovers();
};

beforeEach(() => {
  forget.mockReset().mockResolvedValue(undefined);
  freshDb({ schema: false });
  createSheetsEraDb();
});

describe('the first start after the update', () => {
  it('keeps every transaction, category and budget exactly as it was', async () => {
    fillSheetsEraDb();
    const before = userData();
    expect([before.categories.length, before.transactions.length, before.budgets.length]).toEqual([4, 4, 2]);
    await start();
    expect(userData()).toEqual(before);
  });

  it('turns rows from the Sheet into ordinary rows', async () => {
    fillSheetsEraDb();
    await start();
    transactionService.updateTransaction(11, { note: 'edited' });
    expect(transactionRepository.getById(11)).toMatchObject({ amount: 4.5, categoryId: 9, note: 'edited' });
  });

  it('leaves the same tables and columns as a new install, and a sound database', async () => {
    fillSheetsEraDb();
    await start();
    const updated = columns();
    expect(db.getAllSync('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(db.getAllSync('PRAGMA foreign_key_check')).toEqual([]);
    freshDb();
    expect(updated).toEqual(columns());
  });

  it('removes the sync tables, its index and its settings, and keeps the person’s preferences', async () => {
    fillSheetsEraDb();
    await start();
    expect(names('table')).not.toEqual(expect.arrayContaining([expect.stringMatching(/^sync_(configs|deletions)$/)]));
    expect(names('index')).not.toContain('idx_transactions_foreign_key');
    expect(db.getAllSync('SELECT key, value FROM settings ORDER BY key')).toEqual([
      { key: 'monthStartDay', value: '15' }, { key: 'theme', value: 'light' },
    ]);
  });

  it('forgets the Google sign-in, and touches no other secret (the database key is one)', async () => {
    await start();
    expect(forget.mock.calls.map(([key]) => key)).toEqual([
      'googleAccessToken', 'googleAccessTokenExpiry', 'googleRefreshToken', 'googleAccountEmail', 'googleAccountName',
    ]);
  });

  it('leaves an app that works: add, edit, delete, back up, restore, reset', async () => {
    fillSheetsEraDb();
    await start();
    const id = transactionService.addTransaction({ amount: 5, type: 'expense', categoryId: 9, date: '2026-12-26' });
    expect(id).toBe(12); // ids go on where they were
    transactionService.updateTransaction(11, { note: 'edited' });
    transactionService.deleteTransaction(2);
    categoryRepository.create({ name: 'New', type: 'expense' });

    const before = userData();
    const { text } = backupService.createBackup();
    const preview = backupService.previewImport(text);
    if (!preview.ok) throw new Error(preview.reason);
    expect(preview.summary).toMatchObject({ categories: 5, transactions: 4, budgets: 2 });
    resetAndReseed();
    expect(userData()).not.toEqual(before);
    expect(backupService.applyImport(preview.file)).toEqual({ ok: true });
    expect({ ...userData(), budgets: null }).toEqual({ ...before, budgets: null });
    expect(db.getAllSync('SELECT categoryId, amount FROM budgets ORDER BY categoryId')).toEqual([{ categoryId: 1, amount: 300 }, { categoryId: 7, amount: 40.5 }]);
  });
});

describe('running it again', () => {
  it('does nothing on the next start', async () => {
    fillSheetsEraDb();
    await start();
    const after = snapshotWholeDb();
    forget.mockClear();
    await start();
    expect(snapshotWholeDb()).toEqual(after);
    expect(forget).not.toHaveBeenCalled();
  });

  it('does nothing on a new install', async () => {
    freshDb();
    const before = snapshotWholeDb();
    await removeSheetsLeftovers();
    expect(snapshotWholeDb()).toEqual(before);
    expect(forget).not.toHaveBeenCalled();
  });

  it('tries the sign-in again on the next start when it could not be removed', async () => {
    fillSheetsEraDb();
    const before = userData();
    forget.mockRejectedValueOnce(new Error('keystore busy'));
    await start();
    expect(userData()).toEqual(before);
    expect(names('table')).toContain('sync_configs');
    forget.mockClear();
    await start();
    expect(forget).toHaveBeenCalledTimes(5);
    expect(names('table')).not.toContain('sync_configs');
    expect(userData()).toEqual(before);
  });

  it('changes nothing in the database when any step fails, and finishes on the next start', async () => {
    fillSheetsEraDb();
    initDatabase();
    const before = snapshotWholeDb();
    const probe = injectFault(() => false);
    await removeSheetsLeftovers();
    const commit = probe.statements.indexOf('COMMIT') + 1;
    probe.restore();

    for (let failing = 1; failing <= commit; failing += 1) {
      freshDb({ schema: false });
      createSheetsEraDb();
      fillSheetsEraDb();
      initDatabase();
      const fault = injectFault((n) => n === failing);
      await expect(removeSheetsLeftovers()).rejects.toThrow('injected fault');
      fault.restore();
      expect(snapshotWholeDb()).toEqual(before);
      await start();
      expect(names('table')).not.toContain('sync_configs');
      expect(names('table')).not.toContain('sync_deletions');
    }
  });
});

it('copes with a database from before the Sheets columns existed', async () => {
  db.execSync(`
    DROP INDEX idx_transactions_foreign_key;
    ALTER TABLE transactions DROP COLUMN ownerKey; ALTER TABLE transactions DROP COLUMN isReadOnly;
    ALTER TABLE categories DROP COLUMN ownerKey; ALTER TABLE categories DROP COLUMN isAdopted;
    DROP TABLE sync_deletions;
    INSERT INTO transactions (amount, type, note, date) VALUES (1, 'expense', 'very old', '2025-01-01');
  `);
  const before = userData().transactions;
  await start();
  expect(userData().transactions).toEqual(before);
  expect(names('table')).not.toContain('sync_configs');
});
