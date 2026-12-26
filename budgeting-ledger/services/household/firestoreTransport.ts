import {
  collection, doc, documentId, getDocs, limit as atMost, orderBy, query, serverTimestamp, startAfter, writeBatch,
  type Firestore, type QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import { attempt, fromText, optionalText, readOne, toText } from './firestoreHelpers';
import {
  MAX_BATCH, type CloudCategory, type CloudMember, type CloudTransaction, type SyncTransport,
} from './syncTransport';

/**
 * The household's Firestore for the person who is signed in on `db`. Loading this file loads Firebase, so a
 * screen must only reach it with `import()` (tests/structure.test.ts checks it).
 */
export const createFirestoreTransport = (db: Firestore, myUid: string): SyncTransport => {
  const readAll = async <T>(name: string, read: (d: QueryDocumentSnapshot) => T): Promise<T[]> =>
    (await getDocs(collection(db, name))).docs.map(read);

  return {
    getHousehold: () =>
      attempt(async () => {
        const { ownerUid, ownerPublicKey, monthStartDay, keyVersion, keyCheck } = await readOne(db, 'household', 'settings');
        return { ownerUid, ownerPublicKey, monthStartDay, keyVersion, keyCheck };
      }),

    getHouseholdStatus: () =>
      attempt(async () => {
        const { keyVersion, endedAt } = await readOne(db, 'household', 'status');
        return { keyVersion, endedAt: optionalText(endedAt) };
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
            deletionsClearedBefore: optionalText(m.deletionsClearedBefore),
            transactionsDeletedAt: optionalText(m.transactionsDeletedAt),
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
