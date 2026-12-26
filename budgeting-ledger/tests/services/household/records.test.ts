import { encryptText } from '@/services/household/encryption';
import { makeKeyPair } from '@/services/household/keys';
import {
  decryptCategory, decryptTransaction, encryptCategory, encryptTransaction, RecordTooLongError, type SharedCategory, type SharedTransaction,
} from '@/services/household/records';

jest.mock('expo-crypto', () => require('../../support/householdCrypto').expoCryptoMock());

const KEY = makeKeyPair().secretKey; // any 32 random bytes
const bytes = Uint8Array.from(Buffer.from(KEY, 'hex'));
const transaction: SharedTransaction = {
  amount: 12.34, type: 'expense', categoryId: 'c1', note: 'café 🍎', date: '2026-12-15T10:00:00.000Z', localId: 7,
  createdAt: '2026-04-10 08:00:00', changedAt: '2026-12-16T00:00:00.000Z',
};
const category: SharedCategory = { emoji: '🍎', name: 'Food', type: 'expense', budget: 100.5 };
const seal = (place: string, record: unknown) => encryptText(bytes, place, typeof record === 'string' ? record : JSON.stringify(record));
const T = 'entries/ann/transactions/t1';

describe('transactions', () => {
  it.each<Partial<SharedTransaction>>([{}, { note: null, createdAt: null, amount: 0, type: 'income', date: '2026-12-15' }])(
    'come back exactly as they were: %j',
    (change) => {
      const t = { ...transaction, ...change };
      expect(decryptTransaction(KEY, 'ann', 't1', encryptTransaction(KEY, 'ann', 't1', t))).toEqual({ ok: true, value: t });
    }
  );

  it('are not readable in the cloud, and carry only the known fields', () => {
    const extra = { ...transaction, secret: 'must not travel', remoteId: 'x' };
    const text = encryptTransaction(KEY, 'ann', 't1', extra);
    expect(atob(text.slice(2))).not.toContain('12.34');
    expect(decryptTransaction(KEY, 'ann', 't1', text)).toEqual({ ok: true, value: transaction });
    expect(decryptTransaction(KEY, 'ann', 't1', seal(T, extra))).toEqual({ ok: true, value: transaction });
  });

  it('do not open for another person, id or key', () => {
    const text = encryptTransaction(KEY, 'ann', 't1', transaction);
    const damaged = { ok: false, reason: 'damaged' };
    expect(decryptTransaction(KEY, 'bob', 't1', text)).toEqual(damaged);
    expect(decryptTransaction(KEY, 'ann', 't2', text)).toEqual(damaged);
    expect(decryptTransaction(makeKeyPair().secretKey, 'ann', 't1', text)).toEqual(damaged);
  });

  it.each([
    { amount: -1 }, { amount: '5' }, { amount: null }, { type: 'transfer' }, { categoryId: '' }, { categoryId: 4 }, { categoryId: null },
    { note: 5 }, { note: undefined }, { date: '2026-02-30' }, { date: 'yesterday' }, { localId: 0 }, { localId: '7' }, { createdAt: 5 },
    { changedAt: null }, { changedAt: '2026-12-16' }, { changedAt: '2026-12-16T00:00:00Z' }, { changedAt: '2026-02-30T00:00:00.000Z' },
  ])('are refused with %j', (change) => {
    expect(decryptTransaction(KEY, 'ann', 't1', seal(T, { ...transaction, ...change }))).toEqual({ ok: false, reason: 'damaged' });
  });

  it.each(['', 'not json', '[]', 'null', '5'])('are refused when they hold %j', (text) => {
    expect(decryptTransaction(KEY, 'ann', 't1', seal(T, text))).toEqual({ ok: false, reason: 'damaged' });
  });

  it('say so when a newer version of the app wrote them', () => {
    expect(decryptTransaction(KEY, 'ann', 't1', '2.whatever')).toEqual({ ok: false, reason: 'newer' });
  });

  it('are stopped before sending when they are longer than the security rules accept', () => {
    const withNote = (length: number) => encryptTransaction(KEY, 'ann', 't1', { ...transaction, note: 'x'.repeat(length) });
    const lengths: number[] = [];
    let length = 5000;
    expect(() => {
      for (; length < 7000; length += 1) lengths.push(withNote(length).length);
    }).toThrow(RecordTooLongError);
    expect(lengths.length).toBeGreaterThan(100);
    expect(lengths.at(-1)).toBeLessThanOrEqual(8000);
    expect(lengths.at(-1)).toBeGreaterThan(8000 - 4);
  });
});

describe('categories', () => {
  const C = 'categories/c1';
  it.each<Partial<SharedCategory>>([{}, { emoji: null, budget: null, type: 'income' }, { budget: 0 }])('come back exactly as they were: %j', (change) => {
    const c = { ...category, ...change };
    expect(decryptCategory(KEY, 'c1', encryptCategory(KEY, 'c1', c))).toEqual({ ok: true, value: c });
  });

  it('do not open under another id', () => {
    expect(decryptCategory(KEY, 'c2', encryptCategory(KEY, 'c1', category))).toEqual({ ok: false, reason: 'damaged' });
  });

  it.each([{ name: ' ' }, { name: 5 }, { type: 'x' }, { budget: -1 }, { budget: '5' }, { budget: undefined }, { emoji: 5 }])('are refused with %j', (change) => {
    expect(decryptCategory(KEY, 'c1', seal(C, { ...category, ...change }))).toEqual({ ok: false, reason: 'damaged' });
  });

  it('are stopped before sending when they are too long', () => {
    expect(() => encryptCategory(KEY, 'c1', { ...category, name: 'x'.repeat(3000) })).toThrow(RecordTooLongError);
  });
});
