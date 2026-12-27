/**
 * The real SyncTransport and HouseholdActions against the Firestore emulator with our security rules: `npm run test:firestore`.
 * The emulator runs on this machine only, with a "demo-" project that cannot reach a real one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getFirestore, terminate, Timestamp, writeBatch, type Firestore } from 'firebase/firestore/lite';
import { createFirestoreActions } from '@/services/household/firestoreActions';
import { createFirestoreTransport } from '@/services/household/firestoreTransport';
import type { CloudSeed } from '../support/memoryTransport';
import { testActions } from '../services/household/actionsContract';
import { testTransport } from '../services/household/transportContract';

const PROJECT = 'demo-transport';
const HOST = '127.0.0.1';
const PORT = 8080;
const EMULATOR = `http://${HOST}:${PORT}/emulator/v1/projects/${PROJECT}`;

const connections = new Map<string | null, Firestore>();

/** The emulator accepts the token "owner" as an administrator, whom the rules do not apply to. */
const connect = (name: string, token?: Parameters<typeof connectFirestoreEmulator>[3]): Firestore => {
  const known = connections.get(name);
  if (known) return known;
  const db = getFirestore(initializeApp({ projectId: PROJECT, apiKey: 'demo' }, name));
  connectFirestoreEmulator(db, HOST, PORT, token);
  connections.set(name, db);
  return db;
};

const time = (text: string) => new Timestamp(Date.parse(`${text.slice(0, 19)}Z`) / 1000, Number(text.slice(20, 29)));
const without = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));

const setUp = async ({ household, status, members, categories, transactions = {} }: CloudSeed) => {
  const cleared = await fetch(`${EMULATOR}/databases/(default)/documents`, { method: 'DELETE' });
  expect(cleared.ok).toBe(true);
  const db = connect('admin', { mockUserToken: 'owner' });
  const batch = writeBatch(db);
  if (household) batch.set(doc(db, 'household/settings'), { ...household, updatedAt: Timestamp.now() });
  if (status) batch.set(doc(db, 'household/status'), without({ keyVersion: status.keyVersion, endedAt: status.endedAt && time(status.endedAt) }));
  members.forEach(({ uid, updatedAt, deletionsClearedBefore: cleared, transactionsDeletedAt: gone, ...rest }) =>
    batch.set(doc(db, 'members', uid), without({
      ...rest, updatedAt: time(updatedAt), deletionsClearedBefore: cleared && time(cleared), transactionsDeletedAt: gone && time(gone),
    }))
  );
  categories.forEach((c) => batch.set(doc(db, 'categories', c.remoteId), { encryptedData: c.encryptedData, updatedAt: time(c.updatedAt) }));
  Object.entries(transactions).forEach(([uid, list]) =>
    list.forEach(({ remoteId, encryptedData, serverTime }) =>
      batch.set(doc(db, 'entries', uid, 'transactions', remoteId), {
        encryptedData: encryptedData ?? '', deleted: encryptedData === null, updatedAt: time(serverTime),
      })
    )
  );
  await batch.commit();
};

it('reports a missing connection as offline', async () => {
  const db = getFirestore(initializeApp({ projectId: PROJECT, apiKey: 'demo' }, 'offline'));
  connectFirestoreEmulator(db, HOST, 9); // nothing answers there
  await expect(createFirestoreTransport(db, 'ann').getHousehold()).rejects.toMatchObject({ reason: 'offline' });
});

beforeAll(async () => {
  const rules = fs.readFileSync(path.join(__dirname, '../../firebase/firestore.rules'), 'utf8');
  const loaded = await fetch(`${EMULATOR}:securityRules`, {
    method: 'PUT',
    body: JSON.stringify({ rules: { files: [{ name: 'security.rules', content: rules }] } }),
  });
  expect(loaded.ok).toBe(true);
});
afterAll(() => Promise.all([...connections.values()].map((db) => terminate(db))));

const cloud = {
  setUp,
  as: (uid: string | null) => {
    const db = uid
      ? connect(uid, { mockUserToken: { sub: uid, email: `${uid}@example.com`, email_verified: true } })
      : connect('not signed in');
    const me = uid ?? 'ann';
    return { ...createFirestoreTransport(db, me), ...createFirestoreActions(db, { uid: me, email: `${me}@example.com` }) };
  },
};
testTransport(cloud);
testActions(cloud);
