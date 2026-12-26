/** The owner's setup: every step, stopping after each one, and what can go wrong (docs/v2/PLAN.md 2.12). */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { Linking, Share } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import ForgotPassword from '@/app/household/forgot';
import HouseholdHome from '@/app/household/index';
import HouseholdSetup from '@/app/household/setup';
import { householdRepository } from '@/database/repositories/householdRepository';
import { resetService } from '@/services/resetService';
import { readInvite } from '@/services/household/invite';
import { RULES_TEXT } from '@/services/household/rulesText';
import { setupProgress, type SetupStep } from '@/services/household/setupProgress';
import { freshDb } from '../support/db';
import { addAccount, confirmAddress, PASSWORD, project, PROJECT, READY, resetHousehold, setupCheckMock } from '../support/household';
import { renderWithTheme } from '../support/render';
import { resetRouter, router } from '../support/router';
import { secureStore } from '../support/secureStore';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock);
jest.mock('expo-crypto', () => require('@/tests/support/householdCrypto').expoCryptoMock());
jest.mock('@/services/household/connection', () => require('@/tests/support/household').connectionMock);
jest.mock('@/services/household/setupCheck', () => require('@/tests/support/household').setupCheckMock);

const EMAIL = 'olga@example.com';
const CONFIG = `const firebaseConfig = { apiKey: "${PROJECT.apiKey}", projectId: "${PROJECT.projectId}", appId: "${PROJECT.appId}" };`;
const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);
/** Waits for it, and for the action that brought it to end. */
const seen = async (testID: string) => {
  await screen.findByTestId(testID);
  await act(async () => {});
};
const problem = async () => (await seen('household-problem'), screen);

/** Closes the screen and opens it again, as after closing the app. */
const openSetup = async () => {
  await screen.unmount?.();
  await renderWithTheme(<HouseholdSetup />);
};
const startAt = async (step: SetupStep) => {
  setupProgress.start({ as: 'owner', step, project: PROJECT, name: 'Olga', email: EMAIL });
  await renderWithTheme(<HouseholdSetup />);
};

beforeEach(() => {
  freshDb();
  resetRouter();
  resetHousehold();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  setupCheckMock.checkProject.mockClear();
});

it('from the first screen to the invite, with the app closed after every step', async () => {
  await renderWithTheme(<HouseholdHome />);
  await press('household-set-up');
  expect(router.push).toHaveBeenCalledWith('/household/setup');

  await openSetup();
  await press('setup-before-done');
  await openSetup();
  await type('connect-config', CONFIG);
  await press('connect-check');
  await seen('account-name');
  await openSetup();
  await type('account-name', ' Olga ');
  await type('account-email', EMAIL);
  await type('account-password', PASSWORD);
  await press('account-submit');
  await seen('verify-check');
  await openSetup();
  await press('verify-check');
  await screen.findByText(/^Not confirmed yet/);
  confirmAddress(EMAIL);
  await press('verify-check');

  // The words are the same after coming back: they were saved before the household was created.
  await seen('six-words');
  const words = secureStore.get('household_words')!;
  await openSetup();
  await seen('six-words');
  words.split(' ').forEach((word, index) => expect(screen.getByText(`${index + 1}  ${word}`)).toBeTruthy());
  await press('words-copy');
  expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith(words);
  await press('key-continue');

  await openSetup();
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await press('invite-share');
  const household = householdRepository.get()!;
  expect(readInvite((share.mock.calls[0][0] as { message: string }).message)).toEqual({
    ok: true, invite: { project: PROJECT, ownerPublicKey: household.ownerPublicKey },
  });
  await press('invite-continue');
  expect(router.back).toHaveBeenCalled();
  expect(setupProgress.get()).toBeNull();
  expect(household).toMatchObject({
    projectId: PROJECT.projectId, status: 'connected', myRole: 'owner', myUid: 'olga', ownerUid: 'olga', myName: 'Olga', myEmail: EMAIL, keyVersion: 1,
  });
  expect(await project.cloud.as('olga').getHousehold()).toMatchObject({ ownerUid: 'olga', monthStartDay: 1 });
  // Nothing secret outside the secure storage.
  expect(JSON.stringify(household)).not.toContain(words.split(' ')[0]);
});

describe('connecting the project', () => {
  it('names what is missing in the pasted text, and shows the rest in the fields', async () => {
    await startAt('connect');
    await type('connect-config', `apiKey: "${PROJECT.apiKey}", projectId: "${PROJECT.projectId}"`);
    await press('connect-check');
    await screen.findByText('Missing or not right: App ID');
    await press('connect-way-fields');
    expect(screen.getByTestId('connect-apiKey').props.value).toBe(PROJECT.apiKey);
    await type('connect-appId', ` ${PROJECT.appId} `);
    await press('connect-check');
    await seen('account-name');
    expect(setupProgress.get()?.project).toEqual(PROJECT);
  });

  it('shows what to fix, with the way there, and goes on when it is fixed', async () => {
    project.check = { ...READY, signIn: 'off', database: 'missing', rules: 'unknown' };
    await startAt('connect');
    await type('connect-config', CONFIG);
    await press('connect-check');
    await seen('check-database');
    await press('check-open-sign-in');
    expect(Linking.openURL).toHaveBeenLastCalledWith(`https://console.firebase.google.com/project/${PROJECT.projectId}/authentication/providers`);
    await press('check-open-database');
    expect(Linking.openURL).toHaveBeenLastCalledWith(expect.stringMatching(/\/firestore$/));

    project.check = { ...READY, rules: 'open' };
    await press('check-again');
    await seen('check-open');
    await press('setup-copy-rules');
    await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith(RULES_TEXT));
    expect(Linking.openURL).toHaveBeenLastCalledWith(expect.stringMatching(/\/firestore\/rules$/));

    project.check = READY;
    await press('check-again');
    await seen('account-name');
  });

  it('a wrong key can be changed', async () => {
    project.check = { project: 'wrong-key', signIn: 'unknown', database: 'unknown', rules: 'unknown' };
    await startAt('connect');
    await type('connect-config', CONFIG);
    await press('connect-check');
    await seen('check-key');
    await press('check-change');
    expect(screen.getByTestId('connect-apiKey').props.value).toBe(PROJECT.apiKey);
  });

  it('goes on looking by itself while only the rules are missing', async () => {
    jest.useFakeTimers();
    project.check = { ...READY, rules: 'missing' };
    await startAt('connect');
    await type('connect-config', CONFIG);
    await press('connect-check');
    await seen('check-rules');
    project.check = READY;
    await act(async () => jest.advanceTimersByTimeAsync(10_000));
    await seen('account-name');
    expect(setupCheckMock.checkProject).toHaveBeenCalledTimes(2);
  });

  it('without the internet it does not blame the project', async () => {
    project.cloud.offline = true;
    await startAt('connect');
    await type('connect-config', CONFIG);
    await press('connect-check');
    expect((await problem()).getByText("You're offline")).toBeTruthy();
    expect(setupProgress.get()?.step).toBe('connect');
  });
});

describe('the account', () => {
  it.each([
    ['', EMAIL, PASSWORD, 'Your name is missing'],
    ['Olga', 'olga', PASSWORD, 'This is not an email address'],
    ['Olga', EMAIL, 'short', 'The password is too short'],
  ])('checks "%s", "%s", "%s" before it asks Firebase', async (name, email, password, expected) => {
    await startAt('account');
    await type('account-name', name);
    await type('account-email', email);
    await type('account-password', password);
    await press('account-submit');
    expect((await problem()).getByText(expected)).toBeTruthy();
    expect(project.accounts.size).toBe(0);
  });

  it('an account from an earlier try can be used', async () => {
    addAccount(EMAIL);
    await startAt('account');
    await type('account-password', PASSWORD);
    await press('account-submit');
    expect((await problem()).getByText('This email already has an account')).toBeTruthy();
    await press('account-switch');
    await type('account-password', 'something else');
    await press('account-submit');
    expect((await problem()).getByText('Wrong email or password')).toBeTruthy();
    await press('account-forgot');
    expect(router.push).toHaveBeenCalledWith('/household/forgot');
    await type('account-password', PASSWORD);
    await press('account-submit');
    await seen('six-words');
  });

  it('an unconfirmed one goes back to the email, which can be sent again or changed', async () => {
    project.accounts.set(EMAIL, { password: PASSWORD, confirmed: false });
    await startAt('account');
    await press('account-switch');
    await type('account-password', PASSWORD);
    await press('account-submit');
    await seen('verify-send');
    await press('verify-send');
    await screen.findByText(/^Sent\./);
    expect(project.emails).toEqual([`confirm ${EMAIL}`]);
    await press('verify-other');
    expect(screen.getByTestId('account-email').props.value).toBe(EMAIL);
  });
});

describe('the key', () => {
  beforeEach(() => {
    addAccount(EMAIL);
    project.signedIn = EMAIL;
  });

  it('continues after the connection broke', async () => {
    project.cloud.offline = true;
    await startAt('key');
    await problem();
    const words = secureStore.get('household_words');
    expect(householdRepository.get()).toBeNull();
    project.cloud.offline = false;
    await press('key-retry');
    await seen('six-words');
    expect(secureStore.get('household_words')).toBe(words);
  });

  it('says when the project belongs to another household', async () => {
    await project.cloud.as('bob').createHousehold({ displayName: 'Bob', monthStartDay: 1, keyCheck: 'x', ownerPublicKey: 'ab' });
    await startAt('key');
    expect((await problem()).getByText('This project already has a household')).toBeTruthy();
    expect(householdRepository.get()).toBeNull();
  });
});

describe('coming back to an unfinished setup', () => {
  it.each<[SetupStep, number]>([['before', 1], ['connect', 2], ['account', 3], ['verify', 3], ['key', 4], ['invite', 5]])(
    'after "%s" it continues with step %d',
    async (step, number) => {
      setupProgress.start({ as: 'owner', step, project: PROJECT });
      await renderWithTheme(<HouseholdHome />);
      expect(screen.getByText(`Continue with step ${number}`)).toBeTruthy();
      expect(screen.queryAllByTestId(/^setup-step-\d-done$/)).toHaveLength(number - 1);
      // From step 4 on there may be a household.
      expect(screen.queryByTestId('setup-start-over') !== null).toBe(number < 4);
      await press('setup-continue');
      expect(router.push).toHaveBeenCalledWith('/household/setup');
    }
  );

  it('"Start over" forgets the project and the sign-in, also without the internet', async () => {
    addAccount(EMAIL);
    project.signedIn = EMAIL;
    secureStore.set('household_session', 'x');
    setupProgress.start({ as: 'owner', step: 'account' });
    await renderWithTheme(<HouseholdHome />);
    await press('setup-start-over');
    await seen('household-set-up');
    expect(setupProgress.get()).toBeNull();
    expect(secureStore.size).toBe(0);
  });
});

it('the rules to copy are the rules of the repository, and the guide opens', async () => {
  const file = fs.readFileSync(path.join(__dirname, '../../firebase/firestore.rules'), 'utf8').replace(/\r\n/g, '\n');
  expect(RULES_TEXT).toBe(file);
  await startAt('before');
  await press('setup-copy-rules');
  await screen.findByText('Security rules copied');
  await press('setup-guide');
  expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(/\/docs\/HOUSEHOLD_SETUP\.md$/));
});

it('the first screen also leads to joining and to a new phone', async () => {
  await renderWithTheme(<HouseholdHome />);
  await press('household-join');
  await press('household-new-phone');
  expect(router.push.mock.calls).toEqual([['/join'], ['/household/new-phone']]);
});

it('"Reset all data" also forgets an unfinished setup', async () => {
  setupProgress.start({ as: 'owner', step: 'account', project: PROJECT });
  await renderWithTheme(<HouseholdHome />);
  await act(() => resetService.resetAllData());
  expect(screen.getByTestId('household-set-up')).toBeTruthy();
});

it('sends a link for a new password without saying whether there is an account', async () => {
  setupProgress.start({ as: 'owner', step: 'account', project: PROJECT, email: EMAIL });
  await renderWithTheme(<ForgotPassword />);
  await press('forgot-send');
  await seen('forgot-sent');
  expect(project.emails).toEqual([`password ${EMAIL}`]);
  project.cloud.offline = true;
  await type('forgot-email', 'other@example.com');
  await press('forgot-send');
  await problem();
  expect(screen.queryByTestId('forgot-sent')).toBeNull();
  await press('forgot-back');
  expect(router.back).toHaveBeenCalled();
});
