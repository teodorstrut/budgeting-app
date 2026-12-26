/**
 * How the Firestore connection reports failures. What it reads and writes is tested against the Firestore
 * emulator (tests/firestore, `npm run test:firestore`).
 */
import { getDoc, getDocs, setLogLevel, type Firestore } from 'firebase/firestore/lite';
import { createFirestoreTransport } from '@/services/household/firestoreTransport';

const mockCommit = jest.fn();
jest.mock('firebase/firestore/lite', () => {
  class Timestamp {}
  const part = (...args: unknown[]) => args;
  return {
    Timestamp, collection: part, doc: part, documentId: part, limit: part, orderBy: part, query: part, startAfter: part,
    serverTimestamp: part, getDoc: jest.fn(), getDocs: jest.fn(), setLogLevel: jest.fn(),
    writeBatch: () => ({ set: jest.fn(), commit: mockCommit }),
  };
});

const silencedOnLoad = jest.mocked(setLogLevel).mock.calls.flat();
const transport = createFirestoreTransport({} as Firestore, 'ann');
const failure = (code: string | undefined, message = 'text') => Object.assign(new Error(message), { code });

it('keeps Firebase from writing keys and ids to the log', () => {
  expect(silencedOnLoad).toEqual(['silent']);
});

it.each([
  ['permission-denied', 'text', 'refused'],
  ['unauthenticated', 'text', 'refused'],
  ['unavailable', 'text', 'offline'],
  ['unknown', 'Request failed with error: fetch failed', 'offline'],
  ['unknown', 'TypeError: Network request failed', 'offline'],
  [undefined, 'Failed to fetch', 'offline'],
  ['unknown', 'something else', 'failed'],
  ['resource-exhausted', 'text', 'failed'],
])('%s "%s" is reported as %s, by every call', async (code, message, reason) => {
  jest.mocked(getDoc).mockRejectedValue(failure(code, message));
  jest.mocked(getDocs).mockRejectedValue(failure(code, message));
  mockCommit.mockRejectedValue(failure(code, message));
  for (const call of [
    () => transport.getHousehold(),
    () => transport.getHouseholdStatus(),
    () => transport.getMembers(),
    () => transport.getCategories(),
    () => transport.getTransactions('bob', null, 5),
    () => transport.sendTransactions([{ remoteId: 't', encryptedData: 'x' }]),
  ]) {
    await expect(call()).rejects.toMatchObject({ reason, message });
  }
});

it('a household document that is missing is a failure, not an empty household', async () => {
  jest.mocked(getDoc).mockResolvedValue({ data: () => undefined } as never);
  await expect(transport.getHousehold()).rejects.toMatchObject({ reason: 'failed', message: 'household/settings is missing' });
});

it('a wrong limit is a mistake in the app and not disguised as a failure', async () => {
  await expect(transport.getTransactions('bob', null, 0)).rejects.toThrow(RangeError);
});
