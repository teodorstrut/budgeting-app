/**
 * Root layout (app/_layout.tsx): opens the database before anything is shown, hides the splash screen,
 * shows a failure screen if the database cannot be opened, and keeps Google Sheets auto sync running.
 * The Google Sheets service is excluded from coverage and replaced here by a stand-in.
 */
import React from 'react';
import { AppState, Platform } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import RootLayout from '@/app/_layout';
import db, { initDbConnection } from '@/database/connection';
import { autoSyncService } from '@/services/autoSyncService';
import { categoryRepository } from '@/database/repositories/categoryRepository';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { setSetting } from '../support/factories';

// Same as every screen test, with a Stack that shows something, so "the app is on screen" can be seen.
let mockStackProps: any = null;
jest.mock('expo-router', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    ...require('@/tests/support/router').expoRouterMock,
    Stack: (props: any) => {
      mockStackProps = props;
      return React.createElement(Text, null, 'App content');
    },
  };
});
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: jest.fn(),
}));

jest.mock('@/services/autoSyncService', () => ({
  autoSyncService: {
    registerBackgroundAutoSync: jest.fn(),
    handleAppBecameActive: jest.fn(),
  },
}));

// The layout opens the database with a dynamic import. Jest cannot run a native dynamic import, so
// jest.config.js adds a test-only plugin that turns it into a require() (tests/support/dynamicImportToRequire.js).

// Imports run before this line: whether the splash screen was held during module start-up.
const splashHeldAtStartUp = jest.mocked(SplashScreen.preventAutoHideAsync).mock.calls.length;

const initConnection = jest.mocked(initDbConnection);
const registerBackground = jest.mocked(autoSyncService.registerBackgroundAutoSync);
const becameActive = jest.mocked(autoSyncService.handleAppBecameActive);
const hideSplash = jest.mocked(SplashScreen.hideAsync);

// Every AppState subscription made while a test runs (React Native and other libraries subscribe too).
let subscriptions: { listener: (state: string) => void; remove: jest.Mock }[];

/** Tells every subscriber the app changed state, and reports whether the layout reacted (it asks for a sync check). */
const changeAppState = async (state: string) => {
  becameActive.mockClear();
  await act(async () => subscriptions.forEach(({ listener }) => listener(state)));
  return becameActive.mock.calls.length;
};

/** The subscription the layout made: the one that asks for a sync check when the app is foregrounded. */
const layoutSubscription = async () => {
  for (const subscription of subscriptions) {
    becameActive.mockClear();
    await act(async () => subscription.listener('active'));
    if (becameActive.mock.calls.length > 0) {
      becameActive.mockClear();
      return subscription;
    }
  }
  throw new Error('The layout did not subscribe to the app state');
};

/** Text exactly as written: the default matcher collapses line breaks and runs of spaces. */
const rawText = (text: string | RegExp) => screen.getByText(text, { normalizer: (value) => value });

beforeEach(() => {
  // No tables yet: opening the database in the layout is what creates them.
  freshDb({ schema: false });
  mockStackProps = null;
  subscriptions = [];
  initConnection.mockReset().mockResolvedValue(undefined);
  registerBackground.mockReset().mockResolvedValue(true);
  becameActive.mockReset().mockResolvedValue(undefined);
  hideSplash.mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, listener: (state: string) => void) => {
    const subscription = { listener, remove: jest.fn() };
    subscriptions.push(subscription);
    return { remove: subscription.remove };
  }) as any);
});

const renderLayout = async () => {
  const utils = await render(<RootLayout />);
  return utils;
};

/** A start-up that can be finished by the test. */
const holdDatabaseOpening = () => {
  let finish!: () => void;
  let fail!: (reason: unknown) => void;
  initConnection.mockImplementation(
    () =>
      new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      })
  );
  return { finish: () => act(async () => finish()), fail: (reason: unknown) => act(async () => fail(reason)) };
};

it('holds the splash screen while the app starts', () => {
  expect(splashHeldAtStartUp).toBe(1);
});

describe('Root layout: starting the database', () => {
  it('shows nothing until the database is ready, then the app, and hides the splash screen', async () => {
    const opening = holdDatabaseOpening();
    const { toJSON } = await renderLayout();
    expect(toJSON()).toBeNull();
    expect(screen.queryByText('App content')).toBeNull();
    expect(hideSplash).not.toHaveBeenCalled();

    await opening.finish();
    expect(screen.getByText('App content')).toBeTruthy();
    expect(hideSplash).toHaveBeenCalledTimes(1);
  });

  it('opens the connection, then creates the tables and the default categories', async () => {
    expect(() => categoryRepository.getAll()).toThrow(); // no tables before the layout runs
    await renderLayout();
    expect(initConnection).toHaveBeenCalledTimes(1);
    expect(categoryRepository.getAll().length).toBeGreaterThan(0);
    expect(db.getFirstSync(`SELECT name FROM sqlite_master WHERE name = 'transactions'`)).toEqual({ name: 'transactions' });
    expect(screen.getByText('App content')).toBeTruthy();
  });

  it('does not create the tables before the connection is open', async () => {
    const opening = holdDatabaseOpening();
    await renderLayout();
    expect(() => categoryRepository.getAll()).toThrow();
    await opening.finish();
    expect(categoryRepository.getAll().length).toBeGreaterThan(0);
  });
});

describe('Root layout: theme', () => {
  it('uses the stored light theme for the stack background', async () => {
    // Tables must exist before the layout runs for the stored scheme to be there at the first render.
    freshDb({ seed: false });
    setSetting('theme', 'light');
    initConnection.mockResolvedValue(undefined);
    await render(<RootLayout />);
    expect(mockStackProps.screenOptions.headerShown).toBe(false);
    expect(mockStackProps.screenOptions.contentStyle).toEqual({ backgroundColor: themes.light.colors.surface });
  });

  it('uses the stored dark theme for the stack background', async () => {
    freshDb({ seed: false });
    setSetting('theme', 'dark');
    await render(<RootLayout />);
    expect(mockStackProps.screenOptions.contentStyle).toEqual({ backgroundColor: themes.dark.colors.surface });
  });
});

describe('Root layout: database failure', () => {
  let consoleError: jest.SpyInstance;
  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('shows the failure screen with the error name, message and stack instead of the app', async () => {
    const error = new Error('disk is full');
    error.stack = 'Error: disk is full\n    at open (db.ts:1)';
    initConnection.mockRejectedValue(error);
    await renderLayout();
    expect(screen.getByText('Database failed to open')).toBeTruthy();
    expect(rawText('Error: disk is full\n\nError: disk is full\n    at open (db.ts:1)')).toBeTruthy();
    expect(screen.queryByText('App content')).toBeNull();
    expect(consoleError).toHaveBeenCalledWith('[DB] Fatal init error:', error);
  });

  it('names the kind of error, for example a custom error name', async () => {
    const error = new TypeError('bad key');
    initConnection.mockRejectedValue(error);
    await renderLayout();
    expect(rawText(/^TypeError: bad key\n\n/)).toBeTruthy();
  });

  it('shows just the name and message when the error has no stack', async () => {
    const error = new Error('no stack here');
    delete (error as { stack?: string }).stack;
    initConnection.mockRejectedValue(error);
    await renderLayout();
    expect(rawText('Error: no stack here\n\n')).toBeTruthy();
  });

  it('shows the text of a failure that is not an Error', async () => {
    initConnection.mockRejectedValue('keystore unavailable');
    await renderLayout();
    expect(screen.getByText('Database failed to open')).toBeTruthy();
    expect(screen.getByText('keystore unavailable')).toBeTruthy();
  });

  it('also fails when creating the tables fails, and shows that error', async () => {
    // freshDb({ schema: false }) is the state here; a closed database breaks createTables.
    jest.spyOn(db, 'execSync').mockImplementation(() => {
      throw new Error('schema broke');
    });
    await renderLayout();
    expect(screen.getByText('Database failed to open')).toBeTruthy();
    expect(rawText(/^Error: schema broke\n\n/)).toBeTruthy();
  });

  it('hides the splash screen so the failure screen can be seen', async () => {
    initConnection.mockRejectedValue(new Error('boom'));
    await renderLayout();
    expect(hideSplash).toHaveBeenCalledTimes(1);
  });

  it('does not start auto sync when the database failed to open', async () => {
    initConnection.mockRejectedValue(new Error('boom'));
    await renderLayout();
    expect(registerBackground).not.toHaveBeenCalled();
    expect(becameActive).not.toHaveBeenCalled();
    expect(await changeAppState('active')).toBe(0);
  });
});

describe('Root layout: auto sync', () => {
  it('does not start auto sync before the database is ready', async () => {
    const opening = holdDatabaseOpening();
    await renderLayout();
    expect(registerBackground).not.toHaveBeenCalled();
    expect(becameActive).not.toHaveBeenCalled();
    expect(await changeAppState('active')).toBe(0);
    await opening.finish();
  });

  it('once ready registers background auto sync once and runs a sync check', async () => {
    await renderLayout();
    expect(registerBackground).toHaveBeenCalledTimes(1);
    expect(becameActive).toHaveBeenCalledTimes(1);
    await layoutSubscription(); // the layout listens to app state changes
  });

  it('runs a sync check every time the app comes back to the foreground', async () => {
    await renderLayout();
    becameActive.mockClear();
    expect(await changeAppState('active')).toBe(1);
    expect(await changeAppState('active')).toBe(1);
  });

  it('ignores the app going to the background or becoming inactive', async () => {
    await renderLayout();
    expect(await changeAppState('background')).toBe(0);
    expect(await changeAppState('inactive')).toBe(0);
  });

  it('stops listening to the app state when the layout is removed', async () => {
    const { unmount } = await renderLayout();
    const { remove } = await layoutSubscription();
    expect(remove).not.toHaveBeenCalled();
    await unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('keeps running when registering background sync fails', async () => {
    registerBackground.mockRejectedValue(new Error('no permission'));
    await renderLayout();
    expect(screen.getByText('App content')).toBeTruthy();
    expect(screen.queryByText('Database failed to open')).toBeNull();
  });

  it('keeps running when a sync check fails, on start and when the app is foregrounded', async () => {
    becameActive.mockRejectedValue(new Error('offline'));
    await renderLayout();
    expect(await changeAppState('active')).toBe(1);
    expect(becameActive).toHaveBeenCalledTimes(1);
    expect(screen.getByText('App content')).toBeTruthy();
  });
});

describe('Root layout: web', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'web');
    freshDb({ seed: false }); // on the web the database is not opened here, and the theme still reads settings
  });

  it('shows the app immediately, without opening the native database', async () => {
    await renderLayout();
    expect(screen.getByText('App content')).toBeTruthy();
    expect(initConnection).not.toHaveBeenCalled();
  });

  it('does not touch the splash screen or auto sync', async () => {
    await renderLayout();
    expect(hideSplash).not.toHaveBeenCalled();
    expect(registerBackground).not.toHaveBeenCalled();
    expect(becameActive).not.toHaveBeenCalled();
    expect(await changeAppState('active')).toBe(0);
  });
});
