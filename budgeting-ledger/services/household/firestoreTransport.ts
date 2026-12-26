import {
  collection, doc, documentId, getDoc, getDocs, limit as atMost, orderBy, query, serverTimestamp, setLogLevel, startAfter, Timestamp, writeBatch,
  type DocumentData, type Firestore, type QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import {
  MAX_BATCH, TransportError, type CloudCategory, type CloudMember, type CloudTransaction, type SyncTransport,
} from './syncTransport';

// Firebase would write every refused request, with the project's key and ids, to the log of the phone.
setLogLevel('silent');

/** All nine digits after the second. `Timestamp.toDate()` would cut them to three. */
const toText = ({ seconds, nanoseconds }: Timestamp): string =>
  `${new Date(seconds * 1000).toISOString().slice(0, 19)}.${String(nanoseconds).padStart(9, '0')}Z`;

const fromText = (time: string): Timestamp =>
  new Timestamp(Date.parse(`${time.slice(0, 19)}Z`) / 1000, Number(time.slice(20, 29)));

const optional = (time: Timestamp | undefined): string | null => (time ? toText(time) : null);

const toTransportError = (error: unknown): Error => {
  if (error instanceof TransportError || error instanceof RangeError) return error;
  const { code, message } = error as { code?: string; message: string };
  if (code === 'permission-denied' || code === 'unauthenticated') return new TransportError('refused', message);
  // Without a connection Firestore lite says "unknown", with the text of the failed request (Phase 2).
  const noConnection = code === 'unavailable' || /fetch failed|failed to fetch|network request failed/i.test(message);
  return new TransportError(noConnection ? 'offline' : 'failed', message);
};

const attempt = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw toTransportError(error);
  }
};

/**
 * The household's Firestore for the person who is signed in on `db`. Loading this file loads Firebase, so a
 * screen must only reach it with `import()` (tests/structure.test.ts checks it).
 */
export const createFirestoreTransport = (db: Firestore, myUid: string): SyncTransport => {
  const readOne = async (...path: [string, string]): Promise<DocumentData> => {
    const data = (await getDoc(doc(db, ...path))).data();
    if (!data) throw new TransportError('failed', `${path.join('/')} is missing`);
    return data;
  };
  const readAll = async <T>(name: string, read: (d: QueryDocumentSnapshot) => T): Promise<T[]> =>
    (await getDocs(collection(db, name))).docs.map(read);

  return {
    getHousehold: () =>
      attempt(async () => {
        const { ownerUid, ownerPublicKey, monthStartDay, keyVersion, keyCheck } = await readOne('household', 'settings');
        return { ownerUid, ownerPublicKey, monthStartDay, keyVersion, keyCheck };
      }),

    getHouseholdStatus: () =>
      attempt(async () => {
        const { keyVersion, endedAt } = await readOne('household', 'status');
        return { keyVersion, endedAt: optional(endedAt) };
      }),

    getMembers: () =>
      attempt(() =>
        readAll('members', (snapshot): CloudMember => {
          const m = snapshot.data();
          return {
            uid: snapshot.id,
            email: m.email ?? null,
            displayName: m.displayName ?? null,
            role: m.role,
            status: m.status,
            updatedAt: toText(m.updatedAt),
            deletionsClearedBefore: optional(m.deletionsClearedBefore),
            transactionsDeletedAt: optional(m.transactionsDeletedAt),
          };
        })
      ),

    getCategories: () =>
      attempt(() =>
        readAll('categories', (snapshot): CloudCategory => {
          const { encryptedData, updatedAt } = snapshot.data();
          return { remoteId: snapshot.id, encryptedData, updatedAt: toText(updatedAt) };
        })
      ),

    getTransactions: (memberUid, after, limit) =>
      attempt(async () => {
        if (limit < 1 || limit > MAX_BATCH) throw new RangeError(`limit: ${limit}`);
        // Up to 500 have the same time, so the id decides as well: in the order and in the bookmark.
        const { docs } = await getDocs(
          query(
            collection(db, 'entries', memberUid, 'transactions'),
            orderBy('updatedAt'),
            orderBy(documentId()),
            ...(after ? [startAfter(fromText(after.serverTime), after.lastRemoteId)] : []),
            atMost(limit)
          )
        );
        return docs.map((snapshot): CloudTransaction => {
          const { encryptedData, deleted, updatedAt } = snapshot.data();
          return { remoteId: snapshot.id, encryptedData: deleted ? null : encryptedData, serverTime: toText(updatedAt) };
        });
      }),

    sendTransactions: (changes) =>
      attempt(async () => {
        if (changes.length > MAX_BATCH) throw new RangeError(`${changes.length} transactions`);
        if (changes.length === 0) return;
        const batch = writeBatch(db);
        for (const { remoteId, encryptedData } of changes) {
          batch.set(doc(db, 'entries', myUid, 'transactions', remoteId), {
            encryptedData: encryptedData ?? '',
            deleted: encryptedData === null,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }),
  };
};
