/**
 * How the household actions report failures, and the order of their steps in the cloud. What they read and
 * write is tested against the Firestore emulator (tests/firestore, `npm run test:firestore`).
 */
import { getCount, getDoc, getDocs, setDoc, updateDoc, type Firestore } from 'firebase/firestore/lite';
import { createFirestoreActions } from '@/services/household/firestoreActions';

const mockSteps: string[][] = [];
const mockCommit = jest.fn();
jest.mock('firebase/firestore/lite', () => {
  class Timestamp {}
  const place = (...args: unknown[]) => args.filter((arg) => typeof arg === 'string').join('/');
  const nothing = () => undefined;
  return {
    Timestamp, collection: place, doc: place, setLogLevel: nothing, serverTimestamp: nothing, deleteField: nothing,
    where: nothing, limit: nothing, query: (from: string) => from,
    getCount: jest.fn(), getDoc: jest.fn(), getDocs: jest.fn(), setDoc: jest.fn(), updateDoc: jest.fn(),
    writeBatch: () => {
      const step: string[] = [];
      return {
        set: (ref: string) => step.push(`set ${ref}`),
        update: (ref: string) => step.push(`update ${ref}`),
        delete: (ref: string) => step.push(`delete ${ref}`),
        commit: () => {
          mockSteps.push(step);
          return mockCommit();
        },
      };
    },
  };
});

const actions = createFirestoreActions({} as Firestore, { uid: 'olga', email: 'olga@example.com' });
const REQUEST = { uid: 'ann', email: 'ann@example.com', displayName: 'Ann', publicKey: 'cd', createdAt: '' };
const KEY = { keyCheck: '1.check', ownerPublicKey: 'ab' };

/** What is in the cloud, as [place, content]. */
const cloudHas = (content: Record<string, [id: string, data: object][]>) =>
  jest.mocked(getDocs).mockImplementation((async (from: string) => ({
    docs: (content[from] ?? []).map(([id, data]) => ({ id, ref: `${from}/${id}`, data: () => data })),
  })) as never);

beforeEach(() => {
  jest.resetAllMocks();
  mockSteps.length = 0;
});

it.each([
  ['permission-denied', 'refused'],
  ['unavailable', 'offline'],
  ['not-found', 'failed'],
])('%s is reported as %s, by every action', async (code, reason) => {
  const failure = Object.assign(new Error('text'), { code });
  for (const call of [getCount, getDoc, getDocs, setDoc, updateDoc, mockCommit]) (call as jest.Mock).mockRejectedValue(failure);
  for (const action of [
    () => actions.createHousehold({ ...KEY, displayName: 'Olga', monthStartDay: 1 }),
    () => actions.getMyMembership(),
    () => actions.askToJoin({ displayName: 'Olga', publicKey: 'cd' }),
    () => actions.getMyRequest(),
    () => actions.withdrawMyRequest(),
    () => actions.leave(),
    () => actions.deleteMyData(),
    () => actions.getJoinRequests(),
    () => actions.approve(REQUEST, 'member', '1.key'),
    () => actions.decline('ann'),
    () => actions.setRole('ann', 'manager'),
    () => actions.remove('ann'),
    () => actions.countTransactions('ann'),
    () => actions.deleteTransactionsOf('ann'),
    () => actions.startKeyReset({ ...KEY, keyVersion: 2 }),
    () => actions.markAsEnded(),
    () => actions.removeEverythingShared(),
  ]) {
    await expect(action()).rejects.toMatchObject({ reason, message: 'text' });
  }
});

it('removes people at most ten at a time, and only then deletes what they shared', async () => {
  const people = Array.from({ length: 21 }, (_, i): [string, object] => [`p${i}`, { status: 'active' }]);
  cloudHas({
    members: [['olga', { status: 'active' }], ['left', { status: 'left' }], ...people],
    'entries/p20/transactions': [['t1', {}]],
    'entries/left/transactions': [['t2', {}]],
    join_requests: [['zoe', {}]],
    categories: [['c1', {}]],
  });
  await actions.removeEverythingShared();
  const removed = mockSteps.slice(0, 3).map((step) => step.filter((line) => line.startsWith('update')).length);
  expect(removed).toEqual([10, 10, 1]);
  expect(mockSteps.slice(3)).toEqual([
    ['delete join_requests/zoe'], ['delete entries/left/transactions/t2'], ['delete entries/p20/transactions/t1'], ['delete categories/c1'],
  ]);
});

it('stops when a step fails, and does the rest the next time', async () => {
  cloudHas({ members: [['ann', { status: 'active' }]], 'entries/ann/transactions': [['t1', {}]] });
  mockCommit.mockRejectedValueOnce(Object.assign(new Error('text'), { code: 'unavailable' }));
  await expect(actions.removeEverythingShared()).rejects.toMatchObject({ reason: 'offline' });
  expect(mockSteps).toEqual([['update members/ann', 'delete join_requests/ann']]);
  await actions.removeEverythingShared();
  expect(mockSteps.at(-1)).toEqual(['delete entries/ann/transactions/t1']);
});

it('does not tell the other phones before the transactions are gone', async () => {
  cloudHas({ 'entries/left/transactions': [['t1', {}]] });
  mockCommit.mockRejectedValueOnce(new Error('text'));
  await expect(actions.deleteTransactionsOf('left')).rejects.toMatchObject({ reason: 'failed' });
  expect(updateDoc).not.toHaveBeenCalled();
  await actions.deleteTransactionsOf('left');
  expect(updateDoc).toHaveBeenCalledTimes(1);
});

it('marks the account as deleted before it deletes the transactions', async () => {
  cloudHas({ 'entries/olga/transactions': [['t1', {}]] });
  jest.mocked(getDoc).mockResolvedValue({ exists: () => true } as never);
  jest.mocked(updateDoc).mockRejectedValueOnce(new Error('text'));
  await expect(actions.deleteMyData()).rejects.toMatchObject({ reason: 'failed' });
  expect(mockSteps).toEqual([['delete join_requests/olga']]);
  await actions.deleteMyData();
  expect(mockSteps.at(-1)).toEqual(['delete entries/olga/transactions/t1']);
});
