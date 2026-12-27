/**
 * The end of sharing on a phone: removed, left, reset, ended, project gone (docs/v2/PLAN.md 2.7). The person's
 * own data must be the same before and after, row for row.
 */
import React from 'react';
import { act, screen } from '@testing-library/react-native';
import RootLayout from '@/app/_layout';
import Budgets from '@/app/budgets';
import History from '@/app/history';
import Ledger from '@/app/index';
import Reports from '@/app/reports';
import { HouseholdBanner } from '@/components/household/HouseholdBanner';
import HouseholdHome from '@/app/household/index';
import LeaveHousehold from '@/app/household/leave';
import RemoveMember from '@/app/household/remove';
import db from '@/database/connection';
import { householdRepository } from '@/database/repositories/householdRepository';
import { householdChanges } from '@/services/household/changes';
import { householdNotice } from '@/services/household/notices';
import { setupProgress } from '@/services/household/setupProgress';
import { unfinishedAction } from '@/services/household/unfinished';
import { stubAnimations } from '../support/animation';
import { freshDb } from '../support/db';
import { loadBaseline } from '../support/fixtures/baseline';
import { as, ask, createCloudHousehold, onPhoneOf, project, READY, resetHousehold } from '../support/household';
import { renderWithTheme } from '../support/render';
import { resetRouter, router, setSearchParams } from '../support/router';
import { open, press, read, seen } from '../support/screenActions';
import { secureStore } from '../support/secureStore';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock);
jest.mock('expo-crypto', () => require('@/tests/support/householdCrypto').expoCryptoMock());
jest.mock('@noble/hashes/scrypt.js', () => require('@/tests/support/householdCrypto').scryptInOneGo());
jest.mock('@/services/household/connection', () => require('@/tests/support/household').connectionMock);
jest.mock('@/services/household/setupCheck', () => require('@/tests/support/household').setupCheckMock);

const all = (sql: string) => db.getAllSync(sql);
/** Everything the person owns, without the links to the household. */
const ownData = () => ({
  categories: all('SELECT id, emoji, name, type FROM categories ORDER BY id'),
  budgets: all('SELECT * FROM budgets ORDER BY id'),
  transactions: all('SELECT id, amount, categoryId, date, note, type, createdAt, updatedAt FROM transactions ORDER BY id'),
  // Not the theme: opening a screen in a test sets it.
  settings: all("SELECT key, value FROM settings WHERE key NOT LIKE 'household%' AND key <> 'theme' ORDER BY key"),
});
const count = (table: string) => all(`SELECT * FROM ${table}`).length;
const links = () => all('SELECT id FROM categories WHERE remoteId IS NOT NULL UNION ALL SELECT id FROM transactions WHERE remoteId IS NOT NULL').length;

/** Ann's phone with her own data, some of it shared, and copies of Olga's. */
let before: ReturnType<typeof ownData>;
beforeEach(async () => {
  freshDb({ seed: false });
  resetRouter();
  resetHousehold();
  loadBaseline({ monthStartDay: 15, theme: 'light' });
  await createCloudHousehold('ann');
  await onPhoneOf('ann');
  db.runSync("UPDATE categories SET remoteId = 'c' || id WHERE id < 4");
  db.runSync("UPDATE transactions SET remoteId = 't' || id WHERE id < 10");
  db.runSync("INSERT INTO household_categories (remoteId, name, emoji, type) VALUES ('c1', 'Food', 'F', 'expense')");
  before = ownData();
  expect(links()).toBeGreaterThan(5);
});

/** Nothing of the household is left on the phone, and nothing of the person is missing. */
const expectSharingToHaveEnded = (status: string) => {
  expect(ownData()).toEqual(before);
  expect(links()).toBe(0);
  expect(count('household_categories') + count('household_transactions') + count('household_members') + count('household_outbox')).toBe(0);
  expect(['household_key', 'household_words', 'household_joining_key'].filter((name) => secureStore.has(name))).toEqual([]);
  expect(householdRepository.get()?.status).toBe(status);
};

/** The app starts, and the main screens show the banner if there is something to say. */
const startApp = async () => {
  await open(<RootLayout />);
  await act(async () => {});
  await open(<HouseholdBanner />);
};

it.each<[string, () => Promise<void>, string, string, string]>([
  ['removed by the owner', () => as('olga').remove('ann'), 'removed', 'You were removed from the household', 'You were removed from the household'],
  ['the owner ended it', () => as('olga').markAsEnded(), 'ended', 'The household has ended', 'The household has ended'],
  ['the key was reset', () => as('olga').startKeyReset({ keyVersion: 2, keyCheck: 'new', ownerPublicKey: 'ef' }), 'removed', 'The household key was reset', 'The household key was reset'],
])('%s: the next start of the app ends the sharing and says so once', async (_, happens, status, banner, title) => {
  await startApp();
  expect(screen.queryByTestId('household-banner')).toBeNull();
  await happens();
  await startApp();
  await read(banner);
  expectSharingToHaveEnded(status);
  // The sign-in stays: the person may want to delete their account.
  expect(project.signedIn).toBe('ann@example.com');

  await press('household-banner-button');
  expect(router.push).toHaveBeenCalledWith('/household');
  await open(<HouseholdHome />);
  await read(title);
  await press('former-ok');
  await press('former-join');
  expect(router.push).toHaveBeenLastCalledWith('/join');
  await press('former-delete-account');
  await startApp();
  expect(screen.queryByTestId('household-banner')).toBeNull();
});

it('leaving: asks first, then ends the sharing here and in the cloud', async () => {
  await open(<LeaveHousehold />);
  await press('confirm-keep');
  await press('leave-delete-account');
  expect(router.replace).toHaveBeenCalledWith('/household/delete-account');
  expect(householdRepository.get()?.status).toBe('connected');
  await press('confirm-go');
  expect(router.back).toHaveBeenCalledTimes(2);
  expectSharingToHaveEnded('disconnected');
  expect((await as('ann').getMyMembership())?.status).toBe('left');
  await startApp();
  expect(screen.queryByTestId('household-banner')).toBeNull();
  await open(<HouseholdHome />);
  expect(screen.getByText('You left the household')).toBeTruthy();
});

it('leaving without the internet changes nothing', async () => {
  project.cloud.offline = true;
  await open(<LeaveHousehold />);
  await press('confirm-go');
  await seen('household-problem');
  expect(householdRepository.get()?.status).toBe('connected');
  expect(links()).toBeGreaterThan(5);
  expect(secureStore.has('household_key')).toBe(true);
});

it('from a former household to an own one: nothing of the old one stays', async () => {
  await as('olga').remove('ann');
  await startApp();
  await open(<HouseholdHome />);
  await press('former-set-up');
  expect(router.push).toHaveBeenCalledWith('/household/setup');
  expect(householdRepository.get()).toBeNull();
  expect(setupProgress.get()).toEqual({ as: 'owner', step: 'before' });
  expect(project.signedIn).toBeNull();
  expect(secureStore.size).toBe(0);
  expect(ownData()).toEqual(before);
});

it('the owner removes somebody', async () => {
  await onPhoneOf('olga');
  setSearchParams({ uid: 'ann' });
  await open(<RemoveMember />);
  await press('confirm-keep');
  expect((await as('ann').getMyMembership())?.status).toBe('active');
  await press('confirm-go');
  expect((await as('ann').getMyMembership())?.status).toBe('removed');
  setSearchParams({ uid: 'nobody' });
  await open(<RemoveMember />);
  expect(screen.queryByTestId('confirm-go')).toBeNull();
});

describe('what needs the person', () => {
  it('a deleted project: look again, or stop sharing', async () => {
    jest.spyOn(project.cloud, 'as').mockImplementation(() => {
      throw Object.assign(new Error('gone'), { reason: 'refused' });
    });
    project.check = { ...READY, database: 'missing', rules: 'unknown' };
    await startApp();
    await read("The household can't be found");
    expect(links()).toBeGreaterThan(5); // only the person decides that it is gone
    await open(<HouseholdHome />);
    await press('lost-look');
    await press('lost-stop');
    await seen('household-set-up');
    expect(householdRepository.get()).toBeNull();
    expect(ownData()).toEqual(before);
    expect(links()).toBe(0);
  });

  it('refused although the project is fine: nothing changes on the phone', async () => {
    jest.spyOn(project.cloud, 'as').mockImplementation(() => {
      throw Object.assign(new Error('no'), { reason: 'refused' });
    });
    await open(<HouseholdHome />);
    await seen('household-problem');
    expect(householdRepository.get()).toMatchObject({ status: 'connected', lastError: null });
  });

  it.each<[string, () => void, string]>([
    ['the sign-in is gone', () => (project.signedIn = null), "You're signed out of your household"],
    ['the key is gone', () => secureStore.delete('household_key'), 'This phone needs the household key'],
    ['the key is wrong', () => secureStore.set('household_key', 'ab'.repeat(32)), 'This phone needs the household key'],
  ])('%s', async (_, happens, banner) => {
    happens();
    await startApp();
    await read(banner);
    expect(householdRepository.get()?.status).toBe('connected');
    expect(links()).toBeGreaterThan(5);
  });

  it('without the internet the app starts as always', async () => {
    project.cloud.offline = true;
    await startApp();
    expect(screen.queryByTestId('household-banner')).toBeNull();
  });

  it('the owner hears that somebody wants to join', async () => {
    await onPhoneOf('olga');
    await ask('sam');
    await startApp();
    await read('Somebody wants to join your household');
    await ask('bob');
    await startApp();
    await read('2 people want to join your household');
  });

  it('an action that stopped halfway, but not an unfinished setup', async () => {
    unfinishedAction.set({ action: 'end' });
    await startApp();
    await read('Something in your household is not finished');
    await act(async () => {
      householdRepository.update({ lastError: 'key' });
      setupProgress.start({ as: 'owner', step: 'account' });
      unfinishedAction.clear();
    });
    expect(screen.queryByTestId('household-banner')).toBeNull();
  });

  it.each([['Ledger', Ledger], ['History', History], ['Reports', Reports], ['Budget', Budgets]])('%s shows it', async (_, Screen) => {
    stubAnimations();
    householdRepository.update({ lastError: 'key' });
    householdChanges.notify();
    await renderWithTheme(<Screen />);
    expect(screen.getByTestId('household-banner')).toBeTruthy();
  });

  it('nothing for a phone without a household', () => {
    expect(householdNotice({ household: null, setup: null, members: [], unfinished: null, requests: 0, news: false })).toBeNull();
  });
});
