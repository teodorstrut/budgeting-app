/**
 * The SQL of backup and restore (database/repositories/backupRepository.ts): which rows are read, and
 * that a restore replaces everything or changes nothing.
 * Specification: docs/v2/tech/phase-1-backup.md, D2 to D4, 5.2, 5.3 and 8.2.
 */
import db from '@/database/connection';
import { backupRepository, DatabaseBusyError } from '@/database/repositories/backupRepository';
import { syncDeletionRepository } from '@/database/repositories/syncDeletionRepository';
import { budgetService } from '@/services/budgetService';
import { transactionService } from '@/services/transactionService';
import { categoryRepository } from '@/database/repositories/categoryRepository';
import type { BackupFile } from '@/utils/backupFormat';
import { freshDb, injectFault } from '../../support/db';
import { snapshotDb, snapshotWholeDb } from '../../support/backupAssertions';
import { makeBudget, makeCategory, makeTransaction, setSetting } from '../../support/factories';
import { baselineBudgets, baselineCategories, baselineTransactions, loadBaseline } from '../../support/fixtures/baseline';

const makeFile = (overrides: Partial<BackupFile> = {}): BackupFile => {
  const file: BackupFile = {
    app: 'budgeting-ledger',
    formatVersion: 1,
    exportedAt: '2026-12-26T09:30:00.000Z',
    appVersion: '1.0.0',
    counts: { categories: 0, budgets: 0, transactions: 0 },
    settings: { monthStartDay: 15, theme: 'light' },
    categories: [
      { id: 3, emoji: '🍎', name: 'Food', type: 'expense' },
      { id: 20, emoji: null, name: 'Pay', type: 'income' },
    ],
    budgets: [{ categoryId: 3, amount: 250.5 }],
    transactions: [
      { id: 7, amount: 0.1, type: 'expense', categoryId: 3, note: 'a\n"b"', date: '2026-12-20T18:04:00.000Z', createdAt: '2026-12-20 18:04:10', updatedAt: null },
      { id: 90, amount: 1500, type: 'income', categoryId: 20, note: null, date: '2026-12-01', createdAt: null, updatedAt: '2026-12-01T00:00:00.000Z' },
      { id: 91, amount: 0, type: 'expense', categoryId: null, note: '', date: '2026-12-02', createdAt: null, updatedAt: null },
    ],
    ...overrides,
  };
  file.counts = { categories: file.categories.length, budgets: file.budgets.length, transactions: file.transactions.length };
  return file;
};

/** A phone in use: own data, someone else's Sheets rows, tombstones, Sheets settings. */
const populate = () => {
  freshDb({ seed: false });
  loadBaseline();
  const foreign = makeCategory({ name: 'Theirs', ownerKey: 'other' });
  makeTransaction({ categoryId: foreign, ownerKey: 'other', isReadOnly: 1 });
  syncDeletionRepository.recordTransactionDeletion(7, '2026-12-01T00:00:00.000Z');
  db.runSync(`INSERT INTO sync_configs (provider, spreadsheetId, sheetName, lastSync, status) VALUES ('google', 'sheet-1', 'Tab', '2026-12-01T00:00:00.000Z', 'active')`);
  setSetting('googleSyncOwnerKey', 'owner-key');
  setSetting('googleSyncEnabled', '1');
};

beforeEach(() => {
  freshDb({ seed: false });
});

describe('readSnapshot', () => {
  it('returns the baseline exactly, ordered by id', () => {
    loadBaseline({ monthStartDay: 15, theme: 'light' });
    expect(backupRepository.readSnapshot()).toEqual({
      categories: baselineCategories,
      budgets: baselineBudgets,
      transactions: baselineTransactions,
      monthStartDay: '15',
      theme: 'light',
      excludedTransactions: 0,
    });
  });

  it('returns nothing for an empty database, and null for preferences never set', () => {
    expect(backupRepository.readSnapshot()).toEqual({
      categories: [], budgets: [], transactions: [], monthStartDay: null, theme: null, excludedTransactions: 0,
    });
  });

  it('leaves out other people’s transactions and counts them', () => {
    const mine = makeTransaction({ note: 'mine' });
    makeTransaction({ note: 'theirs', ownerKey: 'other', isReadOnly: 1 });
    makeTransaction({ note: 'theirs too', ownerKey: 'other', isReadOnly: 1 });
    const snapshot = backupRepository.readSnapshot();
    expect(snapshot.transactions.map((t) => t.id)).toEqual([mine]);
    expect(snapshot.excludedTransactions).toBe(2);
  });

  it('takes own, adopted and referenced categories, and leaves out the rest', () => {
    const own = makeCategory({ name: 'Own' });
    const adopted = makeCategory({ name: 'Adopted', ownerKey: 'other', isAdopted: 1 });
    const usedByMe = makeCategory({ name: 'Theirs, used by my transaction', ownerKey: 'other' });
    const budgeted = makeCategory({ name: 'Theirs, with my budget', ownerKey: 'other' });
    const unused = makeCategory({ name: 'Theirs, unused', ownerKey: 'other' });
    const usedByThem = makeCategory({ name: 'Theirs, used by them', ownerKey: 'other' });
    makeTransaction({ categoryId: usedByMe });
    makeTransaction({ categoryId: usedByThem, ownerKey: 'other', isReadOnly: 1 });
    makeBudget(budgeted, 10);
    const { categories, budgets } = backupRepository.readSnapshot();
    expect(categories.map((c) => c.id)).toEqual([own, adopted, usedByMe, budgeted]);
    expect(categories.map((c) => c.id)).not.toContain(unused);
    categories.forEach((c) => expect(Object.keys(c)).toEqual(['id', 'emoji', 'name', 'type']));
    expect(budgets).toEqual([{ categoryId: budgeted, amount: 10 }]);
  });

  it('reads all tables in one transaction and changes nothing', () => {
    populate();
    const before = snapshotWholeDb();
    const fault = injectFault(() => false);
    backupRepository.readSnapshot();
    expect(fault.statements[0]).toBe('BEGIN');
    expect(fault.statements[fault.statements.length - 1]).toBe('COMMIT');
    fault.restore();
    expect(snapshotWholeDb()).toEqual(before);
  });

  it('ends its transaction when a query fails', () => {
    const fault = injectFault((n) => n === 3);
    expect(() => backupRepository.readSnapshot()).toThrow('injected fault');
    fault.restore();
    expect(() => db.execSync('BEGIN; COMMIT;')).not.toThrow(); // would fail inside an open transaction
  });
});

describe('getCurrent', () => {
  it('counts everything a restore would remove, other people’s rows included', () => {
    populate();
    expect(backupRepository.getCurrent()).toEqual({
      categories: baselineCategories.length + 1, budgets: 3, transactions: 41, monthStartDay: '1', theme: 'dark',
    });
  });
});

describe('replaceAll', () => {
  it('leaves exactly the file in the database, with its ids', () => {
    populate();
    backupRepository.replaceAll(makeFile());
    expect(snapshotDb()).toEqual({
      categories: [
        { id: 3, emoji: '🍎', name: 'Food', type: 'expense', ownerKey: null, isAdopted: 0 },
        { id: 20, emoji: null, name: 'Pay', type: 'income', ownerKey: null, isAdopted: 0 },
      ],
      budgets: [{ categoryId: 3, amount: 250.5 }],
      transactions: makeFile().transactions.map((t) => ({ ...t, ownerKey: null, isReadOnly: 0 })),
      settings: [{ key: 'monthStartDay', value: '15' }, { key: 'theme', value: 'light' }],
    });
  });

  it('clears the tombstones and the last sync time, and nothing else of the Sheets set-up', () => {
    populate();
    const configBefore = db.getFirstSync('SELECT * FROM sync_configs');
    const googleBefore = db.getAllSync(`SELECT * FROM settings WHERE key LIKE 'google%'`);
    backupRepository.replaceAll(makeFile());
    expect(db.getAllSync('SELECT * FROM sync_deletions')).toEqual([]);
    expect(db.getFirstSync('SELECT * FROM sync_configs')).toEqual({ ...configBefore, lastSync: null });
    expect(db.getAllSync(`SELECT * FROM settings WHERE key LIKE 'google%'`)).toEqual(googleBefore);
    expect(googleBefore).toHaveLength(2);
  });

  it('removes the theme when the file has none, so the app follows the system', () => {
    populate();
    backupRepository.replaceAll(makeFile({ settings: { monthStartDay: 28, theme: null } }));
    expect(snapshotDb().settings).toEqual([{ key: 'monthStartDay', value: '28' }]);
  });

  it('can restore an empty backup', () => {
    populate();
    backupRepository.replaceAll(makeFile({ categories: [], budgets: [], transactions: [] }));
    expect(snapshotDb()).toMatchObject({ categories: [], budgets: [], transactions: [] });
  });

  it('works on a database without any settings or Sheets rows', () => {
    backupRepository.replaceAll(makeFile());
    expect(snapshotDb().transactions).toHaveLength(3);
  });

  it('continues the ids after the highest restored one, and the app works on as normal', () => {
    populate();
    backupRepository.replaceAll(makeFile());
    const category = categoryRepository.create({ name: 'New', type: 'expense' });
    const id = transactionService.addTransaction({ amount: 5, type: 'expense', categoryId: category, date: '2026-12-26' });
    expect([category, id]).toEqual([21, 92]);
    transactionService.updateTransaction(7, { note: 'edited' });
    budgetService.saveBudgets([{ categoryId: category, amount: 9 }]);
    transactionService.deleteTransaction(90);
    expect(db.getAllSync('SELECT transactionId FROM sync_deletions')).toEqual([{ transactionId: 90 }]);
    expect(snapshotDb().transactions.map((t: any) => [t.id, t.note])).toEqual([[7, 'edited'], [91, ''], [92, null]]);
    expect(snapshotDb().budgets).toEqual([{ categoryId: category, amount: 9 }]);
  });

  it('sets the counters back when the old data had higher ids', () => {
    populate(); // transactions up to 41, categories up to 8
    const file = makeFile({
      categories: [{ id: 1, emoji: null, name: 'Only', type: 'expense' }],
      budgets: [],
      transactions: [{ ...makeFile().transactions[0], id: 2, categoryId: 1 }],
    });
    backupRepository.replaceAll(file);
    expect([makeCategory(), makeTransaction()]).toEqual([2, 3]);
  });

  it('takes the write lock before it touches anything', () => {
    const fault = injectFault(() => false);
    backupRepository.replaceAll(makeFile());
    expect(fault.statements[0]).toBe('BEGIN IMMEDIATE');
    expect(fault.statements[fault.statements.length - 1]).toBe('COMMIT');
  });
});

describe('replaceAll: all or nothing', () => {
  const countStatements = (): number => {
    populate();
    const fault = injectFault(() => false);
    backupRepository.replaceAll(makeFile());
    fault.restore();
    return fault.statements.length;
  };

  it('changes nothing when any single statement fails, COMMIT included', () => {
    const total = countStatements();
    expect(total).toBeGreaterThan(15);
    for (let n = 1; n <= total; n += 1) {
      populate();
      const before = snapshotWholeDb();
      const fault = injectFault((index) => index === n, `fault at ${n}`);
      expect(() => backupRepository.replaceAll(makeFile())).toThrow(`fault at ${n}`);
      const last = fault.statements[fault.statements.length - 1];
      fault.restore();
      expect(last).toBe(n === 1 ? 'BEGIN IMMEDIATE' : 'ROLLBACK'); // nothing to roll back when BEGIN failed
      expect(snapshotWholeDb()).toEqual(before);
      expect(() => db.execSync('BEGIN; COMMIT;')).not.toThrow(); // no transaction left open
    }
  });

  it('reports the first error when ROLLBACK fails as well', () => {
    populate();
    const fault = injectFault((index, sql) => index === 5 || sql === 'ROLLBACK', 'fault');
    let message = '';
    try {
      backupRepository.replaceAll(makeFile());
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe('fault');
    expect(fault.statements).toHaveLength(6);
  });

  it.each<[string, Partial<BackupFile>, RegExp]>([
    ['a negative amount', { transactions: [{ ...makeFile().transactions[0], amount: -1 }] }, /CHECK/],
    ['a transaction in an unknown category', { transactions: [{ ...makeFile().transactions[0], categoryId: 999 }] }, /FOREIGN KEY/],
    ['a budget for an unknown category', { budgets: [{ categoryId: 999, amount: 1 }] }, /FOREIGN KEY/],
    ['two transactions with one id', { transactions: [makeFile().transactions[0], makeFile().transactions[0]] }, /UNIQUE/],
  ])('lets the database itself refuse %s', (_, overrides, message) => {
    populate();
    const before = snapshotWholeDb();
    expect(() => backupRepository.replaceAll(makeFile(overrides))).toThrow(message);
    expect(snapshotWholeDb()).toEqual(before);
  });

  it.each(['categories', 'budgets', 'transactions'] as const)('undoes everything when the number of %s is not what the file says', (key) => {
    populate();
    const before = snapshotWholeDb();
    const file = makeFile();
    file.counts[key] += 1;
    expect(() => backupRepository.replaceAll(file)).toThrow(/do not match/);
    expect(snapshotWholeDb()).toEqual(before);
  });

  it('undoes everything when a row points nowhere, even with foreign keys switched off', () => {
    populate();
    const before = snapshotWholeDb();
    db.execSync('PRAGMA foreign_keys = OFF');
    expect(() => backupRepository.replaceAll(makeFile({ budgets: [{ categoryId: 999, amount: 1 }] }))).toThrow(/points to/);
    db.execSync('PRAGMA foreign_keys = ON');
    expect(snapshotWholeDb()).toEqual(before);
  });
});

describe('a busy database', () => {
  it.each(['Error code 5: database is locked', 'cannot start a transaction within a transaction'])(
    'is reported as busy, with no change: %s', (message) => {
      populate();
      const before = snapshotWholeDb();
      const fault = injectFault((_, sql) => sql.startsWith('BEGIN'), message);
      expect(() => backupRepository.replaceAll(makeFile())).toThrow(DatabaseBusyError);
      expect(() => backupRepository.readSnapshot()).toThrow(DatabaseBusyError);
      expect(fault.statements).toHaveLength(2); // never rolls back a transaction that is not its own
      fault.restore();
      expect(snapshotWholeDb()).toEqual(before);
    });

  it('leaves the transaction of someone else alone', () => {
    populate();
    db.execSync('BEGIN');
    db.runSync(`UPDATE categories SET name = 'changed' WHERE id = 1`);
    expect(() => backupRepository.replaceAll(makeFile())).toThrow(DatabaseBusyError);
    db.execSync('COMMIT');
    expect(db.getFirstSync('SELECT name FROM categories WHERE id = 1')).toEqual({ name: 'changed' });
    expect(snapshotDb().transactions).toHaveLength(41);
  });

  it('is not claimed for another error', () => {
    injectFault((_, sql) => sql.startsWith('BEGIN'), 'disk I/O error');
    expect(() => backupRepository.replaceAll(makeFile())).toThrow('disk I/O error');
    expect(() => backupRepository.replaceAll(makeFile())).not.toThrow(DatabaseBusyError);
  });
});
