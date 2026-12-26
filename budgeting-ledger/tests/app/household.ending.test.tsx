/**
 * The actions that delete something in the cloud (step 4.9): a new key, the end of the household, deleting the
 * account, and what somebody who left had shared. Each is broken off at every step, before and after the cloud
 * did it, and must then finish from the household screen.
 */
import React from 'react';
import { Alert, Linking } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import DeleteAccount from '@/app/household/delete-account';
import DeleteSharedTransactions from '@/app/household/delete-transactions';
import EndHousehold from '@/app/household/end';
import HouseholdHome from '@/app/household/index';
import ResetKey from '@/app/household/reset';
import HouseholdSetup from '@/app/household/setup';
import db from '@/database/connection';
import { householdRepository } from '@/database/repositories/householdRepository';
import type { HouseholdActions } from '@/services/household/householdActions';
import { isRightKey, keysFromWords, makeKeyCheck } from '@/services/household/keys';
import { setupProgress } from '@/services/household/setupProgress';
import { SignInError } from '@/services/household/signInError';
import { TransportError, type SyncTransport } from '@/services/household/syncTransport';
import { unfinishedAction } from '@/services/household/unfinished';
import { freshDb } from '../support/db';
import { as, ask, connectionMock, createCloudHousehold, onPhoneOf, PASSWORD, project, PROJECT, resetHousehold, WORDS } from '../support/household';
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

type When = 'before' | 'after';
type Cloud = HouseholdActions & SyncTransport;
/** The connection breaks once, right before or right after the cloud does this. */
const breakAt = (name: keyof Cloud, when: When) => {
  const connectAs = project.cloud.as.bind(project.cloud);
  let isDone = false;
  jest.spyOn(project.cloud, 'as').mockImplementation((uid) => {
    const cloud = connectAs(uid);
    const real = cloud[name] as (...args: unknown[]) => Promise<unknown>;
    const broken = async (...args: unknown[]) => {
      if (isDone) return real(...args);
      isDone = true;
      if (when === 'after') await real(...args);
      throw new TransportError('offline', 'broken off');
    };
    return { ...cloud, [name]: broken };
  });
};
const statuses = async () => Object.fromEntries((await as('olga').getMembers()).map((m) => [m.uid, m.status]));
const share = (uid: string, count: number) =>
  as(uid).sendTransactions(Array.from({ length: count }, (_, i) => ({ remoteId: `${uid}-${i}`, encryptedData: 'x' })));

beforeEach(async () => {
  freshDb();
  resetRouter();
  resetHousehold();
  setSearchParams({});
  await createCloudHousehold('ann', 'bob');
  await share('ann', 3);
  db.runSync("UPDATE categories SET remoteId = 'c1' WHERE id = 1");
});
const links = () => db.getAllSync('SELECT id FROM categories WHERE remoteId IS NOT NULL').length;

describe('a new key', () => {
  beforeEach(() => onPhoneOf('olga'));
  const confirm = async () => {
    await open(<ResetKey />);
    await press('confirm-go');
    await type('confirm-typed', 'reset');
    await press('confirm-last');
  };
  /** The cloud and this phone have the same new key, and everybody else is out. */
  const expectNewKey = async () => {
    const words = secureStore.get('household_words')!;
    expect(words).not.toBe(WORDS);
    const { householdKey, owner } = await keysFromWords(words, PROJECT.projectId);
    const household = await as('olga').getHousehold();
    expect(household).toMatchObject({ keyVersion: 2, ownerPublicKey: owner.publicKey });
    expect(isRightKey(householdKey, household.keyCheck)).toBe(true);
    expect(secureStore.get('household_key')).toBe(householdKey);
    expect(householdRepository.get()).toMatchObject({ status: 'connected', keyVersion: 2, ownerPublicKey: owner.publicKey });
    expect(await statuses()).toEqual({ olga: 'active', ann: 'removed', bob: 'removed' });
    expect(await as('olga').countTransactions('ann')).toBe(0);
    expect(links()).toBe(0);
    expect(unfinishedAction.get()).toBeNull();
    expect(setupProgress.get()).toMatchObject({ as: 'owner', step: 'key' });
  };

  it('asks twice, and shows the new words and the invite', async () => {
    await open(<ResetKey />);
    await press('confirm-go');
    await press('confirm-last');
    await read('Nothing has changed yet.');
    await press('confirm-cancel');
    expect((await as('olga').getHousehold()).keyVersion).toBe(1);

    await confirm();
    expect(router.replace).toHaveBeenCalledWith('/household/setup');
    await expectNewKey();
    await open(<HouseholdSetup />);
    await seen('six-words');
    expect(screen.getByTestId('six-words')).toHaveTextContent(new RegExp(secureStore.get('household_words')!.split(' ')[5]));
    await press('key-continue');
    await seen('invite-continue');
    expect((await as('olga').getHousehold()).keyVersion).toBe(2);
  });

  it('without the internet the old words stay', async () => {
    project.cloud.offline = true;
    await confirm();
    await read("You're offline");
    expect(secureStore.get('household_words')).toBe(WORDS);
    expect(unfinishedAction.get()).toBeNull();
  });

  it.each<[keyof Cloud, When]>([
    ['startKeyReset', 'before'], ['startKeyReset', 'after'], ['removeEverythingShared', 'before'],
    ['removeEverythingShared', 'after'], ['getMembers', 'before'],
  ])('broken off at %s, %s: the household screen finishes it', async (name, when) => {
    breakAt(name, when);
    await confirm();
    await read("You're offline");
    await open(<HouseholdHome />);
    await read("The reset isn't finished");
    await press('unfinished-finish');
    await seen('setup-continue');
    await expectNewKey();
  });

  it('the owner on a new phone who has lost the words', async () => {
    secureStore.delete('household_key');
    secureStore.delete('household_words');
    await open(<HouseholdHome />);
    await press('needs-key-get');
    await press('words-lost');
    expect(router.push).toHaveBeenCalledWith('/household/reset');
    await confirm();
    await expectNewKey();
  });

  it('another phone of the owner was faster: its key stays', async () => {
    breakAt('startKeyReset', 'before');
    await confirm();
    const other = await keysFromWords('one two three four five six', PROJECT.projectId);
    await as('olga').startKeyReset({ keyVersion: 2, keyCheck: makeKeyCheck(other.householdKey), ownerPublicKey: other.owner.publicKey });
    await open(<HouseholdHome />);
    await press('unfinished-finish');
    await seen('needs-key-get');
    expect(await as('olga').getHousehold()).toMatchObject({ keyVersion: 2, ownerPublicKey: other.owner.publicKey });
    expect(await statuses()).toMatchObject({ ann: 'active' });
  });
});

describe('the end of the household', () => {
  beforeEach(() => onPhoneOf('olga'));
  const confirm = async () => {
    await open(<EndHousehold />);
    await press('confirm-go');
    await read('End it for all 3 people?');
    await type('confirm-typed', 'END');
    await press('confirm-last');
  };
  const expectEnd = async () => {
    expect((await as('olga').getHouseholdStatus()).endedAt).toBeTruthy();
    expect(await statuses()).toEqual({ olga: 'active', ann: 'removed', bob: 'removed' });
    expect(await as('olga').countTransactions('ann')).toBe(0);
    expect(householdRepository.get()).toMatchObject({ status: 'ended', myRole: 'owner' });
    expect(secureStore.has('household_key') || secureStore.has('household_words')).toBe(false);
    expect(links()).toBe(0);
    expect(unfinishedAction.get()).toBeNull();
  };

  it('ends it, and shows how to delete the project', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await confirm();
    expect(router.back).toHaveBeenCalled();
    await expectEnd();
    await open(<HouseholdHome />);
    await press('project-open');
    await press('project-copy');
    const link = `https://console.firebase.google.com/project/${PROJECT.projectId}/settings/general`;
    expect(openURL).toHaveBeenCalledWith(link);
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(link);
    await press('project-close');
    await press('project-forget');
    await seen('household-set-up');
    expect(secureStore.size).toBe(0);
  });

  it.each<[keyof HouseholdActions, When]>([
    ['markAsEnded', 'before'], ['markAsEnded', 'after'], ['removeEverythingShared', 'before'], ['removeEverythingShared', 'after'],
  ])('broken off at %s, %s: the household screen finishes it', async (name, when) => {
    breakAt(name, when);
    await confirm();
    await open(<HouseholdHome />);
    await read("Ending the household isn't finished");
    await press('unfinished-finish');
    await seen('project-open');
    await expectEnd();
  });

  it('nobody but the owner is asked about "all"', async () => {
    await as('olga').remove('ann');
    await as('olga').remove('bob');
    await onPhoneOf('olga');
    await open(<EndHousehold />);
    await press('confirm-go');
    await read('End the household?');
  });

  it('signed out in between: sign in, then finish', async () => {
    breakAt('removeEverythingShared', 'before');
    await confirm();
    project.signedIn = null;
    await open(<HouseholdHome />);
    await press('unfinished-finish');
    await seen('sign-in-submit');
    await type('sign-in-password', PASSWORD);
    await press('sign-in-submit');
    await press('unfinished-finish');
    await seen('project-open');
    await expectEnd();
  });

  it('what cannot be finished can be forgotten, after a question', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    unfinishedAction.set({ action: 'end' });
    await open(<HouseholdHome />);
    await press('unfinished-forget');
    expect(householdRepository.get()).not.toBeNull();
    await act(async () => alert.mock.calls[0][2]!.find((button) => button.text === 'Forget it')!.onPress!());
    await seen('household-set-up');
    expect(links()).toBe(0);
  });
});

describe('deleting the account', () => {
  const confirm = async (password = PASSWORD) => {
    await open(<DeleteAccount />);
    await press('confirm-go');
    await type('confirm-typed', password);
    await press('confirm-last');
  };
  const expectGone = async () => {
    expect(project.accounts.has('ann@example.com')).toBe(false);
    const ann = (await as('olga').getMembers()).find((m) => m.uid === 'ann');
    expect(ann).toMatchObject({ status: 'deleted', email: null, displayName: null });
    expect(await as('olga').countTransactions('ann')).toBe(0);
    expect(householdRepository.get()).toBeNull();
    expect(unfinishedAction.get()).toBeNull();
    expect(secureStore.size).toBe(0);
    expect(links()).toBe(0);
  };

  it('needs the right password, and then everything goes', async () => {
    await onPhoneOf('ann');
    await confirm('');
    await read('Enter your password');
    await confirm('something else');
    await read('Wrong email or password');
    expect(await statuses()).toMatchObject({ ann: 'active' });
    expect(unfinishedAction.get()).toBeNull();
    await confirm();
    await expectGone();
    expect(router.back).toHaveBeenCalled();
  });

  it.each<[string, () => Promise<unknown>]>([
    ['after leaving', () => as('ann').leave()],
    ['after a removal', () => as('olga').remove('ann')],
    ['signed out', async () => void (project.signedIn = null)],
  ])('%s', async (_, happens) => {
    await onPhoneOf('ann');
    await happens();
    await confirm();
    await expectGone();
  });

  it('while waiting for the owner', async () => {
    project.accounts.set('sam@example.com', { password: PASSWORD, confirmed: true });
    project.signedIn = 'sam@example.com';
    await ask('sam');
    setupProgress.start({ as: 'member', step: 'waiting', project: PROJECT, ownerPublicKey: 'ab', email: 'sam@example.com' });
    await confirm();
    expect(project.accounts.has('sam@example.com')).toBe(false);
    expect(await as('olga').getJoinRequests()).toEqual([]);
    expect(setupProgress.get()).toBeNull();
  });

  it.each<[When]>([['before'], ['after']])('broken off %s the data is gone: asks for the password again', async (when) => {
    await onPhoneOf('ann');
    breakAt('deleteMyData', when);
    await confirm();
    await read("You're offline");
    await open(<HouseholdHome />);
    await press('unfinished-finish');
    expect(router.push).toHaveBeenCalledWith('/household/delete-account');
    await confirm();
    await expectGone();
  });

  it('broken off at the sign-in', async () => {
    await onPhoneOf('ann');
    jest.spyOn(await connectionMock.connect(), 'deleteAccount').mockRejectedValueOnce(new SignInError('offline', 'broken off'));
    await confirm();
    await read("You're offline");
    expect(project.accounts.has('ann@example.com')).toBe(true);
    await confirm();
    await expectGone();
  });
});

describe('what somebody who left had shared', () => {
  const confirm = async () => {
    setSearchParams({ uid: 'ann', count: '3' });
    await open(<DeleteSharedTransactions />);
    await press('confirm-go');
  };
  beforeEach(async () => {
    await as('ann').leave();
    await onPhoneOf('olga');
  });

  it('is deleted after a question', async () => {
    await confirm();
    expect(await as('olga').countTransactions('ann')).toBe(0);
    expect(router.back).toHaveBeenCalled();
    expect(unfinishedAction.get()).toBeNull();
    setSearchParams({ uid: 'nobody', count: '0' });
    await open(<DeleteSharedTransactions />);
    expect(screen.queryByTestId('confirm-go')).toBeNull();
  });

  it.each<[When]>([['before'], ['after']])('broken off %s: the household screen finishes it', async (when) => {
    breakAt('deleteTransactionsOf', when);
    await confirm();
    await open(<HouseholdHome />);
    await press('unfinished-finish');
    await seen('household-invite');
    expect(await as('olga').countTransactions('ann')).toBe(0);
    expect(screen.queryByTestId('delete-shared-ann')).toBeNull();
  });
});
