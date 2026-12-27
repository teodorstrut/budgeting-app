/** The household screen: who sees what, approving, manager rights and the key (step 4.6). */
import React from 'react';
import { Share } from 'react-native';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import HouseholdHome from '@/app/household/index';
import Invite from '@/app/household/invite';
import HouseholdKey from '@/app/household/key';
import Managers from '@/app/household/managers';
import { householdRepository } from '@/database/repositories/householdRepository';
import { checkCode, decryptHouseholdKey } from '@/services/household/keys';
import { freshDb } from '../support/db';
import { focusScreen } from '../support/focus';
import { as, ask, createCloudHousehold, householdKeys, joinAs, onPhoneOf, project, PROJECT, resetHousehold, WORDS } from '../support/household';
import { resetRouter, router } from '../support/router';
import { open, press, read, seen } from '../support/screenActions';
import { secureStore } from '../support/secureStore';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock);
jest.mock('expo-crypto', () => require('@/tests/support/householdCrypto').expoCryptoMock());
jest.mock('@noble/hashes/scrypt.js', () => require('@/tests/support/householdCrypto').scryptInOneGo());
jest.mock('@/services/household/connection', () => require('@/tests/support/household').connectionMock);
jest.mock('@/services/household/setupCheck', () => require('@/tests/support/household').setupCheckMock);

const OWNER_ONLY = ['household-invite', 'household-managers', 'household-key', 'household-reset', 'household-end', 'remove-ann'];
const statusOf = async (uid: string) => (await as('olga').getMembers()).find((m) => m.uid === uid);

beforeEach(() => {
  freshDb();
  resetRouter();
  resetHousehold();
});

describe('who sees what', () => {
  it('the owner sees requests and the owner buttons', async () => {
    await createCloudHousehold('ann');
    await onPhoneOf('olga');
    await ask('sam');
    await open(<HouseholdHome />);
    await seen('request-sam');
    OWNER_ONLY.forEach((id) => expect(screen.getByTestId(id)).toBeTruthy());
    expect(screen.queryByTestId('household-leave')).toBeNull();
    expect(screen.queryByTestId('remove-olga')).toBeNull();
    for (const page of ['invite', 'managers', 'key', 'reset', 'end']) {
      await press(`household-${page}`);
      expect(router.push).toHaveBeenLastCalledWith(`/household/${page}`);
    }
    await press('remove-ann');
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/household/remove', params: { uid: 'ann' } });
  });

  it.each(['member', 'manager'] as const)('a %s sees none of them', async (role) => {
    await createCloudHousehold();
    await joinAs('ann', role);
    await onPhoneOf('ann');
    await ask('sam');
    await open(<HouseholdHome />);
    await seen('household-leave');
    [...OWNER_ONLY, 'request-sam', 'remove-sam', 'remove-olga'].forEach((id) => expect(screen.queryByTestId(id)).toBeNull());
    expect(screen.queryByTestId('household-problem')).toBeNull();
    await press('household-leave');
    await press('household-delete-account');
    expect(router.push.mock.calls).toEqual([['/household/leave'], ['/household/delete-account']]);
  });
});

describe('join requests', () => {
  beforeEach(async () => {
    await createCloudHousehold();
    await onPhoneOf('olga');
  });

  it('approving hands the key to exactly that phone', async () => {
    const pair = await ask('ann');
    const { householdKey, owner } = await householdKeys();
    await open(<HouseholdHome />);
    await read(await checkCode(PROJECT.projectId, 'ann', owner.publicKey, pair.publicKey));
    await press('approve-ann');
    await seen('member-ann');
    expect(screen.queryByTestId('request-ann')).toBeNull();
    const mine = (await as('ann').getMyMembership())!;
    expect(mine).toMatchObject({ role: 'member', status: 'active' });
    expect(decryptHouseholdKey(mine.encryptedKey!, 'ann', pair.secretKey, owner.publicKey)).toBe(householdKey);
  });

  it('a manager with a new phone stays a manager', async () => {
    await joinAs('ann', 'manager');
    await ask('ann');
    await open(<HouseholdHome />);
    await seen('request-ann');
    expect(screen.getByText(/New phone, asked/)).toBeTruthy();
    await press('approve-ann');
    await seen('household-managers');
    expect((await statusOf('ann'))?.role).toBe('manager');
  });

  it('somebody who was removed as a manager comes back as a member', async () => {
    await joinAs('ann', 'manager');
    await as('olga').remove('ann');
    await ask('ann');
    await open(<HouseholdHome />);
    await press('approve-ann');
    await seen('member-ann');
    expect((await statusOf('ann'))?.role).toBe('member');
  });

  it('declining', async () => {
    await ask('ann');
    await open(<HouseholdHome />);
    await press('decline-ann');
    await seen('household-invite');
    expect(screen.queryByTestId('request-ann')).toBeNull();
    expect(await as('ann').getMyRequest()).toBeNull();
    expect(await statusOf('ann')).toBeUndefined();
  });

  it('nothing happens without the internet, and it can be tried again', async () => {
    await ask('ann');
    await open(<HouseholdHome />);
    project.cloud.offline = true;
    await press('approve-ann');
    await seen('household-problem');
    expect(screen.getByText("You're offline")).toBeTruthy();
    project.cloud.offline = false;
    expect(await statusOf('ann')).toBeUndefined();
    await press('approve-ann');
    await seen('member-ann');
  });

  it('without the six words on the phone it refuses instead of handing out a wrong key', async () => {
    secureStore.delete('household_words');
    await ask('ann');
    await open(<HouseholdHome />);
    await press('approve-ann');
    await seen('household-problem');
    expect(await statusOf('ann')).toBeUndefined();
  });

  it('looks again when the screen comes back, or on request', async () => {
    await open(<HouseholdHome />);
    expect(screen.queryByTestId('request-ann')).toBeNull();
    await ask('ann');
    await focusScreen();
    await seen('request-ann');
    await as('ann').withdrawMyRequest();
    await press('household-look');
    await read('Look again');
    expect(screen.queryByTestId('request-ann')).toBeNull();
  });
});

it('people who are gone are listed, and what they shared can be deleted', async () => {
  await createCloudHousehold('ann', 'sam', 'bob');
  await as('ann').sendTransactions([{ remoteId: 't1', encryptedData: 'x' }, { remoteId: 't2', encryptedData: 'y' }]);
  await as('ann').leave();
  await as('olga').remove('sam');
  await as('bob').deleteMyData();
  await onPhoneOf('olga');
  await open(<HouseholdHome />);
  await seen('delete-shared-ann');
  expect(screen.getByText(/2 shared transactions are still in the household/)).toBeTruthy();
  expect(screen.queryByTestId('delete-shared-sam')).toBeNull();
  expect(screen.getByText('Former member')).toBeTruthy();
  await press('delete-shared-ann');
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/household/delete-transactions', params: { uid: 'ann', count: 2 } });
});

it('manager rights are given and taken', async () => {
  await createCloudHousehold('ann', 'sam');
  await onPhoneOf('olga');
  await open(<Managers />);
  expect(screen.queryByTestId('manager-olga')).toBeNull();
  const isManager = async (value: boolean) => {
    await fireEvent(screen.getByTestId('manager-ann'), 'valueChange', value);
    await seen('manager-ann');
    expect(screen.getByTestId('manager-ann').props.value).toBe(value);
    expect((await statusOf('ann'))?.role).toBe(value ? 'manager' : 'member');
  };
  await isManager(true);
  await isManager(false);
  project.cloud.offline = true;
  await fireEvent(screen.getByTestId('manager-ann'), 'valueChange', true);
  await seen('household-problem');
  expect(screen.getByTestId('manager-ann').props.value).toBe(false);
});

it('the owner can show the six words, and nothing asks for the screen lock', async () => {
  await createCloudHousehold();
  await onPhoneOf('olga');
  await open(<HouseholdKey />);
  WORDS.split(' ').forEach((word, index) => expect(screen.getByText(`${index + 1}  ${word}`)).toBeTruthy());
  await press('key-hide');
  expect(router.back).toHaveBeenCalled();
});

it('the invite is there again, and only for a phone with a household', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await open(<Invite />);
  expect(screen.queryByTestId('invite-share')).toBeNull();
  await cleanup();
  await createCloudHousehold();
  await onPhoneOf('olga');
  await open(<Invite />);
  await press('invite-share');
  expect(share).toHaveBeenCalled();
  expect(householdRepository.get()?.projectId).toBe(PROJECT.projectId);
});
