/**
 * Signing in, and the database for the person who is signed in, against the local sign-in and Firestore
 * emulators: `npm run test:firestore`. The app has no way to reach them, so only this file does it.
 */
import { getApps, deleteApp } from 'firebase/app';
import { connect } from '@/services/household/connection';
import { secureStore } from '../support/secureStore';

jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock);
jest.mock('firebase/auth', () => {
  const real = jest.requireActual('firebase/auth');
  return {
    ...real,
    initializeAuth: (...args: unknown[]) => {
      const auth = real.initializeAuth(...args);
      real.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      return auth;
    },
  };
});
jest.mock('firebase/firestore/lite', () => {
  const real = jest.requireActual('firebase/firestore/lite');
  const known = new Set();
  return {
    ...real,
    getFirestore: (app: unknown) => {
      const db = real.getFirestore(app);
      if (!known.has(db)) real.connectFirestoreEmulator(db, '127.0.0.1', 8080);
      known.add(db);
      return db;
    },
  };
});

/** The project the emulators are started with (scripts/test-firestore.js): the sign-in emulator knows no other. */
const PROJECT = { projectId: 'demo-household', apiKey: 'demo', appId: '1:1:web:a' };
const ACCOUNTS = `http://127.0.0.1:9099/emulator/v1/projects/${PROJECT.projectId}`;
const EMAIL = 'ann@example.com';
const PASSWORD = 'a made-up password';


const DOCUMENTS = `http://127.0.0.1:8080/emulator/v1/projects/${PROJECT.projectId}/databases/(default)/documents`;
/** What the person does in their inbox. */
const clickTheLink = async () => {
  const { oobCodes } = (await (await fetch(`${ACCOUNTS}/oobCodes`)).json()) as { oobCodes: { requestType: string; oobLink: string }[] };
  const link = oobCodes.filter((code) => code.requestType === 'VERIFY_EMAIL').at(-1)!.oobLink;
  expect((await fetch(link)).ok).toBe(true);
};
/** Opening another project drops this one from memory, so afterwards only the secure storage knows who is signed in. */
const reopen = async () => {
  await connect({ ...PROJECT, appId: '1:2:web:b' });
  return connect(PROJECT);
};

beforeEach(async () => {
  secureStore.clear();
  for (const all of [`${ACCOUNTS}/accounts`, DOCUMENTS]) expect((await fetch(all, { method: 'DELETE' })).ok).toBe(true);
});
afterAll(() => Promise.all(getApps().map((app) => deleteApp(app))));

it('from a new account to a request that the rules accept', async () => {
  const connection = await reopen();
  expect(connection.person()).toBeNull();
  await connection.signUp('olga@example.com', PASSWORD);
  await connection.cloud().createHousehold({ displayName: 'Olga', monthStartDay: 1, keyCheck: '1.check', ownerPublicKey: 'ab' });
  await connection.signOut();

  await connection.signUp(EMAIL, PASSWORD);
  expect(connection.person()).toEqual({ uid: expect.any(String), email: EMAIL, emailVerified: false });
  expect(await connection.isEmailConfirmed()).toBe(false);
  const ask = () => connection.cloud().askToJoin({ displayName: 'Ann', publicKey: 'cd' });
  await expect(ask()).rejects.toMatchObject({ reason: 'refused' });

  await clickTheLink();
  expect(await connection.isEmailConfirmed()).toBe(true);
  await ask();
  expect(await connection.cloud().getMyRequest()).toMatchObject({ displayName: 'Ann', email: EMAIL });
});

it('is still signed in after the app was closed, until signing out', async () => {
  await (await reopen()).signUp(EMAIL, PASSWORD);
  expect([...secureStore.keys()]).toEqual(['household_session']);
  const later = await reopen();
  expect(later.person()?.email).toBe(EMAIL);
  await later.signOut();
  expect(later.person()).toBeNull();
  expect(() => later.cloud()).toThrow(expect.objectContaining({ reason: 'signed-out' }));
  expect((await reopen()).person()).toBeNull();
});

it('names what went wrong', async () => {
  const connection = await reopen();
  await expect(connection.sendConfirmationEmail()).rejects.toMatchObject({ reason: 'signed-out' });
  await expect(connection.signIn(EMAIL, PASSWORD)).rejects.toMatchObject({ reason: 'wrong-password' });
  await expect(connection.signUp('not an address', PASSWORD)).rejects.toMatchObject({ reason: 'bad-email' });
  await expect(connection.signUp(EMAIL, '123')).rejects.toMatchObject({ reason: 'weak-password' });
  await connection.signUp(EMAIL, PASSWORD);
  await expect(connection.signUp(EMAIL, PASSWORD)).rejects.toMatchObject({ reason: 'email-taken' });
  await expect(connection.signIn(EMAIL, 'another one')).rejects.toMatchObject({ reason: 'wrong-password' });
  await connection.sendPasswordReset(EMAIL);
});

it('deletes the account after the password was entered again', async () => {
  const connection = await reopen();
  await connection.signUp(EMAIL, PASSWORD);
  await expect(connection.confirmPassword('another one')).rejects.toMatchObject({ reason: 'wrong-password' });
  await connection.confirmPassword(PASSWORD);
  await connection.deleteAccount();
  expect(connection.person()).toBeNull();
  expect(secureStore.size).toBe(0);
  await expect(connection.signIn(EMAIL, PASSWORD)).rejects.toMatchObject({ reason: 'wrong-password' });
});

it('gives the same connection for the same project, and another one for another', async () => {
  const first = await connect(PROJECT);
  expect(await connect({ ...PROJECT })).toBe(first);
  expect(await connect({ ...PROJECT, appId: '1:2:web:b' })).not.toBe(first);
});
