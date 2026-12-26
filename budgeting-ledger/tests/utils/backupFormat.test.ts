/**
 * The backup file format (utils/backupFormat.ts): what is accepted, what is refused and why.
 * Specification: docs/v2/tech/phase-1-backup.md section 4 and 7.3.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKUP_REJECTION_MESSAGES,
  CURRENT_FORMAT_VERSION,
  MAX_BACKUP_BYTES,
  serializeBackup,
  summarizeBackup,
  upgradeBackup,
  validateBackup,
  type BackupFile,
  type BackupRejectionReason,
} from '@/utils/backupFormat';

const valid = (): any => ({
  app: 'budgeting-ledger',
  formatVersion: 2,
  exportedAt: '2026-12-26T09:30:00.000Z',
  appVersion: '1.0.0',
  counts: { categories: 2, budgets: 1, transactions: 2 },
  settings: { monthStartDay: 15, theme: 'dark' },
  household: { projectId: 'demo', apiKey: 'key', appId: '1:2:android:3', ownerPublicKey: 'ab'.repeat(32), myUid: 'ann' },
  categories: [
    { id: 1, emoji: '🍎', name: 'Groceries', type: 'expense', remoteId: 'c1' },
    { id: 6, emoji: null, name: 'Salary', type: 'income', remoteId: null },
  ],
  budgets: [{ categoryId: 1, amount: 400 }],
  transactions: [
    { id: 1, amount: 12.5, type: 'expense', categoryId: 1, note: 'Weekly shop', date: '2026-12-20T18:04:00.000Z', createdAt: '2026-12-20T18:04:10.123Z', updatedAt: '2026-12-20T18:04:10.123Z', remoteId: 't1' },
    { id: 2, amount: 3000, type: 'income', categoryId: null, note: null, date: '2026-12-01', createdAt: '2026-12-01 08:00:00', updatedAt: null, remoteId: null },
  ],
});

const check = (change: (file: any) => void) => {
  const file = valid();
  change(file);
  return validateBackup(JSON.stringify(file));
};
const rejected = (reason: BackupRejectionReason, detail: string | RegExp) => ({
  ok: false,
  reason,
  detail: typeof detail === 'string' ? detail : expect.stringMatching(detail),
});

describe('validateBackup: accepted files', () => {
  it('returns the file and a summary', () => {
    expect(validateBackup(JSON.stringify(valid()))).toEqual({
      ok: true,
      file: valid(),
      summary: {
        exportedAt: '2026-12-26T09:30:00.000Z',
        categories: 2, budgets: 1, transactions: 2,
        firstDate: '2026-12-01', lastDate: '2026-12-20',
        monthStartDay: 15, theme: 'dark',
      },
    });
  });

  it('accepts an empty backup, which has no dates', () => {
    const result = check((f) => {
      Object.assign(f, { categories: [], budgets: [], transactions: [], counts: { categories: 0, budgets: 0, transactions: 0 } });
      f.settings.theme = null;
    });
    expect(result).toMatchObject({ ok: true, summary: { transactions: 0, firstDate: null, lastDate: null, theme: null } });
  });

  it('drops fields it does not know, at every level', () => {
    const result = check((f) => {
      f.surprise = 1;
      f.settings.googleSyncOwnerKey = 'x';
      f.categories[0].ownerKey = 'x';
      f.budgets[0].period = 'x';
      f.transactions[0].isReadOnly = 1;
    });
    expect(result).toMatchObject({ ok: true, file: valid() });
    expect(result.ok && result.file).toEqual(valid());
  });

  it.each([
    '2026-12-20', '2024-02-29', '2000-02-29', '2026-12-31T23:59:59.999Z', '2026-12-20T18:04Z',
    '2026-12-20T18:04:00Z', '2026-12-20T18:04:00+02:00', '2026-12-20T18:04:00.5-08:00',
  ])('accepts the date %s', (date) => {
    expect(check((f) => { f.transactions[0].date = date; }).ok).toBe(true);
  });

  it.each([0, 0.01, 0.1 + 0.2, 1e9, 12345678.99])('accepts the amount %d unchanged', (amount) => {
    const result = check((f) => { f.transactions[0].amount = amount; f.budgets[0].amount = amount; });
    expect(result.ok && [result.file.transactions[0].amount, result.file.budgets[0].amount]).toEqual([amount, amount]);
  });

  it.each([1, 28])('accepts month start day %d', (day) => {
    expect(check((f) => { f.settings.monthStartDay = day; }).ok).toBe(true);
  });

  it('keeps text exactly, without trimming', () => {
    const name = '  Família "x", \\ 👩🏽‍🚀 שלום é ';
    const note = 'a\n\tb'.repeat(500);
    const result = check((f) => { f.categories[0].name = name; f.transactions[0].note = note; f.categories[1].emoji = ''; });
    expect(result.ok && [result.file.categories[0].name, result.file.transactions[0].note, result.file.categories[1].emoji])
      .toEqual([name, note, '']);
  });
});

describe('validateBackup: not a usable file', () => {
  it.each([['empty', ''], ['only whitespace', ' \n\t '], ['not JSON', 'hello'], ['binary', '\u0000\u0001PK']])(
    'refuses a file that is %s', (_, text) => {
      expect(validateBackup(text)).toEqual(rejected('not-json', /./));
    });

  it.each(['[]', '"text"', '5', 'null', 'true', '{}', '{"app":"another-app","formatVersion":1}', '{"app":null}'])(
    'refuses %s: JSON, but not a backup of this app', (text) => {
      expect(validateBackup(text)).toEqual(rejected('not-a-backup', /./));
    });

  it('refuses a file cut off at any of ten places', () => {
    const text = JSON.stringify(valid(), null, 2);
    const cuts = Array.from({ length: 10 }, (_, i) => Math.floor(((i + 1) * (text.length - 1)) / 10));
    cuts.push(text.indexOf('Weekly') + 3); // inside a string
    cuts.forEach((cut) => expect(validateBackup(text.slice(0, cut))).toMatchObject({ ok: false, reason: 'not-json' }));
  });

  it('refuses a file over the size limit before reading it, and says so', () => {
    const parse = jest.spyOn(JSON, 'parse');
    expect(validateBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toEqual(rejected('too-large', /50 MB/));
    expect(parse).not.toHaveBeenCalled();
  });
});

describe('validateBackup: a mistake in the app itself', () => {
  it('is not disguised as a bad file', () => {
    expect(() => validateBackup(undefined as unknown as string)).toThrow(TypeError);
  });
});

describe('validateBackup: format version', () => {
  it.each([undefined, null, 0, -1, 1.5, '1', true])('refuses version %p as unknown', (version) => {
    expect(check((f) => { f.formatVersion = version; })).toEqual(rejected('invalid-version', /formatVersion/));
  });

  it.each([CURRENT_FORMAT_VERSION + 1, 999])('refuses version %d as newer', (version) => {
    expect(check((f) => { f.formatVersion = version; })).toEqual(rejected('newer-version', new RegExp(String(version))));
  });

  it('does not look at the rest of a newer file', () => {
    expect(validateBackup('{"app":"budgeting-ledger","formatVersion":3}')).toMatchObject({ reason: 'newer-version' });
  });
});

describe('validateBackup: counts', () => {
  it.each([undefined, null, 5, [], {}])('refuses counts %p', (counts) => {
    expect(check((f) => { f.counts = counts; })).toEqual(rejected('counts-mismatch', /counts|categories/));
  });

  it.each(['categories', 'budgets', 'transactions'])('refuses a wrong count of %s', (key) => {
    expect(check((f) => { f.counts[key] += 1; })).toEqual(rejected('counts-mismatch', new RegExp(key)));
    expect(check((f) => { f.counts[key] = String(f.counts[key]); })).toEqual(rejected('counts-mismatch', new RegExp(key)));
  });

  it.each(['categories', 'budgets', 'transactions'])('notices a record missing from %s', (key) => {
    expect(check((f) => { f[key].pop(); })).toEqual(rejected('counts-mismatch', new RegExp(key)));
  });
});

describe('validateBackup: invalid data, naming the first problem', () => {
  const cases: [string, (f: any) => void, string][] = [
    ['no categories list', (f) => { delete f.categories; }, 'categories: missing'],
    ['budgets not a list', (f) => { f.budgets = {}; }, 'budgets: missing'],
    ['transactions null', (f) => { f.transactions = null; }, 'transactions: missing'],
    ['no export date', (f) => { delete f.exportedAt; }, 'exportedAt'],
    ['a nonsense export date', (f) => { f.exportedAt = 'yesterday'; }, 'exportedAt'],
    ['no app version', (f) => { f.appVersion = 1; }, 'appVersion'],
    ['no settings', (f) => { delete f.settings; }, 'settings: missing'],
    ['month start day 0', (f) => { f.settings.monthStartDay = 0; }, 'settings: monthStartDay'],
    ['month start day 29', (f) => { f.settings.monthStartDay = 29; }, 'settings: monthStartDay'],
    ['month start day 1.5', (f) => { f.settings.monthStartDay = 1.5; }, 'settings: monthStartDay'],
    ['month start day as text', (f) => { f.settings.monthStartDay = '1'; }, 'settings: monthStartDay'],
    ['theme blue', (f) => { f.settings.theme = 'blue'; }, 'settings: theme'],
    ['theme left out', (f) => { delete f.settings.theme; }, 'settings: theme'],

    ['a category that is not an object', (f) => { f.categories[1] = 'x'; }, 'category 2: not a record'],
    ['category id 0', (f) => { f.categories[0].id = 0; }, 'category 1: id'],
    ['a negative category id', (f) => { f.categories[0].id = -1; }, 'category 1: id'],
    ['a text category id', (f) => { f.categories[0].id = '1'; }, 'category 1: id'],
    ['a category id too large to be exact', (f) => { f.categories[0].id = 2 ** 53; }, 'category 1: id'],
    ['a duplicate category id', (f) => { f.categories[1].id = 1; }, 'category 2: duplicate id'],
    ['an empty category name', (f) => { f.categories[0].name = ''; }, 'category 1: name'],
    ['a blank category name', (f) => { f.categories[0].name = ' \t'; }, 'category 1: name'],
    ['a category name that is not text', (f) => { f.categories[0].name = 5; }, 'category 1: name'],
    ['a wrong category type', (f) => { f.categories[0].type = 'transfer'; }, 'category 1: type'],
    ['an emoji that is not text', (f) => { f.categories[0].emoji = 5; }, 'category 1: emoji'],
    ['an emoji left out', (f) => { delete f.categories[0].emoji; }, 'category 1: emoji'],

    ['a budget that is not an object', (f) => { f.budgets[0] = null; }, 'budget 1: not a record'],
    ['a budget for an unknown category', (f) => { f.budgets[0].categoryId = 99; }, 'budget 1: category'],
    ['a budget without a category', (f) => { f.budgets[0].categoryId = null; }, 'budget 1: category'],
    ['two budgets for one category', (f) => { f.budgets.push({ categoryId: 1, amount: 5 }); f.counts.budgets = 2; }, 'budget 2: duplicate category'],
    ['a negative budget', (f) => { f.budgets[0].amount = -0.01; }, 'budget 1: amount'],
    ['a NaN budget (JSON writes null)', (f) => { f.budgets[0].amount = NaN; }, 'budget 1: amount'],
    ['a text budget amount', (f) => { f.budgets[0].amount = '400'; }, 'budget 1: amount'],

    ['a transaction that is not an object', (f) => { f.transactions[0] = []; }, 'transaction 1: not a record'],
    ['a transaction without id', (f) => { delete f.transactions[0].id; }, 'transaction 1: id'],
    ['a duplicate transaction id', (f) => { f.transactions[1].id = 1; }, 'transaction 2: duplicate id'],
    ['a negative amount', (f) => { f.transactions[1].amount = -5; }, 'transaction 2: amount'],
    ['a missing amount', (f) => { delete f.transactions[1].amount; }, 'transaction 2: amount'],
    ['a wrong transaction type', (f) => { f.transactions[0].type = 'Expense'; }, 'transaction 1: type'],
    ['a dangling category', (f) => { f.transactions[0].categoryId = 99; }, 'transaction 1: category'],
    ['a category left out', (f) => { delete f.transactions[0].categoryId; }, 'transaction 1: category'],
    ['a note that is not text', (f) => { f.transactions[0].note = 7; }, 'transaction 1: note'],
    ['a createdAt that is not text', (f) => { f.transactions[0].createdAt = 7; }, 'transaction 1: createdAt'],
    ['a household left out', (f) => { delete f.household; }, 'household: missing'],
    ['a household that is not an object', (f) => { f.household = 'x'; }, 'household: missing'],
    ...(['projectId', 'apiKey', 'appId', 'myUid'] as const).flatMap((key): [string, (f: any) => void, string][] => [
      [`a household with an empty ${key}`, (f) => { f.household[key] = ''; }, `household: ${key}`],
      [`a household without ${key}`, (f) => { delete f.household[key]; }, `household: ${key}`],
    ]),
    ['a short owner key', (f) => { f.household.ownerPublicKey = 'ab'; }, 'household: ownerPublicKey'],
    ['an owner key that is not text', (f) => { f.household.ownerPublicKey = 5; }, 'household: ownerPublicKey'],
    ['an empty cloud id', (f) => { f.categories[0].remoteId = ''; }, 'category 1: remoteId'],
    ['a cloud id left out', (f) => { delete f.transactions[1].remoteId; }, 'transaction 2: remoteId'],
    ['two categories with one cloud id', (f) => { f.categories[1].remoteId = 'c1'; }, 'category 2: duplicate remoteId'],
    ['two transactions with one cloud id', (f) => { f.transactions[1].remoteId = 't1'; }, 'transaction 2: duplicate remoteId'],
    ['a shared category without a household', (f) => { f.household = null; }, 'category 1: remoteId'],
    ['a shared transaction without a household', (f) => { f.household = null; f.categories[0].remoteId = null; }, 'transaction 1: remoteId'],

    ['an updatedAt left out', (f) => { delete f.transactions[0].updatedAt; }, 'transaction 1: updatedAt'],
  ];

  it.each(cases)('refuses %s', (_, change, detail) => {
    expect(check(change)).toEqual(rejected('invalid-data', detail));
  });

  it('refuses an amount that overflows to infinity', () => {
    const text = JSON.stringify(valid()).replace('"amount":12.5', '"amount":1e999');
    expect(validateBackup(text)).toEqual(rejected('invalid-data', 'transaction 1: amount'));
  });

  it.each([
    '2026-02-30', '2025-02-29', '1900-02-29', '2026-00-10', '2026-13-01', '2026-04-31', '2026-01-00', 'yesterday', '', '2026-1-5', '20261220',
    '2026-12-20 18:04:00', '2026-12-20T18:04:00', '2026-12-20T24:00:00Z', '2026-12-20T18:60:00Z', '2026-12-20T18:04:60Z',
    '2026-12-20T18:04:00+24:00', '2026-12-20T18:04:00+02:60', ' 2026-12-20', 20261220, null, undefined,
  ])('refuses the date %p', (date) => {
    expect(check((f) => { f.transactions[0].date = date; })).toEqual(rejected('invalid-data', 'transaction 1: date'));
  });
});

describe('upgrade chain', () => {
  const steps = {
    1: (f: any) => ({ ...f, log: [...(f.log ?? []), 'v1 to v2'] }),
    2: (f: any) => ({ ...f, log: [...(f.log ?? []), 'v2 to v3'] }),
  };

  it('runs every step from the version of the file to the current one, in order', () => {
    expect(upgradeBackup({}, 1, 3, steps)).toEqual({ log: ['v1 to v2', 'v2 to v3'] });
    expect(upgradeBackup({}, 2, 3, steps)).toEqual({ log: ['v2 to v3'] });
  });

  it('version 1 to 2: nothing was shared, whatever such a file says; damage is left for the checks', () => {
    const file = { categories: [{ id: 1, remoteId: 'x' }, 'damaged'], transactions: 'damaged', other: 1 };
    expect(upgradeBackup(file, 1, 2)).toEqual({ household: null, categories: [{ id: 1, remoteId: null }, 'damaged'], transactions: 'damaged', other: 1 });
  });

  it('leaves a current file alone', () => {
    const file = {};
    expect(upgradeBackup(file, 3, 3, steps)).toBe(file);
    expect(upgradeBackup(file, CURRENT_FORMAT_VERSION)).toBe(file);
  });
});

describe('serializeBackup', () => {
  it('writes exactly the fields of the format, in a fixed order, two-space indented', () => {
    const text = serializeBackup(valid());
    expect(text).toBe(JSON.stringify(valid(), null, 2));
    const shuffled = valid();
    shuffled.transactions[0] = Object.fromEntries(Object.entries(shuffled.transactions[0]).reverse());
    shuffled.categories[0] = { ownerKey: 'secret', ...shuffled.categories[0] };
    shuffled.googleToken = 'secret';
    shuffled.household = { householdKey: 'secret', ...shuffled.household };
    expect(serializeBackup(Object.fromEntries(Object.entries(shuffled).reverse()) as unknown as BackupFile)).toBe(text);
  });

  it('gives back the same text after reading it', () => {
    const text = serializeBackup(valid());
    const result = validateBackup(text);
    expect(result.ok && serializeBackup(result.file)).toBe(text);
  });
});

describe('summarizeBackup', () => {
  it('finds the first and last day whatever the order', () => {
    const file = valid();
    file.transactions[0].date = '2024-02-29T23:59:59.999Z';
    file.transactions[1].date = '2030-01-01';
    expect(summarizeBackup(file)).toMatchObject({ firstDate: '2024-02-29', lastDate: '2030-01-01' });
    file.transactions.reverse();
    expect(summarizeBackup(file)).toMatchObject({ firstDate: '2024-02-29', lastDate: '2030-01-01' });
  });
});

describe('messages and the frozen files', () => {
  it('has a message for every reason, each saying that nothing changed', () => {
    expect(Object.keys(BACKUP_REJECTION_MESSAGES).sort()).toEqual([
      'busy', 'counts-mismatch', 'failed', 'in-household', 'invalid-data', 'invalid-version', 'newer-version', 'not-a-backup', 'not-json', 'too-large',
    ]);
    Object.values(BACKUP_REJECTION_MESSAGES).forEach((m) => expect(m).toMatch(/Nothing on this phone was changed\.$/));
  });

  // Written by hand and never regenerated: a file from version 1 must import for ever.
  it('accepts backup-v1.json', () => {
    const text = fs.readFileSync(path.join(__dirname, '../support/fixtures/backup-v1.json'), 'utf8');
    expect(validateBackup(text)).toMatchObject({
      ok: true,
      summary: { categories: 4, budgets: 2, transactions: 7, monthStartDay: 15, theme: 'light', firstDate: '2026-11-14', lastDate: '2026-12-20' },
    });
  });

  it('accepts backup-v2.json', () => {
    const text = fs.readFileSync(path.join(__dirname, '../support/fixtures/backup-v2.json'), 'utf8');
    expect(validateBackup(text)).toMatchObject({ ok: true, summary: { categories: 3, budgets: 1, transactions: 4 } });
  });
});
