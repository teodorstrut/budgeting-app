/** Joining a household: the invite, the account, waiting, and every answer the owner can give. */
import React from 'react';
import { screen } from '@testing-library/react-native';
import HouseholdHome from '@/app/household/index';
import Join from '@/app/join';
import db from '@/database/connection';
import { householdMemberRepository } from '@/database/repositories/householdMemberRepository';
import { householdRepository } from '@/database/repositories/householdRepository';
import { findInviteValues, makeInvite } from '@/services/household/invite';
import { checkCode, encryptHouseholdKey, keysFromWords, makeKeyCheck, makeKeyPair, type OwnerKeys } from '@/services/household/keys';
import { setupProgress } from '@/services/household/setupProgress';
import { freshDb } from '../support/db';
import { addAccount, confirmAddress, PASSWORD, project, PROJECT, resetHousehold } from '../support/household';
import { resetRouter, router, setSearchParams } from '../support/router';
import { open, press, read, seen, type } from '../support/screenActions';
import { secureStore } from '../support/secureStore';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock);
jest.mock('expo-crypto', () => require('@/tests/support/householdCrypto').expoCryptoMock());
jest.mock('@noble/hashes/scrypt.js', () => require('@/tests/support/householdCrypto').scryptInOneGo());
jest.mock('@/services/household/connection', () => require('@/tests/support/household').connectionMock);
jest.mock('@/services/household/setupCheck', () => require('@/tests/support/household').setupCheckMock);

const WORDS = 'tiger lamp orbit melon canyon river';
const OLGA = 'olga@example.com';
const ANN = 'ann@example.com';
let keys: OwnerKeys;
const invite = () => makeInvite({ project: PROJECT, ownerPublicKey: keys.owner.publicKey });

/** The app is opened again. */
const openHome = () => open(<HouseholdHome />);
const openJoin = async (link: string | null) => {
  setSearchParams(link ? findInviteValues(link)! : {});
  await open(<Join />);
};
/** Ann has asked, and the waiting screen is open. */
const askAsAnn = async () => {
  addAccount(ANN);
  setupProgress.start({ as: 'member', step: 'account', project: PROJECT, ownerPublicKey: keys.owner.publicKey, name: 'Ann', email: ANN });
  await openHome();
  await press('account-switch');
  await type('account-password', PASSWORD);
  await press('account-submit');
  await seen('waiting-waiting');
};
const olga = () => project.cloud.as('olga');
const approveAnn = async (with_ = keys) => {
  const [request] = await olga().getJoinRequests();
  await olga().approve(request, 'member', encryptHouseholdKey(with_.householdKey, request.uid, with_.owner.secretKey, request.publicKey));
};

beforeAll(async () => {
  keys = await keysFromWords(WORDS, PROJECT.projectId);
});
beforeEach(async () => {
  freshDb();
  resetRouter();
  resetHousehold();
  await olga().createHousehold({ displayName: 'Olga', monthStartDay: 1, keyCheck: makeKeyCheck(keys.householdKey), ownerPublicKey: keys.owner.publicKey });
});

it('from the link to the household, with the app closed after every step', async () => {
  await openJoin(invite());
  expect(screen.getByText(`Household on project ${PROJECT.projectId}`)).toBeTruthy();
  await press('join-start');
  expect(router.replace).toHaveBeenCalledWith('/household');

  await openHome();
  await type('account-name', 'Ann');
  await type('account-email', ANN);
  await type('account-password', PASSWORD);
  await press('account-submit');
  await seen('verify-check');
  await openHome();
  confirmAddress(ANN);
  await press('verify-check');
  await seen('waiting-waiting');

  // Both sides calculate the same code.
  const [request] = await olga().getJoinRequests();
  expect(request).toMatchObject({ displayName: 'Ann', email: ANN });
  const code = await checkCode(PROJECT.projectId, 'ann', keys.owner.publicKey, request.publicKey);
  expect(screen.getByTestId('check-code').props.children).toBe(code);

  await openHome();
  expect(screen.getByTestId('waiting-waiting')).toBeTruthy();
  expect(householdRepository.get()).toBeNull();
  await approveAnn();
  await press('waiting-check');
  await read("You're in");
  expect(householdRepository.get()).toMatchObject({ status: 'connected', myRole: 'member', myUid: 'ann', myName: 'Ann', ownerUid: 'olga', keyVersion: 1 });
  expect(householdMemberRepository.getAll().map((m) => m.uid)).toEqual(['ann', 'olga']);
  expect(secureStore.get('household_key')).toBe(keys.householdKey);
  expect(secureStore.has('household_joining_key')).toBe(false);
  expect(secureStore.has('household_words')).toBe(false);
  expect(setupProgress.get()).toBeNull();
});

describe('the invite', () => {
  it('can be pasted, with the text around it', async () => {
    await openJoin(null);
    await press('join-paste');
    await type('join-text', 'hello');
    await press('join-read');
    expect(screen.getByText('This is not a complete invite')).toBeTruthy();
    await type('join-text', invite().replace('v=1', 'v=7'));
    await press('join-read');
    expect(screen.getByText('This invite needs a newer app')).toBeTruthy();
    await type('join-text', `Join us: ${invite()}`);
    await press('join-read');
    await press('join-start');
    expect(setupProgress.get()).toMatchObject({ as: 'member', step: 'account', project: PROJECT, ownerPublicKey: keys.owner.publicKey });
  });

  it('a damaged link says so', async () => {
    await openJoin(invite().slice(0, -3));
    expect(screen.getByText('This is not a complete invite')).toBeTruthy();
    expect(screen.queryByTestId('join-start')).toBeNull();
  });

  it('does not replace an own setup without saying so', async () => {
    setupProgress.start({ as: 'owner', step: 'account', project: PROJECT, name: 'Ann' });
    await openJoin(invite());
    expect(screen.getByTestId('join-replaces')).toBeTruthy();
    expect(setupProgress.get()?.as).toBe('owner');
    await press('join-start');
    expect(setupProgress.get()).toMatchObject({ as: 'member', step: 'account', name: 'Ann' });
  });

  it('opened again while waiting, it changes nothing', async () => {
    setupProgress.start({ as: 'member', step: 'waiting', project: PROJECT, ownerPublicKey: keys.owner.publicKey });
    await openJoin(invite());
    await press('join-start');
    expect(setupProgress.get()?.step).toBe('waiting');
  });

  it('is refused on a phone that is in a household', async () => {
    householdRepository.save({ ...PROJECT, status: 'connected' });
    await openJoin(invite());
    await press('join-open-household');
    expect(router.replace).toHaveBeenCalledWith('/household');
    expect(setupProgress.get()).toBeNull();
  });

  it('can be put aside', async () => {
    setupProgress.start({ as: 'member', step: 'account', project: PROJECT });
    await openHome();
    await press('join-cancel');
    await seen('household-set-up');
  });
});

describe('the owner answers', () => {
  it('no: the person can ask again', async () => {
    await askAsAnn();
    const before = screen.getByTestId('check-code').props.children;
    await olga().decline('ann');
    await press('waiting-check');
    await seen('waiting-declined');
    await press('waiting-ask');
    await seen('waiting-check');
    expect(await olga().getJoinRequests()).toHaveLength(1);
    expect(screen.getByTestId('check-code').props.children).not.toBe(before);
  });

  it('with a key that is not from the owner of the invite: refused', async () => {
    await askAsAnn();
    await approveAnn({ householdKey: keys.householdKey, owner: makeKeyPair() });
    await press('waiting-check');
    await seen('waiting-lost');
    expect(householdRepository.get()).toBeNull();
    expect(secureStore.has('household_key')).toBe(false);
  });

  it('with a key that does not open the household: refused', async () => {
    await askAsAnn();
    await approveAnn({ householdKey: 'cd'.repeat(32), owner: keys.owner });
    await press('waiting-check');
    await seen('waiting-lost');
    expect(householdRepository.get()).toBeNull();
  });

  it('by ending the household', async () => {
    await askAsAnn();
    await olga().markAsEnded();
    await press('waiting-check');
    await seen('waiting-ended');
    await press('waiting-close');
    await seen('household-set-up');
    expect(secureStore.size).toBe(0);
  });
});

it('without the internet the waiting screen says so and keeps the code', async () => {
  await askAsAnn();
  project.cloud.offline = true;
  await press('waiting-check');
  await seen('household-problem');
  expect(screen.getByText("You're offline")).toBeTruthy();
  expect(screen.getByTestId('check-code')).toBeTruthy();
});

it('signing out goes back to the account', async () => {
  await askAsAnn();
  await press('waiting-delete');
  expect(router.push).toHaveBeenCalledWith('/household/delete-account');
  await press('waiting-sign-out');
  await seen('account-email');
  expect(project.signedIn).toBeNull();
});

it('a member who only has the project settings needs the invite', async () => {
  addAccount(ANN);
  await openJoin(null);
  await press('join-paste');
  await type('join-text', JSON.stringify(PROJECT));
  await press('join-read');
  await press('join-start');
  await openHome();
  await press('account-switch');
  await type('account-name', 'Ann');
  await type('account-email', ANN);
  await type('account-password', PASSWORD);
  await press('account-submit');
  await seen('household-problem');
  expect(screen.getByText('You need the invite')).toBeTruthy();
});

describe('the owner on a new phone', () => {
  beforeEach(async () => {
    addAccount(OLGA);
    setupProgress.start({ as: 'member', step: 'account', project: PROJECT, name: 'Olga', email: OLGA });
    await openHome();
    await press('account-switch');
    await type('account-password', PASSWORD);
    await press('account-submit');
    await seen('words-unlock');
  });

  it('types the six words', async () => {
    await press('words-unlock');
    expect(screen.getByText('Type all six words')).toBeTruthy();
    // Pasted into the first field, in the wrong order.
    await type('word-1', 'Lamp TIGER orbit melon canyon river');
    await press('words-unlock');
    await read('These are not the words of this household');
    expect(householdRepository.get()).toBeNull();
    await type('word-1', 'Tiger');
    await type('word-2', 'lamp ');
    await press('words-unlock');
    await read("You're in");
    expect(householdRepository.get()).toMatchObject({ status: 'connected', myRole: 'owner', myUid: 'olga' });
    expect(secureStore.get('household_words')).toBe(WORDS);
    expect(secureStore.get('household_key')).toBe(keys.householdKey);
  });

  it('who lost them goes to the reset', async () => {
    await press('words-lost');
    expect(router.push).toHaveBeenCalledWith('/household/reset');
  });
});

describe('a phone restored from a backup', () => {
  const restore = (ownerPublicKey: string) => {
    householdRepository.save({ ...PROJECT, ownerPublicKey, myUid: 'ann', status: 'restored' });
    db.runSync("INSERT INTO categories (emoji, name, type, remoteId) VALUES ('F', 'Food', 'expense', 'c1')");
  };
  const linked = () => db.getAllSync('SELECT remoteId FROM categories WHERE remoteId IS NOT NULL');

  it('keeps its links to the shared data', async () => {
    restore(keys.owner.publicKey);
    await askAsAnn();
    await approveAnn();
    await press('waiting-check');
    await read("You're in");
    expect(linked()).toHaveLength(1);
  });

  it('drops them if the key was reset since', async () => {
    restore('ef'.repeat(32));
    await askAsAnn();
    await approveAnn();
    await press('waiting-check');
    await read("You're in");
    expect(linked()).toHaveLength(0);
  });
});
