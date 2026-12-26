/**
 * Export and import end to end, without the file dialogs and the screen (services/backupService.ts).
 * This feature is the only protection for the owner's data, so this file is long on purpose.
 * Specification: docs/v2/tech/phase-1-backup.md 8.2.
 */
import fs from 'node:fs';
import path from 'node:path';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import db from '@/database/connection';
import { initDatabase, resetAndReseed } from '@/database/schema';
import { householdCategoryRepository } from '@/database/repositories/householdCategoryRepository';
import { householdMemberRepository } from '@/database/repositories/householdMemberRepository';
import { householdOutboxRepository } from '@/database/repositories/householdOutboxRepository';
import { householdRepository, type HouseholdStatus } from '@/database/repositories/householdRepository';
import { householdTransactionRepository } from '@/database/repositories/householdTransactionRepository';
import { syncCursorRepository } from '@/database/repositories/syncCursorRepository';
import { seedMockData } from '@/database/mockData';
import { SETTING_KEYS } from '@/constants/settings';
import { backupService } from '@/services/backupService';
import { transactionService } from '@/services/transactionService';
import type { BackupFile } from '@/utils/backupFormat';
import { freshDb, injectFault } from '../support/db';
import { expectBaselineTotals, expectSameData, snapshotDb, snapshotWholeDb } from '../support/backupAssertions';
import { makeBudget, makeCategory, makeTransaction, setSetting } from '../support/factories';
import { loadBaseline } from '../support/fixtures/baseline';

// The real constants with an expoConfig a test may change (the real one is read-only).
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: Object.create(jest.requireActual('expo-constants').default, { expoConfig: { value: null, writable: true } }),
}));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const setAppVersion = (version: string | null) => {
  (Constants as { expoConfig: unknown }).expoConfig = version ? { version } : null;
};

const NOW = new Date('2026-12-26T09:30:00.000Z');

const read = (text: string): BackupFile => {
  const preview = backupService.previewImport(text);
  if (!preview.ok) throw new Error(`${preview.reason}: ${preview.detail}`);
  return preview.file;
};

/** export, empty phone, import, compare, export again: the heart of this file. */
const roundTrip = () => {
  const before = snapshotDb();
  const { text } = backupService.createBackup(NOW);
  freshDb(); // a new phone, with the seeded categories
  expect(backupService.applyImport(read(text))).toEqual({ ok: true });
  expectSameData(snapshotDb(), before);
  expect(backupService.createBackup(NOW).text).toBe(text);
  return text;
};

/** Small seeded generator (mulberry32), so a failing data set can be built again from its seed. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

beforeEach(() => {
  setAppVersion('1.0.0');
  freshDb({ seed: false });
});

describe('createBackup', () => {
  it('describes the file it made', () => {
    loadBaseline({ monthStartDay: 15, theme: 'light' });
    const backup = backupService.createBackup(NOW);
    expect(backup).toMatchObject({
      summary: { categories: 7, budgets: 3, transactions: 40, firstDate: '2023-12-01', lastDate: '2024-03-31', monthStartDay: 15, theme: 'light' },
    });
    expect(JSON.parse(backup.text)).toMatchObject({
      app: 'budgeting-ledger', formatVersion: 2, exportedAt: '2026-12-26T09:30:00.000Z',
      counts: { categories: 7, budgets: 3, transactions: 40 },
    });
  });

  it('names the file after the local day', () => {
    const lateEvening = new Date(2026, 0, 5, 23, 59);
    expect(backupService.createBackup(lateEvening).name).toBe('budgeting-ledger-backup-2026-01-05.json');
    expect(backupService.createBackup(new Date(2026, 0, 6, 0, 1)).name).toBe('budgeting-ledger-backup-2026-01-06.json');
  });

  it('uses the current time by default', () => {
    jest.useFakeTimers({ now: NOW });
    expect(backupService.createBackup().summary.exportedAt).toBe(NOW.toISOString());
  });

  it('writes the version of the app, or "unknown"', () => {
    setAppVersion('4.5.6');
    expect(JSON.parse(backupService.createBackup(NOW).text).appVersion).toBe('4.5.6');
    setAppVersion(null);
    expect(JSON.parse(backupService.createBackup(NOW).text).appVersion).toBe('unknown');
  });

  it.each([
    [null, 1], ['28', 28], ['abc', 1], ['0', 1], ['29', 1],
  ])('writes the month start day the app works with: stored %p gives %p', (stored, expected) => {
    if (stored) setSetting(SETTING_KEYS.MONTH_START_DAY, stored);
    expect(backupService.createBackup(NOW).summary.monthStartDay).toBe(expected);
  });

  it.each([[null, null], ['light', 'light'], ['dark', 'dark'], ['blue', null]])('theme: stored %p gives %p', (stored, expected) => {
    if (stored) setSetting(SETTING_KEYS.THEME, stored);
    expect(backupService.createBackup(NOW).summary.theme).toBe(expected);
  });

  it.each([
    ['a blank category name', () => makeCategory({ name: '  ' }), 'category 1: name'],
    ['an unreadable date', () => makeTransaction({ date: 'sometime' }), 'transaction 1: date'],
  ])('refuses to make a file that could not be imported again: %s', (_, damage, detail) => {
    damage();
    expect(() => backupService.createBackup(NOW)).toThrow(detail);
  });

  it('does not change the database, and can be run twice', () => {
    loadBaseline();
    const before = snapshotWholeDb();
    expect(backupService.createBackup(NOW).text).toBe(backupService.createBackup(NOW).text);
    expect(snapshotWholeDb()).toEqual(before);
  });
});

describe('round trip', () => {
  it.each([[1, 'dark'], [15, 'light'], [28, null]] as const)('of the baseline, start day %p, theme %p, with the hand-calculated totals', (monthStartDay, theme) => {
    loadBaseline({ monthStartDay, theme });
    roundTrip();
    expectBaselineTotals();
  });

  it('gives the same bytes in every time zone', () => {
    loadBaseline();
    // Written once by a UTC run; npm run test:tz compares the other zones with it. Git may change line ends on Windows.
    const expected = fs.readFileSync(path.join(__dirname, '../support/fixtures/backup-baseline.json'), 'utf8').replace(/\r\n/g, '\n');
    expect(backupService.createBackup(NOW).text).toBe(expected);
  });

  it.each([1, 2, 3])('of generated demo data (seed %d)', (seed) => {
    jest.useFakeTimers({ now: new Date(2026, 5, 20, 12) });
    jest.spyOn(Math, 'random').mockImplementation(seeded(seed));
    const made = seedMockData();
    setSetting('monthStartDay', '1');
    expect(made.transactions).toBeGreaterThan(100);
    roundTrip();
  });

  it('of an empty database', () => {
    setSetting('monthStartDay', '1');
    roundTrip();
  });

  it('of one category and nothing else, and of one transaction and nothing else', () => {
    setSetting('monthStartDay', '1');
    makeCategory();
    roundTrip();
    freshDb({ seed: false });
    setSetting('monthStartDay', '1');
    makeTransaction();
    roundTrip();
  });

  it('of 5,000 transactions, in reasonable time', () => {
    setSetting('monthStartDay', '1');
    const category = makeCategory();
    db.execSync('BEGIN');
    for (let i = 0; i < 5000; i += 1) makeTransaction({ categoryId: category, amount: i / 100, note: `note ${i}` });
    db.execSync('COMMIT');
    const start = performance.now();
    roundTrip();
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it.each([
    'quotes " and \' and `', 'comma, semicolon; tab\t', 'line\nbreak\r\nwindows', 'back\\slash \\n', 'é (combining) é (single)',
    '👩🏽‍🚀 👨‍👩‍👧‍👦 🇷🇴', 'שלום العربية', '<b>&amp;</b>', `'); DROP TABLE transactions; --`, '{"json": [1]}', '\u2028\u2029', 'x'.repeat(2000), '',
  ])('keeps the text %j in names, notes and emoji', (text) => {
    setSetting('monthStartDay', '1');
    const id = makeCategory({ name: `n${text}`, emoji: text });
    makeTransaction({ categoryId: id, note: text });
    roundTrip();
  });

  it.each([0, 0.01, 0.1 + 0.2, 1e9, 12345678.99, 1 / 3, Number.MAX_SAFE_INTEGER, 5e-324])('keeps the amount %d to the last digit', (amount) => {
    setSetting('monthStartDay', '1');
    makeBudget(makeCategory(), amount);
    makeTransaction({ amount });
    roundTrip();
  });

  // 300 data sets, each a different mix of every shape above. The seeds are fixed so a run can be repeated.
  it('of 300 random data sets', () => {
    const TEXTS = ['a', 'Ünï "q", \\ \n\t', '👩🏽‍🚀', 'שלום', 'é', '  spaces  ', 'long '.repeat(400)];
    const TIMES = ['', 'T00:00:00.000Z', 'T12:00:00.000Z', 'T23:59:59.999Z', 'T01:30:00+13:00'];
    const DAYS = ['2024-02-29', '2025-12-31', '2026-01-01', '2026-03-14', '2026-03-15', '2026-03-27', '2026-03-28', '2026-03-31'];
    const AMOUNTS = [0, 0.01, 0.1 + 0.2, 19.99, 1e9, 12345678.99];
    const STAMPS = [null, '2026-01-01 08:00:00', '2026-01-01T08:00:00.123Z'];

    for (let seed = 1; seed <= 300; seed += 1) {
      const random = seeded(seed);
      const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
      const type = () => pick(['income', 'expense'] as const);
      freshDb({ seed: false });
      setSetting('monthStartDay', String(pick([1, 15, 28])));
      const theme = pick(['light', 'dark', null]);
      if (theme) setSetting('theme', theme);

      const categories = Array.from({ length: Math.floor(random() * 8) }, () => {
        return makeCategory({ name: pick(TEXTS), emoji: pick([null, '', '🍎', ...TEXTS]), type: type() });
      });
      categories.forEach((id) => {
        if (random() < 0.4) makeBudget(id, pick(AMOUNTS));
      });
      const transactions = Math.floor(random() * 30);
      for (let i = 0; i < transactions; i += 1) {
        makeTransaction({
          amount: pick(AMOUNTS), type: type(), note: pick([null, '', ...TEXTS]),
          categoryId: categories.length > 0 && random() < 0.8 ? pick(categories) : null,
          date: pick(DAYS) + pick(TIMES), createdAt: pick(STAMPS), updatedAt: pick(STAMPS),
        });
      }

      try {
        const before = snapshotDb();
        const { text } = backupService.createBackup(NOW);
        freshDb();
        expect(backupService.applyImport(read(text))).toEqual({ ok: true });
        expectSameData(snapshotDb(), before);
        expect(backupService.createBackup(NOW).text).toBe(text);
      } catch (error) {
        (error as Error).message = `random data set with seed ${seed}: ${(error as Error).message}`;
        throw error;
      }
    }
  });

  it('of a backup without categories: the next app start seeds the default ones, as on any empty install', () => {
    setSetting('monthStartDay', '1');
    roundTrip();
    expect(snapshotDb().categories).toHaveLength(0);
    initDatabase();
    expect(snapshotDb().categories).toHaveLength(5);
  });
});

describe('what must not be in the file', () => {
  const seedSecrets = () => {
    loadBaseline();
    setSetting('aSettingAddedNextYear', 'SECRET-future');
    jest.mocked(SecureStore.getItemAsync).mockImplementation(async (key) => `SECRET-${key}`);
  };

  it('has no database key and no unknown setting', () => {
    seedSecrets();
    const { text } = backupService.createBackup(NOW);
    expect(text).not.toMatch(/SECRET/);
    expect(text).not.toMatch(/token|secret|email|db_encryption|aSettingAdded/i);
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
  });

  // A new column or setting makes this fail until someone decides on purpose if it belongs in a backup.
  it('has exactly the fields of format version 2', () => {
    seedSecrets();
    const file = JSON.parse(backupService.createBackup(NOW).text);
    expect(Object.keys(file)).toEqual(['app', 'formatVersion', 'exportedAt', 'appVersion', 'counts', 'settings', 'household', 'categories', 'budgets', 'transactions']);
    expect(Object.keys(file.settings)).toEqual(['monthStartDay', 'theme']);
    file.categories.forEach((row: object) => expect(Object.keys(row)).toEqual(['id', 'emoji', 'name', 'type', 'remoteId']));
    file.budgets.forEach((row: object) => expect(Object.keys(row)).toEqual(['categoryId', 'amount']));
    file.transactions.forEach((row: object) =>
      expect(Object.keys(row)).toEqual(['id', 'amount', 'type', 'categoryId', 'note', 'date', 'createdAt', 'updatedAt', 'remoteId'])
    );
  });

  it('covers every column of the exported tables, or leaves it out on purpose', () => {
    const columns = (table: string) => db.getAllSync(`PRAGMA table_info(${table})`).map((c: { name: string }) => c.name);
    expect(columns('categories')).toEqual(['id', 'emoji', 'name', 'type', 'remoteId']);
    expect(columns('budgets')).toEqual(['id', 'categoryId', 'amount']);
    expect(columns('transactions')).toEqual(['id', 'amount', 'type', 'categoryId', 'note', 'date', 'createdAt', 'updatedAt', 'remoteId']);
  });
});

describe('previewImport', () => {
  it('shows what is in the file next to what is on the phone', () => {
    loadBaseline({ monthStartDay: 15, theme: 'light' });
    const { text } = backupService.createBackup(NOW);
    freshDb();
    makeTransaction();
    expect(backupService.previewImport(text)).toMatchObject({
      ok: true,
      summary: { categories: 7, budgets: 3, transactions: 40, monthStartDay: 15, theme: 'light' },
      current: { categories: 5, budgets: 0, transactions: 1, monthStartDay: 1, theme: null },
    });
  });

  it('changes nothing, for a good file and for every kind of bad one', () => {
    loadBaseline();
    const { text } = backupService.createBackup(NOW);
    const before = snapshotWholeDb();
    const damaged = (change: (file: any) => void) => {
      const file = JSON.parse(text);
      change(file);
      return JSON.stringify(file);
    };
    const files: [string, string][] = [
      ['', 'not-json'],
      [text.slice(0, text.length / 2), 'not-json'],
      ['[]', 'not-a-backup'],
      [damaged((f) => { f.formatVersion = 99; }), 'newer-version'],
      [damaged((f) => { delete f.formatVersion; }), 'invalid-version'],
      [damaged((f) => { f.transactions.pop(); }), 'counts-mismatch'],
      [damaged((f) => { f.transactions[39].categoryId = 99; }), 'invalid-data'],
      [damaged((f) => { f.transactions[39].date = '2026-02-30'; }), 'invalid-data'],
    ];
    files.forEach(([file, reason]) => {
      expect(backupService.previewImport(file)).toMatchObject({ ok: false, reason });
      expect(snapshotWholeDb()).toEqual(before);
    });
    expect(backupService.previewImport(text).ok).toBe(true);
    expect(snapshotWholeDb()).toEqual(before);
  });
});

describe('applyImport', () => {
  const makeText = () => {
    loadBaseline({ monthStartDay: 15 });
    const { text } = backupService.createBackup(NOW);
    freshDb();
    makeTransaction({ note: 'on the phone now' });
    return text;
  };

  it('reports "failed" and changes nothing when the database refuses', () => {
    const file = read(makeText());
    const before = snapshotWholeDb();
    injectFault((_, sql) => sql === 'COMMIT', 'disk full');
    expect(backupService.applyImport(file)).toEqual({ ok: false, reason: 'failed', detail: 'disk full' });
    jest.restoreAllMocks();
    expect(snapshotWholeDb()).toEqual(before);
  });

  it('reports "busy" while something else is writing, and works afterwards', () => {
    const file = read(makeText());
    const before = snapshotWholeDb();
    const fault = injectFault((n) => n === 1, 'database is locked');
    expect(backupService.applyImport(file)).toEqual({ ok: false, reason: 'busy', detail: 'database is locked' });
    fault.restore();
    expect(snapshotWholeDb()).toEqual(before);
    expect(backupService.applyImport(file)).toEqual({ ok: true });
    expect(snapshotDb().transactions).toHaveLength(40);
  });
});

describe('a phone in a household', () => {
  const OWNER_KEY = 'ab'.repeat(32);
  const household = { projectId: 'demo', apiKey: 'api', appId: 'app', ownerPublicKey: OWNER_KEY, myUid: 'me' };
  const joined = (status: HouseholdStatus) => {
    householdRepository.save({ ...household, status, ownerUid: 'boss', myEmail: 'me@example.com', myName: 'My name', myRole: 'member', keyVersion: 4, lastError: 'x' });
    const food = makeCategory({ name: 'Food' });
    makeCategory({ name: 'Private' });
    makeTransaction({ categoryId: food, note: 'shared' });
    makeTransaction({ categoryId: food, note: 'not yet shared' });
    db.runSync(`UPDATE categories SET remoteId = 'cloud-food' WHERE id = ${food}`);
    db.runSync(`UPDATE transactions SET remoteId = 'cloud-t1' WHERE note = 'shared'`);
    householdMemberRepository.replaceAll([{ uid: 'boss', email: 'boss@example.com', displayName: 'The boss', role: 'owner', status: 'active', updatedAt: null }]);
    householdCategoryRepository.replaceAll([{ remoteId: 'cloud-food', emoji: null, name: 'Their food', type: 'expense', budget: 77, updatedAt: null }]);
    householdTransactionRepository.upsert({ memberUid: 'boss', remoteId: 'x1', remoteCategoryId: 'cloud-food', amount: 987.65, type: 'expense', note: 'their secret', date: '2026-12-01', updatedAt: null });
    householdOutboxRepository.add('cloud-t1', 'save');
    syncCursorRepository.set('boss', { serverTime: '2026-12-01T00:00:00Z', lastRemoteId: 'x1' });
    setSetting('monthStartDay', '1');
  };

  it('exports the way back and the cloud ids, and nothing about other people', () => {
    joined('connected');
    const { text } = backupService.createBackup(NOW);
    expect(JSON.parse(text).household).toEqual(household);
    expect(JSON.parse(text).transactions.map((t: any) => t.remoteId)).toEqual(['cloud-t1', null]);
    for (const secret of ['boss', 'their secret', '987.65', 'Their food', 'me@example.com', 'My name', 'keyVersion']) expect(text).not.toContain(secret);
  });

  it('comes back on a new phone as "restored": rows, cloud ids and settings, but not signed in', () => {
    joined('connected');
    const before = snapshotDb();
    const { text } = backupService.createBackup(NOW);
    freshDb();
    expect(backupService.applyImport(read(text))).toEqual({ ok: true });
    expectSameData(snapshotDb(), before);
    expect(householdRepository.get()).toEqual({
      ...household, status: 'restored', ownerUid: null, myEmail: null, myName: null, myRole: null, keyVersion: null, lastSyncAt: null, lastError: null,
    });
    expect(backupService.createBackup(NOW).text).toBe(text); // a second backup loses nothing
  });

  it('refuses every import and changes nothing, also the backup it made itself', () => {
    joined('connected');
    const { text } = backupService.createBackup(NOW);
    householdRepository.update({ status: 'disconnected' });
    const file = read(text);
    householdRepository.update({ status: 'connected' });
    const before = snapshotWholeDb();
    const refused = { ok: false, reason: 'in-household', detail: expect.any(String) };
    expect(backupService.previewImport(text)).toEqual(refused);
    expect(backupService.previewImport('not a backup')).toEqual(refused);
    expect(backupService.applyImport(file)).toEqual(refused);
    expect(snapshotWholeDb()).toEqual(before);
  });

  it('can import after "Reset all data"', () => {
    joined('connected');
    const { text } = backupService.createBackup(NOW);
    resetAndReseed();
    expect(backupService.applyImport(read(text))).toEqual({ ok: true });
    expect(householdRepository.get()).toMatchObject({ status: 'restored' });
  });

  it.each(['disconnected', 'removed', 'ended'] as const)('is no longer in one when "%s": exports no household and no cloud ids, and may import', (status) => {
    joined(status);
    const { text } = backupService.createBackup(NOW);
    const file = JSON.parse(text);
    expect(file.household).toBeNull();
    expect([...file.categories, ...file.transactions].every((row) => row.remoteId === null)).toBe(true);
    expect(backupService.applyImport(read(text))).toEqual({ ok: true });
    expect(householdRepository.get()).toBeNull();
  });

  it('importing over a restored household leaves nothing of it', () => {
    loadBaseline();
    const { text } = backupService.createBackup(NOW);
    freshDb();
    backupService.applyImport(read(text));
    const clean = snapshotWholeDb();
    freshDb();
    joined('restored');
    expect(backupService.applyImport(read(text))).toEqual({ ok: true });
    const { settings, sqlite_sequence: counters, ...rest } = snapshotWholeDb();
    expect(settings).toEqual(expect.any(Array));
    expect(counters).toEqual(expect.any(Array));
    expect(clean).toMatchObject(rest);
  });
});

describe('compatibility: backup-v2.json, written by hand and never regenerated', () => {
  it('imports, with the household and the cloud ids', () => {
    const text = fs.readFileSync(path.join(__dirname, '../support/fixtures/backup-v2.json'), 'utf8');
    freshDb();
    expect(backupService.applyImport(read(text))).toEqual({ ok: true });
    expect(snapshotDb().categories.map((c: any) => [c.id, c.name, c.remoteId])).toEqual([[1, 'Groceries', 'Kc1'], [2, 'Hobby', null], [5, 'Salary', 'Kc5']]);
    expect(snapshotDb().transactions.map((t: any) => [t.id, t.remoteId])).toEqual([[1, 'Kt1'], [2, null], [7, 'Kt7'], [9, null]]);
    expect(householdRepository.get()).toMatchObject({ projectId: 'example-household', myUid: 'uid-of-ann', status: 'restored' });
    const summary = transactionService.getSummaryForDateRange('2027-01-01', '2027-01-31');
    expect(summary).toEqual({ totalIncome: 2500, totalExpenses: 30.5, balance: 2469.5 });
  });
});

describe('compatibility: backup-v1.json, written by hand and never regenerated', () => {
  it('imports, with the totals written here', () => {
    const text = fs.readFileSync(path.join(__dirname, '../support/fixtures/backup-v1.json'), 'utf8');
    freshDb();
    expect(backupService.applyImport(read(text))).toEqual({ ok: true });
    expect(snapshotDb().categories.map((c: any) => [c.id, c.emoji, c.name])).toEqual([
      [1, '🍎', 'Groceries'], [3, '👨‍👩‍👧', 'Family, "kids"'], [6, null, 'Salariu și bonus'], [9, '', 'Unused'],
    ]);
    expect(snapshotDb().settings).toEqual([{ key: 'monthStartDay', value: '15' }, { key: 'theme', value: 'light' }]);
    // 15 Oct to 14 Nov: 12.50 spent
    expect(transactionService.getSummaryForDateRange('2026-10-15', '2026-11-14')).toEqual({ totalIncome: 0, totalExpenses: 12.5, balance: -12.5 });
    // 15 Nov to 14 Dec: 3000 in, 0.10 + 0.20 out
    const second = transactionService.getSummaryForDateRange('2026-11-15', '2026-12-14');
    expect(second.totalIncome).toBe(3000);
    expect(second.totalExpenses).toBeCloseTo(0.3, 10);
    // 15 Dec to 14 Jan: a billion in, 45.67 + 0 out
    expect(transactionService.getSummaryForDateRange('2026-12-15', '2027-01-14')).toMatchObject({ totalIncome: 1000000000, totalExpenses: 45.67 });
  });
});
