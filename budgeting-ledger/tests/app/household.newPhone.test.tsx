/** Back into the household: signing in again, a restored phone, and a phone without the key (step 4.8). */
import React from 'react';
import { Alert } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import HouseholdHome from '@/app/household/index';
import NewPhone from '@/app/household/new-phone';
import { householdRepository } from '@/database/repositories/householdRepository';
import { backupService } from '@/services/backupService';
import { householdNotice } from '@/services/household/notices';
import { setupProgress } from '@/services/household/setupProgress';
import type { BackupFile } from '@/utils/backupFormat';
import db from '@/database/connection';
import { freshDb } from '../support/db';
import {
  addAccount, as, createCloudHousehold, householdKeys, onPhoneOf, PASSWORD, project, resetHousehold, WORDS,
} from '../support/household';
import { householdChanges } from '@/services/household/changes';
import { encryptHouseholdKey } from '@/services/household/keys';
import { resetRouter, router } from '../support/router';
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

const signIn = async (email: string, password = PASSWORD) => {
  await type('sign-in-email', email);
  await type('sign-in-password', password);
  await press('sign-in-submit');
};
const links = () => db.getAllSync('SELECT id FROM categories WHERE remoteId IS NOT NULL').length;
const approve = async (uid: string) => {
  const { householdKey, owner } = await householdKeys();
  const request = (await as('olga').getJoinRequests()).find((r) => r.uid === uid)!;
  await as('olga').approve(request, 'member', encryptHouseholdKey(householdKey, uid, owner.secretKey, request.publicKey));
};

/** That person makes a backup, and restores it on a new phone. Nobody is signed in there. */
const restoreOnNewPhone = async (uid: string) => {
  await onPhoneOf(uid);
  db.runSync("UPDATE categories SET remoteId = 'c1' WHERE id = 1");
  const { text } = backupService.createBackup();
  freshDb();
  project.signedIn = null;
  secureStore.clear();
  const preview = backupService.previewImport(text) as unknown as { file: BackupFile };
  expect(backupService.applyImport(preview.file)).toEqual({ ok: true });
  await open(<HouseholdHome />);
};

beforeEach(async () => {
  freshDb();
  resetRouter();
  resetHousehold();
  await createCloudHousehold('ann');
});

it('the first question on a new phone is the backup', async () => {
  await open(<NewPhone />);
  await press('new-phone-backup');
  await press('new-phone-join');
  expect(router.push.mock.calls).toEqual([['/backup'], ['/join']]);
});

describe('restored from a backup', () => {
  it('a member signs in, the owner approves the phone, and the links are still there', async () => {
    await restoreOnNewPhone('ann');
    expect(householdNotice({ household: householdRepository.get(), setup: null, members: [], unfinished: null, requests: 0, news: false })?.button).toBe('Sign in');
    await signIn('ann@example.com');
    await seen('waiting-check');
    expect(await as('ann').getMyRequest()).toMatchObject({ displayName: 'Ann' });
    await approve('ann');
    await press('waiting-check');
    await read("You're in");
    expect(householdRepository.get()).toMatchObject({ status: 'connected', myUid: 'ann', myRole: 'member', myEmail: 'ann@example.com' });
    expect(links()).toBe(1);
  });

  it('the owner signs in and types the six words', async () => {
    await restoreOnNewPhone('olga');
    await signIn('olga@example.com');
    await seen('words-unlock');
    await type('word-1', WORDS);
    await press('words-unlock');
    await read("You're in");
    expect(householdRepository.get()).toMatchObject({ status: 'connected', myRole: 'owner' });
    expect(secureStore.get('household_words')).toBe(WORDS);
    expect(links()).toBe(1);
  });

  it('somebody who was removed since asks to join again', async () => {
    await restoreOnNewPhone('ann');
    await as('olga').remove('ann');
    await signIn('ann@example.com');
    await seen('waiting-check');
    expect(await as('ann').getMyRequest()).toMatchObject({ displayName: 'ann@example.com' });
  });

  it('a household that ended since', async () => {
    await restoreOnNewPhone('ann');
    await as('olga').markAsEnded();
    await signIn('ann@example.com');
    await read('The household has ended');
    expect(links()).toBe(0);
  });

  it('with another account nothing happens', async () => {
    await restoreOnNewPhone('ann');
    addAccount('sam@example.com');
    await signIn('sam@example.com');
    await read('This is another account');
    expect(project.signedIn).toBeNull();
    expect(householdRepository.get()?.status).toBe('restored');
    expect(setupProgress.get()).toBeNull();
  });

  it('the household can be forgotten, after a question', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await restoreOnNewPhone('ann');
    await press('sign-in-forget');
    expect(householdRepository.get()).not.toBeNull();
    await act(async () => alert.mock.calls[0][2]!.find((button) => button.text === 'Forget it')!.onPress!());
    await seen('household-set-up');
    expect(links()).toBe(0);
  });
});

describe('the sign-in ran out', () => {
  beforeEach(async () => {
    await onPhoneOf('ann');
    project.signedIn = null;
    await open(<HouseholdHome />);
    await seen('sign-in-submit');
  });

  it('signing in is enough, because the key is still there', async () => {
    expect(screen.getByTestId('sign-in-email').props.value).toBe('ann@example.com');
    await signIn('ann@example.com', 'wrong password');
    await read('Wrong email or password');
    await press('sign-in-forgot');
    expect(router.push).toHaveBeenCalledWith('/household/forgot');
    await signIn('ann@example.com');
    await seen('household-leave');
    expect(householdRepository.get()).toMatchObject({ status: 'connected', lastError: null });
  });

  it('checks what was typed first', async () => {
    await signIn('ann', PASSWORD);
    await read('This is not an email address');
  });
});

describe('the key is missing on this phone', () => {
  const loseKey = async (uid: string) => {
    await onPhoneOf(uid);
    secureStore.delete('household_key');
    await open(<HouseholdHome />);
    await seen('needs-key-get');
  };

  it('a member asks the owner', async () => {
    await loseKey('ann');
    await press('needs-key-get');
    await seen('waiting-check');
    await approve('ann');
    await press('waiting-check');
    await read("You're in");
    await press('joined-continue');
    await seen('household-leave');
  });

  it('without the internet nothing was asked', async () => {
    await loseKey('ann');
    project.cloud.offline = true;
    await press('needs-key-get');
    await read("You're offline");
    expect(setupProgress.get()).toBeNull();
    expect(screen.getByTestId('needs-key-get')).toBeTruthy();
  });

  it('the owner types the words', async () => {
    await loseKey('olga');
    await press('needs-key-get');
    await type('word-1', WORDS);
    await press('words-unlock');
    await read("You're in");
    expect(householdChanges.requests()).toBe(0);
  });
});
