/**
 * Settings screen (app/settings.tsx): appearance, the monthly cycle, links to other settings screens,
 * the developer tools and the reset-all-data danger zone.
 * Behaviour reference: docs/MANUAL_TESTING.md (Settings).
 */
import React from 'react';
import { Alert, Platform } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import Settings from '@/app/settings';
import { categoryRepository } from '@/database/repositories/categoryRepository';
import { transactionRepository } from '@/database/repositories/transactionRepository';
import { budgetRepository } from '@/database/repositories/budgetRepository';
import { seedMockData } from '@/database/mockData';
import { householdRepository } from '@/database/repositories/householdRepository';
import { householdChanges } from '@/services/household/changes';
import { resetService } from '@/services/resetService';
import { settingsService } from '@/services/settingsService';
import db from '@/database/connection';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeBudget, makeCategory, makeTransaction } from '../support/factories';
import { router, resetRouter } from '../support/router';
import { renderWithTheme } from '../support/render';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

const mockDeleteSecret = jest.fn(async (_name: string) => {});
jest.mock('expo-secure-store', () => ({ deleteItemAsync: (name: string) => mockDeleteSecret(name) }));

// The demo-data generator is real by default; a few tests make it fail.
jest.mock('@/database/mockData', () => ({ seedMockData: jest.fn() }));

const realSeedMockData: typeof seedMockData = jest.requireActual('@/database/mockData').seedMockData;

const dark = themes.dark.colors;
const light = themes.light.colors;

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  jest.mocked(seedMockData).mockReset().mockImplementation(realSeedMockData);
});

// ---- helpers ----------------------------------------------------------------------------------

const renderScreen = (scheme: 'light' | 'dark' = 'dark') => renderWithTheme(<Settings />, { scheme });
const spyOnAlert = () => jest.spyOn(Alert, 'alert').mockImplementation(() => {});

/** Presses the confirm button (second button) of the dialog opened by the last Alert.alert call. */
const confirmAlert = async (alert: jest.SpyInstance) => {
  const buttons = alert.mock.calls[alert.mock.calls.length - 1][2];
  await act(async () => {
    buttons[1].onPress();
  });
};

/** The day picker sheet is always mounted; its pointerEvents says if it is open. */
const dayPickerOpen = () => {
  let node: any = screen.getByText('Select Day');
  while (node && node.props.pointerEvents === undefined) node = node.parent;
  return node?.props.pointerEvents === 'auto';
};

const count = (table: string): number => db.getFirstSync(`SELECT COUNT(*) AS n FROM ${table}`).n;

// ---- the page ---------------------------------------------------------------------------------

describe('Settings screen: layout and navigation', () => {
  it('shows the sections and what each one is for', async () => {
    await renderScreen();
    expect(screen.getAllByText('Settings')).toHaveLength(2); // header and page title
    expect(screen.getByText('Configure your workspace and financial flow.')).toBeTruthy();
    expect(screen.getByText('Preferences')).toBeTruthy();
    expect(screen.getByText('Appearance')).toBeTruthy();
    expect(screen.getByText('Switch between visual modes')).toBeTruthy();
    expect(screen.getByText('Monthly Cycle')).toBeTruthy();
    expect(screen.getByText('When your budget period begins')).toBeTruthy();
    expect(screen.getByText('Danger Zone')).toBeTruthy();
    expect(screen.getByText('Reset all data')).toBeTruthy();
    expect(
      screen.getByText('This action is not reversible. By using this button you will erase all of your financial data.')
    ).toBeTruthy();
  });

  it('goes back from the header', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('opens Manage Categories', async () => {
    await renderScreen();
    expect(screen.getByText('Create, edit, and remove categories')).toBeTruthy();
    await fireEvent.press(screen.getByText('Manage Categories'));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/manage-categories');
  });

  it('opens Backup and Restore, and suggests it before a reset', async () => {
    await renderScreen();
    expect(screen.getByText('Save everything to a file, or bring it back')).toBeTruthy();
    expect(screen.getByText('Export a backup first if you may want your data back.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('settings-backup'));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/backup');
  });

  it('opens the household cloud', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('settings-household'));
    expect(router.push).toHaveBeenCalledWith('/household');
  });

  it('does not offer a backup on the web, which stores nothing', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    await renderScreen();
    expect(screen.queryByTestId('settings-backup')).toBeNull();
    expect(screen.queryByText(/Export a backup first/)).toBeNull();
  });

  it('paints the page in the surface colour of the current theme', async () => {
    await renderScreen('light');
    expect(screen.getAllByText('Settings')[1]).toHaveStyle({ color: light.onSurface });
  });
});

// ---- appearance -------------------------------------------------------------------------------

describe('Settings screen: appearance', () => {
  it('marks the stored theme as selected', async () => {
    await renderScreen('dark');
    expect(screen.getByText('Dark')).toHaveStyle({ color: dark.onPrimary });
    expect(screen.getByText('Light')).toHaveStyle({ color: dark.onSurfaceVariant });
    expect(screen.getByText('Dark').parent).toHaveStyle({ backgroundColor: dark.primary });
    expect(screen.getByText('Light').parent).toHaveStyle({ backgroundColor: 'transparent' });
  });

  it('marks Light as selected when the stored theme is light', async () => {
    await renderScreen('light');
    expect(screen.getByText('Light')).toHaveStyle({ color: light.onPrimary });
    expect(screen.getByText('Light').parent).toHaveStyle({ backgroundColor: light.primary });
    expect(screen.getByText('Dark').parent).toHaveStyle({ backgroundColor: 'transparent' });
  });

  it('switches to the light theme at once and remembers it', async () => {
    await renderScreen('dark');
    await fireEvent.press(screen.getByText('Light'));
    expect(screen.getAllByText('Settings')[1]).toHaveStyle({ color: light.onSurface });
    expect(screen.getByText('Light').parent).toHaveStyle({ backgroundColor: light.primary });
    expect(settingsService.getSetting('theme')).toBe('light');
  });

  it('switches back to the dark theme and remembers it', async () => {
    await renderScreen('light');
    await fireEvent.press(screen.getByText('Dark'));
    expect(screen.getAllByText('Settings')[1]).toHaveStyle({ color: dark.onSurface });
    expect(settingsService.getSetting('theme')).toBe('dark');
  });

  it('comes back in the chosen theme the next time the screen opens', async () => {
    const first = await renderScreen('dark');
    await fireEvent.press(screen.getByText('Light'));
    await first.unmount();
    await renderWithTheme(<Settings />, { scheme: settingsService.getSetting('theme') as 'light' });
    expect(screen.getByText('Light').parent).toHaveStyle({ backgroundColor: light.primary });
  });
});

// ---- monthly cycle ----------------------------------------------------------------------------

describe('Settings screen: month start day', () => {
  const activeLabel = (label: string) => expect(screen.getByText(label)).toHaveStyle({ color: dark.onPrimary });
  const inactiveLabel = (label: string) => expect(screen.getByText(label)).toHaveStyle({ color: dark.onSurfaceVariant });

  it('starts on the 1st when nothing is stored, with Custom offered', async () => {
    await renderScreen();
    activeLabel('1st');
    inactiveLabel('15th');
    inactiveLabel('25th');
    inactiveLabel('Custom');
  });

  it('shows the stored day: a preset is highlighted', async () => {
    settingsService.setMonthStartDay(25);
    await renderScreen();
    activeLabel('25th');
    inactiveLabel('1st');
    inactiveLabel('Custom');
  });

  it('shows a stored day that is not a preset on the custom button, highlighted', async () => {
    settingsService.setMonthStartDay(20);
    await renderScreen();
    activeLabel('20th');
    inactiveLabel('1st');
    inactiveLabel('15th');
    inactiveLabel('25th');
    expect(screen.queryByText('Custom')).toBeNull();
  });

  it.each([
    ['15th', 15],
    ['25th', 25],
    ['1st', 1],
  ])('choosing %s stores day %i and highlights it', async (label, day) => {
    if (day === 1) settingsService.setMonthStartDay(15); // so that 1st is a change
    await renderScreen();
    await fireEvent.press(screen.getByText(label));
    expect(settingsService.getMonthStartDay()).toBe(day);
    activeLabel(label);
  });

  it('opens the day picker from Custom, with the current day highlighted', async () => {
    settingsService.setMonthStartDay(25);
    await renderScreen();
    expect(dayPickerOpen()).toBe(false);
    await fireEvent.press(screen.getByText('Custom'));
    expect(dayPickerOpen()).toBe(true);
    expect(screen.getByText('Select Day')).toBeTruthy();
    expect(screen.getByText('25', { exact: true })).toHaveStyle({ color: dark.onPrimary });
    expect(screen.getByText('24', { exact: true })).toHaveStyle({ color: dark.onSurfaceVariant });
  });

  it('offers days 1 to 28 only', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByText('Custom'));
    expect(screen.getByText('1', { exact: true })).toBeTruthy();
    expect(screen.getByText('28', { exact: true })).toBeTruthy();
    expect(screen.queryByText('29', { exact: true })).toBeNull();
    expect(screen.queryByText('0', { exact: true })).toBeNull();
  });

  it('choosing a day in the picker stores it, closes the picker and names it on the custom button', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByText('Custom'));
    await fireEvent.press(screen.getByText('10', { exact: true }));
    expect(settingsService.getMonthStartDay()).toBe(10);
    expect(dayPickerOpen()).toBe(false);
    activeLabel('10th');
    inactiveLabel('1st');
  });

  it.each([
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [23, '23rd'],
    [28, '28th'],
  ])('names day %i "%s" on the custom button', async (day, label) => {
    await renderScreen();
    await fireEvent.press(screen.getByText('Custom'));
    await fireEvent.press(screen.getByText(String(day), { exact: true }));
    expect(settingsService.getMonthStartDay()).toBe(day);
    activeLabel(label);
  });

  it('choosing a preset day in the picker goes back to the preset button and Custom', async () => {
    settingsService.setMonthStartDay(20);
    await renderScreen();
    await fireEvent.press(screen.getByText('20th'));
    await fireEvent.press(screen.getByText('15', { exact: true }));
    expect(settingsService.getMonthStartDay()).toBe(15);
    activeLabel('15th');
    inactiveLabel('Custom');
  });

  it('closes the picker with Done and keeps the day', async () => {
    settingsService.setMonthStartDay(15);
    await renderScreen();
    await fireEvent.press(screen.getByText('Custom'));
    await fireEvent.press(screen.getByText('Done'));
    expect(dayPickerOpen()).toBe(false);
    expect(settingsService.getMonthStartDay()).toBe(15);
    activeLabel('15th');
  });

  it('closes the picker when the backdrop is pressed and keeps the day', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByText('Custom'));
    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(dayPickerOpen()).toBe(false);
    expect(settingsService.getMonthStartDay()).toBe(1);
  });
});

// ---- developer tools --------------------------------------------------------------------------

describe('Settings screen: developer tools', () => {
  it('shows the developer tools in a development build', async () => {
    await renderScreen();
    expect(screen.getByText('Developer Tools')).toBeTruthy();
    expect(screen.getByText('Dev-build only — not shown in production.')).toBeTruthy();
    expect(screen.getByText('Load mock data')).toBeTruthy();
  });

  it('does not show them in a release build', async () => {
    jest.replaceProperty(global as any, '__DEV__', false);
    await renderScreen();
    expect(screen.queryByText('Developer Tools')).toBeNull();
    expect(screen.queryByText('Load mock data')).toBeNull();
    expect(screen.getByText('Danger Zone')).toBeTruthy();
  });

  it('asks before replacing the data, and does nothing until the user agrees', async () => {
    const alert = spyOnAlert();
    makeCategory({ name: 'Mine' });
    await renderScreen();
    await fireEvent.press(screen.getByText('Load mock data'));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][0]).toBe('Load mock data');
    expect(alert.mock.calls[0][1]).toBe(
      'This replaces all current categories, transactions, and budgets with generated sample data for local testing.'
    );
    const buttons = alert.mock.calls[0][2]!;
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toMatchObject({ text: 'Cancel', style: 'cancel' });
    expect(buttons[1]).toMatchObject({ text: 'Load Mock Data', style: 'destructive' });
    expect(seedMockData).not.toHaveBeenCalled();
    expect(categoryRepository.getAll().map((c) => c.name)).toEqual(['Mine']);
    expect(screen.queryByText(/^Loaded /)).toBeNull();
  });

  it('replaces the data with sample data and says how much was loaded', async () => {
    const alert = spyOnAlert();
    makeBudget(makeCategory({ name: 'Mine' }), 10);
    makeTransaction({ note: 'My own' });
    await renderScreen();
    await fireEvent.press(screen.getByText('Load mock data'));
    await confirmAlert(alert);

    expect(categoryRepository.getAll().some((c) => c.name === 'Mine')).toBe(false);
    expect(transactionRepository.getAll().some((t) => t.note === 'My own')).toBe(false);
    expect(count('categories')).toBe(25); // 20 expense and 5 income
    expect(count('transactions')).toBeGreaterThanOrEqual(120); // 6 months of 20 to 40
    expect(count('budgets')).toBeGreaterThan(0);
    expect(
      screen.getByText(
        `Loaded 25 categories, ${count('transactions')} transactions, ${budgetRepository.getAll().length} budgets.`
      )
    ).toBeTruthy();
    expect(alert).toHaveBeenCalledTimes(1); // no failure message
  });

  it('shows what the generator reported', async () => {
    jest.mocked(seedMockData).mockReturnValue({ categories: 3, transactions: 7, budgets: 1 });
    const alert = spyOnAlert();
    await renderScreen();
    await fireEvent.press(screen.getByText('Load mock data'));
    await confirmAlert(alert);
    expect(screen.getByText('Loaded 3 categories, 7 transactions, 1 budgets.')).toBeTruthy();
  });

  it('shows the generator error in an alert when loading fails', async () => {
    jest.mocked(seedMockData).mockImplementation(() => {
      throw new Error('disk is full');
    });
    const alert = spyOnAlert();
    await renderScreen();
    await fireEvent.press(screen.getByText('Load mock data'));
    await confirmAlert(alert);
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenLastCalledWith('Mock data failed', 'disk is full');
    expect(screen.queryByText(/^Loaded /)).toBeNull();
  });

  it('uses a generic message when something that is not an error is thrown', async () => {
    jest.mocked(seedMockData).mockImplementation(() => {
      throw 'boom';
    });
    const alert = spyOnAlert();
    await renderScreen();
    await fireEvent.press(screen.getByText('Load mock data'));
    await confirmAlert(alert);
    expect(alert).toHaveBeenLastCalledWith('Mock data failed', 'An unexpected error occurred.');
  });

  it('does nothing when the confirmation arrives in a release build', async () => {
    const alert = spyOnAlert();
    await renderScreen();
    await fireEvent.press(screen.getByText('Load mock data'));
    jest.replaceProperty(global as any, '__DEV__', false);
    await confirmAlert(alert);
    expect(seedMockData).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Loaded /)).toBeNull();
    expect(alert).toHaveBeenCalledTimes(1);
  });
});

// ---- reset all data ---------------------------------------------------------------------------

describe('Settings screen: reset all data', () => {
  const fillDatabase = () => {
    const cat = makeCategory({ name: 'Mine' });
    makeTransaction({ categoryId: cat, note: 'My own' });
    makeBudget(cat, 50);
    settingsService.setMonthStartDay(15);
  };

  it('asks for confirmation, and changes nothing until the user agrees', async () => {
    const alert = spyOnAlert();
    fillDatabase();
    await renderScreen();
    await fireEvent.press(screen.getByText('Reset all data'));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][0]).toBe('Reset all data');
    expect(alert.mock.calls[0][1]).toBe(
      'This action is not reversible. By using this button you will erase all of your financial data.'
    );
    const buttons = alert.mock.calls[0][2]!;
    expect(buttons[0]).toMatchObject({ text: 'Cancel', style: 'cancel' });
    expect(buttons[1]).toMatchObject({ text: 'Reset', style: 'destructive' });
    expect(count('categories')).toBe(1);
    expect(count('transactions')).toBe(1);
    expect(screen.queryByText('Database reset successfully.')).toBeNull();
  });

  it.each<['owner' | 'member', boolean]>([['owner', true], ['member', false]])('says what a reset means in a household: %s', async (myRole, needsWords) => {
    const alert = spyOnAlert();
    householdRepository.save({ projectId: 'p', apiKey: 'k', appId: 'a', status: 'connected', myRole });
    householdChanges.notify();
    await renderScreen();
    await fireEvent.press(screen.getByText('Reset all data'));
    const text = alert.mock.calls[0][1]!;
    expect(text).toContain('This clears this phone only. You stay in the household and sign in again afterwards.');
    expect(text.includes('You need your six words.')).toBe(needsWords);
  });

  it('erases the data and brings back the five starter categories', async () => {
    const alert = spyOnAlert();
    fillDatabase();
    await renderScreen();
    await fireEvent.press(screen.getByText('Reset all data'));
    await confirmAlert(alert);

    expect(
      categoryRepository.getAll().map((c) => `${c.emoji} ${c.name} (${c.type})`)
    ).toEqual([
      '🍎 Groceries (expense)',
      '🏠 Rent (expense)',
      '💡 Utilities (expense)',
      '🍽️ Dining Out (expense)',
      '🚗 Transport (expense)',
    ]);
    expect(count('transactions')).toBe(0);
    expect(count('budgets')).toBe(0);
    expect(screen.getByText('Database reset successfully.')).toBeTruthy();
    expect(alert).toHaveBeenCalledTimes(1); // no failure message
  });

  it('keeps the settings: month start day and theme', async () => {
    const alert = spyOnAlert();
    fillDatabase();
    await renderScreen('light');
    await fireEvent.press(screen.getByText('Reset all data'));
    await confirmAlert(alert);
    expect(settingsService.getMonthStartDay()).toBe(15);
    expect(settingsService.getSetting('theme')).toBe('light');
  });

  it('says why it failed when the data cannot be erased, and does not claim success', async () => {
    const alert = spyOnAlert();
    await renderScreen();
    db.execSync('DROP TABLE budgets');
    await fireEvent.press(screen.getByText('Reset all data'));
    await confirmAlert(alert);
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenLastCalledWith('Reset failed', 'no such table: budgets');
    expect(screen.queryByText('Database reset successfully.')).toBeNull();
  });

  it('forgets the household as well, and deletes its key and sign-in from secure storage', async () => {
    householdRepository.save({ projectId: 'p', apiKey: 'k', appId: 'a', status: 'connected' });
    mockDeleteSecret.mockClear();
    const alert = spyOnAlert();
    await renderScreen();
    await fireEvent.press(screen.getByText('Reset all data'));
    await confirmAlert(alert);
    expect(householdRepository.get()).toBeNull();
    expect(mockDeleteSecret.mock.calls.map(([name]) => name).sort()).toEqual([
      'household_joining_key', 'household_key', 'household_session', 'household_words',
    ]);
    expect(screen.getByText('Database reset successfully.')).toBeTruthy();
  });

  it('does not claim success when the household key could not be deleted', async () => {
    mockDeleteSecret.mockRejectedValueOnce(new Error('secure storage is locked'));
    const alert = spyOnAlert();
    await renderScreen();
    await fireEvent.press(screen.getByText('Reset all data'));
    await confirmAlert(alert);
    expect(alert).toHaveBeenLastCalledWith('Reset failed', 'secure storage is locked');
    expect(screen.queryByText('Database reset successfully.')).toBeNull();
  });

  it('uses a generic message when something that is not an error is thrown', async () => {
    const alert = spyOnAlert();
    jest.spyOn(resetService, 'resetAllData').mockImplementation(() => {
      throw 'boom';
    });
    await renderScreen();
    await fireEvent.press(screen.getByText('Reset all data'));
    await confirmAlert(alert);
    expect(alert).toHaveBeenLastCalledWith('Reset failed', 'An unexpected error occurred.');
    expect(screen.queryByText('Database reset successfully.')).toBeNull();
  });
});
