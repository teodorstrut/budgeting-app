/** Phase 3, step 3.3: reading and writing the household tables (docs/v2/tech/phase-3-data-layer.md section 4). */
import db from '@/database/connection';
import { householdCategoryRepository, type HouseholdCategory } from '@/database/repositories/householdCategoryRepository';
import { householdMemberRepository, type HouseholdMember } from '@/database/repositories/householdMemberRepository';
import { householdOutboxRepository } from '@/database/repositories/householdOutboxRepository';
import { householdRepository } from '@/database/repositories/householdRepository';
import { householdTransactionRepository, type HouseholdTransaction } from '@/database/repositories/householdTransactionRepository';
import { syncCursorRepository } from '@/database/repositories/syncCursorRepository';
import { snapshotDb, snapshotWholeDb } from '../../support/backupAssertions';
import { freshDb } from '../../support/db';
import { makeBudget, makeCategory, makeTransaction } from '../../support/factories';

const PROJECT = { projectId: 'demo', apiKey: 'key', appId: 'app' };
const category = (over: Partial<HouseholdCategory> = {}): HouseholdCategory => ({
  remoteId: 'c1', emoji: '🍎', name: 'Food', type: 'expense', budget: 100, updatedAt: '2026-12-01T00:00:00.000Z', ...over,
});
const transaction = (over: Partial<HouseholdTransaction> = {}): HouseholdTransaction => ({
  memberUid: 'ana', remoteId: 't1', remoteCategoryId: 'c1', amount: 5.5, type: 'expense', note: 'x', date: '2026-12-15T10:00:00.000Z',
  updatedAt: '2026-12-15T10:00:00.000Z', ...over,
});
const member = (over: Partial<HouseholdMember> = {}): HouseholdMember => ({
  uid: 'ana', email: 'ana@example.com', displayName: 'Ana', role: 'member', status: 'active', updatedAt: null, ...over,
});

beforeEach(() => {
  freshDb({ seed: false });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('householdRepository', () => {
  it('has none at first, and fills what is not known yet with null', () => {
    expect(householdRepository.get()).toBeNull();
    householdRepository.save({ ...PROJECT, status: 'disconnected' });
    expect(householdRepository.get()).toEqual({
      ...PROJECT, status: 'disconnected', ownerUid: null, ownerPublicKey: null, myUid: null, myEmail: null, myName: null,
      myRole: null, keyVersion: null, lastSyncAt: null, lastError: null,
    });
  });

  it('keeps one household: saving another leaves nothing of the first', () => {
    householdRepository.save({ ...PROJECT, status: 'connected', myUid: 'me', myRole: 'owner', keyVersion: 3 });
    householdRepository.save({ projectId: 'other', apiKey: 'k2', appId: 'a2', status: 'connected' });
    expect(householdRepository.get()).toMatchObject({ projectId: 'other', myUid: null, myRole: null, keyVersion: null });
    expect(db.getFirstSync('SELECT COUNT(*) AS n FROM household')).toEqual({ n: 1 });
  });

  it('updates only what is given; null empties a field', () => {
    householdRepository.save({ ...PROJECT, status: 'connected', myName: 'Me', lastError: 'offline' });
    householdRepository.update({ lastError: null, lastSyncAt: '2026-12-26T00:00:00.000Z', myName: undefined });
    householdRepository.update({});
    expect(householdRepository.get()).toMatchObject({ myName: 'Me', lastError: null, lastSyncAt: '2026-12-26T00:00:00.000Z', status: 'connected' });
  });

  it('forgets the household and every trace of it, and keeps the person’s own rows', () => {
    const food = makeCategory({ name: 'Food' });
    makeTransaction({ categoryId: food, note: 'mine' });
    makeBudget(food, 50);
    const own = snapshotDb();
    const before = snapshotWholeDb();
    db.runSync(`UPDATE categories SET remoteId = 'c1'`);
    db.runSync(`UPDATE transactions SET remoteId = 't9'`);
    householdRepository.save({ ...PROJECT, status: 'connected' });
    householdMemberRepository.replaceAll([member()]);
    householdCategoryRepository.replaceAll([category()]);
    householdTransactionRepository.upsert(transaction());
    householdOutboxRepository.add('t9', 'save');
    syncCursorRepository.set('ana', { serverTime: 'x', lastRemoteId: 'y' });

    householdRepository.forget();
    expect(snapshotDb()).toEqual(own);
    expect(snapshotWholeDb()).toEqual(before);
  });
});

describe('members and categories: the cloud list replaces the copy', () => {
  it('members', () => {
    householdMemberRepository.replaceAll([member(), member({ uid: 'bob', displayName: 'Bob' })]);
    const list = [member({ status: 'left' }), member({ uid: 'cat', status: 'deleted', email: null, displayName: null })];
    householdMemberRepository.replaceAll(list);
    expect(householdMemberRepository.getAll()).toEqual(list);
  });

  it('categories, by name', () => {
    householdCategoryRepository.replaceAll([category(), category({ remoteId: 'c2', name: 'Gone' })]);
    const list = [category({ remoteId: 'c3', name: 'Car', budget: null, emoji: null }), category({ budget: 0 }), category({ remoteId: 'c4', name: 'Pay', type: 'income', budget: null })];
    householdCategoryRepository.replaceAll([list[2], list[0], list[1]]);
    expect(householdCategoryRepository.getAll()).toEqual(list);
    householdCategoryRepository.replaceAll([]);
    expect(householdCategoryRepository.getAll()).toEqual([]);
  });
});

describe('householdTransactionRepository', () => {
  beforeEach(() => householdCategoryRepository.replaceAll([category()]));

  it('reads a period, last day included, newest first', () => {
    for (const [remoteId, date] of [['a', '2026-11-30T23:59:59.999Z'], ['b', '2026-12-01'], ['c', '2026-12-31T23:59:59.999Z'], ['d', '2027-01-01']]) {
      householdTransactionRepository.upsert(transaction({ remoteId, date }));
    }
    expect(householdTransactionRepository.getByDateRange('2026-12-01', '2026-12-31').map((t) => t.remoteId)).toEqual(['c', 'b']);
  });

  it('replaces an edited one, and tells two members with the same cloud id apart', () => {
    householdTransactionRepository.upsert(transaction());
    householdTransactionRepository.upsert(transaction({ memberUid: 'bob', note: null }));
    householdTransactionRepository.upsert(transaction({ amount: 7 }));
    const all = () => householdTransactionRepository.getByDateRange('2026-01-01', '2026-12-31');
    expect(all()).toEqual([transaction({ amount: 7 }), transaction({ memberUid: 'bob', note: null })]);
    householdTransactionRepository.delete('ana', 't1');
    expect(all().map((t) => t.memberUid)).toEqual(['bob']);
  });

  it('hides one whose category is not here yet, and shows it once it is', () => {
    householdTransactionRepository.upsert(transaction({ remoteCategoryId: 'late' }));
    expect(householdTransactionRepository.getByDateRange('2026-01-01', '2026-12-31')).toEqual([]);
    householdCategoryRepository.replaceAll([category(), category({ remoteId: 'late', name: 'Late' })]);
    expect(householdTransactionRepository.getByDateRange('2026-01-01', '2026-12-31')).toHaveLength(1);
  });

  it('deletes everything of one member only', () => {
    householdTransactionRepository.upsert(transaction());
    householdTransactionRepository.upsert(transaction({ remoteId: 't2' }));
    householdTransactionRepository.upsert(transaction({ memberUid: 'bob' }));
    householdTransactionRepository.deleteByMember('ana');
    expect(db.getAllSync('SELECT memberUid FROM household_transactions')).toEqual([{ memberUid: 'bob' }]);
  });
});

describe('householdOutboxRepository', () => {
  const at = (time: string) => jest.useFakeTimers({ now: new Date(time) });

  it('hands out the oldest first, in groups', () => {
    at('2026-12-26T10:00:02.000Z');
    householdOutboxRepository.add('late', 'save');
    jest.setSystemTime(new Date('2026-12-26T10:00:01.000Z'));
    householdOutboxRepository.add('b', 'withdraw');
    householdOutboxRepository.add('a', 'save');
    expect(householdOutboxRepository.getNext(2).map((e) => e.remoteId)).toEqual(['a', 'b']);
    expect(householdOutboxRepository.getNext(10).map((e) => e.remoteId)).toEqual(['a', 'b', 'late']);
    expect(householdOutboxRepository.count()).toBe(3);
  });

  it('keeps one entry per transaction, with the last action', () => {
    householdOutboxRepository.add('t1', 'save');
    householdOutboxRepository.add('t1', 'withdraw');
    expect(householdOutboxRepository.getNext(10)).toMatchObject([{ remoteId: 't1', action: 'withdraw' }]);
  });

  it.each([
    ['in the same millisecond', '2026-12-26T10:00:00.000Z'],
    ['after the clock was set back', '2026-12-25T10:00:00.000Z'],
    ['later', '2026-12-27T10:00:00.000Z'],
  ])('does not forget a change made while the first was being sent: %s', (_, second) => {
    at('2026-12-26T10:00:00.000Z');
    householdOutboxRepository.add('t1', 'save');
    householdOutboxRepository.add('t2', 'save');
    const sending = householdOutboxRepository.getNext(10);
    jest.setSystemTime(new Date(second));
    householdOutboxRepository.add('t1', 'save');
    householdOutboxRepository.remove(sending);
    expect(householdOutboxRepository.getNext(10).map((e) => e.remoteId)).toEqual(['t1']);
    householdOutboxRepository.remove(householdOutboxRepository.getNext(10));
    expect(householdOutboxRepository.count()).toBe(0);
  });
});

describe('syncCursorRepository', () => {
  it('keeps the exact time and the id, per member', () => {
    expect(syncCursorRepository.get('ana')).toBeNull();
    syncCursorRepository.set('ana', { serverTime: '2026-12-26T10:00:00.123456789Z', lastRemoteId: 't1' });
    syncCursorRepository.set('bob', { serverTime: '2026-01-01T00:00:00Z', lastRemoteId: 't2' });
    syncCursorRepository.set('ana', { serverTime: '2026-12-26T10:00:00.123456790Z', lastRemoteId: 't3' });
    expect(syncCursorRepository.get('ana')).toEqual({ serverTime: '2026-12-26T10:00:00.123456790Z', lastRemoteId: 't3' });
    syncCursorRepository.delete('ana');
    expect(syncCursorRepository.get('ana')).toBeNull();
    expect(syncCursorRepository.get('bob')).not.toBeNull();
  });
});
