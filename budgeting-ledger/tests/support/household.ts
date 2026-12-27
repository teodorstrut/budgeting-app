/**
 * A household's Firebase project in memory, for tests of the flows and screens: accounts with passwords and
 * emails, and the cloud of memoryTransport.ts behind them. In a test file:
 *
 *   jest.mock('@/services/household/connection', () => require('@/tests/support/household').connectionMock);
 *   jest.mock('@/services/household/setupCheck', () => require('@/tests/support/household').setupCheckMock);
 *   jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock);
 *   jest.mock('expo-crypto', () => require('@/tests/support/householdCrypto').expoCryptoMock());
 *   jest.mock('@noble/hashes/scrypt.js', () => require('@/tests/support/householdCrypto').scryptInOneGo());
 *   beforeEach(() => resetHousehold());
 *
 * A person's id is the part of the email before the "@", as in MemoryCloud. connection.emulator.ts checks the
 * real connection.
 */
import { householdMemberRepository } from '@/database/repositories/householdMemberRepository';
import { householdRepository } from '@/database/repositories/householdRepository';
import type { HouseholdConnection } from '@/services/household/connection';
import type { ProjectSettings } from '@/services/household/projectSettings';
import type { ProjectCheck } from '@/services/household/setupCheck';
import { householdChanges } from '@/services/household/changes';
import { SignInError } from '@/services/household/signInError';
import { encryptHouseholdKey, keysFromWords, makeKeyCheck, makeKeyPair, type OwnerKeys } from '@/services/household/keys';
import { MemoryCloud } from './memoryTransport';
import { secureStore } from './secureStore';

export const PROJECT: ProjectSettings = {
  projectId: 'my-budget-1a2b3', apiKey: `AIza${'x'.repeat(35)}`, appId: '1:123456789012:web:0123456789abcdef012345',
};
export const PASSWORD = 'a made-up password';
export const READY: ProjectCheck = { project: 'ok', signIn: 'ok', database: 'ok', rules: 'ok' };

export const project = {
  cloud: new MemoryCloud(),
  accounts: new Map<string, { password: string; confirmed: boolean }>(),
  /** Who is signed in on this phone. */
  signedIn: null as string | null,
  check: READY,
  emails: [] as string[],
};

/** An empty project, and nobody signed in. */
export const resetHousehold = (): void => {
  Object.assign(project, { cloud: new MemoryCloud(), signedIn: null, check: READY, emails: [] });
  project.accounts.clear();
  secureStore.clear();
  householdChanges.notify();
};

const uidOf = (email: string) => email.split('@')[0];
const need = <T>(value: T | null | undefined, reason: ConstructorParameters<typeof SignInError>[0]): T => {
  if (value === null || value === undefined || value === false) throw new SignInError(reason, reason);
  return value;
};
const online = () => need(!project.cloud.offline, 'offline');
const me = () => need(project.signedIn, 'signed-out');

const connection: HouseholdConnection = {
  person: () =>
    project.signedIn
      ? { uid: uidOf(project.signedIn), email: project.signedIn, emailVerified: project.accounts.get(project.signedIn)!.confirmed }
      : null,
  signUp: async (email, password) => {
    online();
    need(!project.accounts.has(email), 'email-taken');
    project.accounts.set(email, { password, confirmed: false });
    project.signedIn = email;
    project.emails.push(`confirm ${email}`);
  },
  signIn: async (email, password) => {
    online();
    need(project.accounts.get(email)?.password === password, 'wrong-password');
    project.signedIn = email;
  },
  signOut: async () => void (project.signedIn = null),
  sendConfirmationEmail: async () => {
    online();
    project.emails.push(`confirm ${me()}`);
  },
  isEmailConfirmed: async () => {
    online();
    return project.accounts.get(me())!.confirmed;
  },
  sendPasswordReset: async (email) => {
    online();
    project.emails.push(`password ${email}`);
  },
  confirmPassword: async (password) => {
    online();
    need(project.accounts.get(me())!.password === password, 'wrong-password');
  },
  deleteAccount: async () => {
    online();
    project.accounts.delete(me());
    project.signedIn = null;
  },
  cloud: () => project.cloud.as(uidOf(me())),
};

export const connectionMock = { connect: async () => connection };
export const setupCheckMock = {
  checkProject: jest.fn(async () => {
    online();
    return project.check;
  }),
};

/** What the person does in their inbox. */
export const confirmAddress = (email: string): void => void (project.accounts.get(email)!.confirmed = true);
/** An account whose address is confirmed. */
export const addAccount = (email: string): void => void project.accounts.set(email, { password: PASSWORD, confirmed: true });

export const WORDS = 'tiger lamp orbit melon canyon river';
let known: OwnerKeys | undefined;
/** The keys of the test household. Calculated once per test file. */
export const householdKeys = async (): Promise<OwnerKeys> => (known ??= await keysFromWords(WORDS, PROJECT.projectId));

const NAMES: Record<string, string> = { olga: 'Olga', ann: 'Ann', sam: 'Sam', bob: 'Bob' };
export const as = (uid: string) => project.cloud.as(uid);

/** Somebody asks to join. Gives the key pair of their phone. */
export const ask = async (uid: string) => {
  const pair = makeKeyPair();
  await as(uid).askToJoin({ displayName: NAMES[uid], publicKey: pair.publicKey });
  return pair;
};
export const joinAs = async (uid: string, role: 'member' | 'manager' = 'member'): Promise<void> => {
  await ask(uid);
  const { householdKey, owner } = await householdKeys();
  const request = (await as('olga').getJoinRequests()).find((r) => r.uid === uid)!;
  await as('olga').approve(request, role, encryptHouseholdKey(householdKey, uid, owner.secretKey, request.publicKey));
};
/** Olga's household, with these other people. */
export const createCloudHousehold = async (...others: string[]): Promise<void> => {
  const { householdKey, owner } = await householdKeys();
  await as('olga').createHousehold({ displayName: 'Olga', monthStartDay: 1, keyCheck: makeKeyCheck(householdKey), ownerPublicKey: owner.publicKey });
  for (const uid of others) await joinAs(uid);
};
/** This phone belongs to that person of the household, signed in and with the key. */
export const onPhoneOf = async (uid: string): Promise<void> => {
  const { householdKey, owner } = await householdKeys();
  const email = `${uid}@example.com`;
  const members = await as('olga').getMembers();
  addAccount(email);
  project.signedIn = email;
  secureStore.set('household_key', householdKey);
  secureStore.set('household_session', 'signed in');
  if (uid === 'olga') secureStore.set('household_words', WORDS);
  householdRepository.save({
    ...PROJECT, ownerUid: 'olga', ownerPublicKey: owner.publicKey, myUid: uid, myEmail: email, myName: NAMES[uid],
    myRole: members.find((m) => m.uid === uid)!.role, keyVersion: 1, status: 'connected',
  });
  householdMemberRepository.replaceAll(members);
  householdChanges.setRequests(0);
};
