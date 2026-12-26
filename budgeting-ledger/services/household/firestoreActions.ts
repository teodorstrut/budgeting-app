import {
  collection, deleteField, doc, getCount, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
  type DocumentData, type DocumentReference, type Firestore,
} from 'firebase/firestore/lite';
import { attempt, toText } from './firestoreHelpers';
import { MAX_PEOPLE_AT_ONCE, type HouseholdActions, type JoinRequest } from './householdActions';
import { MAX_BATCH } from './syncTransport';

const toRequest = (uid: string, r: DocumentData): JoinRequest => ({
  uid, email: r.email, displayName: r.displayName, publicKey: r.publicKey, createdAt: toText(r.createdAt),
});

/**
 * The household's Firestore for the person who is signed in on `db`. Like firestoreTransport.ts this loads
 * Firebase, so a screen must only reach it with `import()`.
 */
export const createFirestoreActions = (db: Firestore, me: { uid: string; email: string }): HouseholdActions => {
  const settings = doc(db, 'household', 'settings');
  const status = doc(db, 'household', 'status');
  const member = (uid: string) => doc(db, 'members', uid);
  const request = (uid: string) => doc(db, 'join_requests', uid);
  const transactions = (uid: string) => collection(db, 'entries', uid, 'transactions');
  const now = () => ({ updatedAt: serverTimestamp() });

  /** Nobody keeps a key, or an open request, after they are out. */
  const takeOut = (uids: string[], newStatus: 'left' | 'removed'): Promise<void> => {
    const batch = writeBatch(db);
    for (const uid of uids) {
      batch.update(member(uid), { status: newStatus, encryptedKey: deleteField(), ...now() });
      batch.delete(request(uid));
    }
    return batch.commit();
  };
  const deleteAll = async (documents: DocumentReference[]): Promise<void> => {
    for (let i = 0; i < documents.length; i += MAX_BATCH) {
      const batch = writeBatch(db);
      documents.slice(i, i + MAX_BATCH).forEach((document) => batch.delete(document));
      await batch.commit();
    }
  };
  const deleteCollection = async (name: string): Promise<void> =>
    deleteAll((await getDocs(collection(db, name))).docs.map((found) => found.ref));
  /** One page after the other, so that years of transactions are never all in memory. */
  const deleteTransactions = async (uid: string): Promise<void> => {
    for (;;) {
      const { docs } = await getDocs(query(transactions(uid), limit(MAX_BATCH)));
      await deleteAll(docs.map((found) => found.ref));
      if (docs.length < MAX_BATCH) return;
    }
  };

  return {
    createHousehold: ({ displayName, monthStartDay, keyCheck, ownerPublicKey }) =>
      attempt(async () => {
        const batch = writeBatch(db);
        batch.set(settings, { ownerUid: me.uid, monthStartDay, keyVersion: 1, keyCheck, ownerPublicKey, ...now() });
        batch.set(status, { keyVersion: 1 });
        batch.set(member(me.uid), { email: me.email, displayName, role: 'owner', status: 'active', ...now() });
        await batch.commit();
      }),

    getMyMembership: () =>
      attempt(async () => {
        const mine = (await getDoc(member(me.uid))).data();
        return mine ? { role: mine.role, status: mine.status, encryptedKey: mine.encryptedKey ?? null } : null;
      }),

    askToJoin: ({ displayName, publicKey }) =>
      attempt(() => setDoc(request(me.uid), { email: me.email, displayName, publicKey, createdAt: serverTimestamp() })),

    getMyRequest: () =>
      attempt(async () => {
        const mine = (await getDoc(request(me.uid))).data();
        return mine ? toRequest(me.uid, mine) : null;
      }),

    withdrawMyRequest: () => attempt(() => deleteAll([request(me.uid)])),

    leave: () => attempt(() => takeOut([me.uid], 'left')),

    deleteMyData: () =>
      attempt(async () => {
        await deleteAll([request(me.uid)]);
        // Somebody who was never approved has nothing else.
        if (!(await getDoc(member(me.uid))).exists()) return;
        await updateDoc(member(me.uid), {
          status: 'deleted', email: deleteField(), displayName: deleteField(), encryptedKey: deleteField(),
          deletionsClearedBefore: deleteField(), ...now(),
        });
        await deleteTransactions(me.uid);
      }),

    getJoinRequests: () =>
      attempt(async () =>
        (await getDocs(collection(db, 'join_requests'))).docs
          .map((found) => toRequest(found.id, found.data()))
          .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      ),

    approve: ({ uid, email, displayName }, role, encryptedKey) =>
      attempt(async () => {
        const batch = writeBatch(db);
        // Merged: somebody who comes back, or has a new phone, keeps the notes about deleted transactions.
        batch.set(member(uid), { email, displayName, role, status: 'active', encryptedKey, ...now() }, { merge: true });
        batch.delete(request(uid));
        await batch.commit();
      }),

    decline: (uid) => attempt(() => deleteAll([request(uid)])),

    setRole: (uid, role) => attempt(() => updateDoc(member(uid), { role, ...now() })),

    remove: (uid) => attempt(() => takeOut([uid], 'removed')),

    countTransactions: (uid) =>
      attempt(async () => (await getCount(query(transactions(uid), where('deleted', '==', false)))).data().count),

    deleteTransactionsOf: (uid) =>
      attempt(async () => {
        await deleteTransactions(uid);
        // Last, because other phones drop their copies when they see it.
        await updateDoc(member(uid), { transactionsDeletedAt: serverTimestamp(), ...now() });
      }),

    startKeyReset: ({ keyVersion, keyCheck, ownerPublicKey }) =>
      attempt(async () => {
        const batch = writeBatch(db);
        batch.update(settings, { keyVersion, keyCheck, ownerPublicKey, ...now() });
        batch.update(status, { keyVersion });
        await batch.commit();
      }),

    markAsEnded: () => attempt(() => updateDoc(status, { endedAt: serverTimestamp() })),

    removeEverythingShared: () =>
      attempt(async () => {
        const everybody = (await getDocs(collection(db, 'members'))).docs;
        // People first: the rules protect the transactions of somebody who is still a member.
        const active = everybody.filter((m) => m.id !== me.uid && m.data().status === 'active').map((m) => m.id);
        for (let i = 0; i < active.length; i += MAX_PEOPLE_AT_ONCE) {
          await takeOut(active.slice(i, i + MAX_PEOPLE_AT_ONCE), 'removed');
        }
        await deleteCollection('join_requests');
        for (const { id } of everybody) await deleteTransactions(id);
        await deleteCollection('categories');
      }),
  };
};
