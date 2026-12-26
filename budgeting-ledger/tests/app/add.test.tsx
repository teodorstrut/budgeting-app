/**
 * Add / Edit Transaction screen (app/add.tsx): adds, edits and deletes a transaction with the
 * calculator keypad, the category picker and the date-time field.
 * Behaviour reference: docs/MANUAL_TESTING.md and the 300 ms delay in docs/GOTCHAS.md.
 */
import React from 'react';
import { Alert, Keyboard, StyleSheet, TextInput } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import AddTransaction from '@/app/add';
import { transactionService } from '@/services/transactionService';
import { categoryRepository } from '@/database/repositories/categoryRepository';
import { syncDeletionRepository } from '@/database/repositories/syncDeletionRepository';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeCategory, makeTransaction } from '../support/factories';
import { focusScreen } from '../support/focus';
import { stubAnimations } from '../support/animation';
import { router, resetRouter, setSearchParams } from '../support/router';
import { renderWithTheme } from '../support/render';
import { freezeTime, useEnglishLocale } from '../support/time';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

// The date picker is native: a stand-in that exposes its props and shows a marker while it is on screen.
let mockPickerProps: any = null;
jest.mock('@react-native-community/datetimepicker', () => {
  const { createElement } = require('react');
  const { Text } = require('react-native');
  const PickerStandIn = (props: any) => {
    mockPickerProps = props;
    return createElement(Text, { testID: 'date-picker' }, 'picker');
  };
  return { __esModule: true, default: PickerStandIn };
});

const colors = themes.dark.colors; // renderWithTheme defaults to the dark theme

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  stubAnimations();
  useEnglishLocale();
  freezeTime(2026, 3, 20, 12);
  mockPickerProps = null;
  jest.mocked(TextInput.prototype.focus).mockClear(); // the note field is the only TextInput on this screen
});

const NOW_ISO = () => new Date(2026, 2, 20, 12).toISOString();

const renderAdd = () => renderWithTheme(<AddTransaction />);

/** Presses calculator keys by name: digits, '.', '+', '-', '*', '/', 'backspace', 'done'. */
const press = async (...keys: string[]) => {
  for (const key of keys) {
    await fireEvent.press(screen.getByTestId(`key-${key}`));
  }
};

/** The bottom sheet around an element. A sheet is open while it lets touches through (pointerEvents 'auto'). */
const sheetAround = (inside: ReturnType<typeof screen.getByText>) => {
  let node: any = inside;
  while (node && node.props.pointerEvents === undefined) node = node.parent;
  return node;
};
const calculatorOpen = () => sheetAround(screen.getByTestId('calculator-display')).props.pointerEvents === 'auto';
const picker = () => sheetAround(screen.getByText('Choose Category'));
const pickerOpen = () => picker().props.pointerEvents === 'auto';

/** The category chip inside the picker (the same name can also be shown in the category field). */
const chip = (label: string) => within(picker()).getByText(label);
const categoryField = () => within(screen.getByTestId('category-field'));
const openPicker = () => fireEvent.press(screen.getByTestId('category-field'));

/** Padding below the form: the calculator's height while it is open, otherwise a fixed margin. */
const bottomPadding = () => {
  let node: any = screen.getByText('Add Transaction', { includeHiddenElements: true }) ?? null;
  while (node && !node.props.contentContainerStyle) node = node.parent;
  return StyleSheet.flatten(node.props.contentContainerStyle).paddingBottom;
};

const alertSpy = () => jest.spyOn(Alert, 'alert').mockImplementation(() => {});

const pressAlertButton = async (alert: jest.SpyInstance, index: number) => {
  await act(async () => {
    alert.mock.calls[0][2]![index].onPress!();
  });
};

const savedTransactions = () => transactionService.getTransactions();

/** One expense category pair and one income pair; the first of each type (by name) is the default. */
const seedCategories = () => ({
  food: makeCategory({ emoji: '🍔', name: 'Food' }),
  rent: makeCategory({ name: 'Rent' }),
  salary: makeCategory({ emoji: '💰', name: 'Salary', type: 'income' }),
  bonus: makeCategory({ name: 'Bonus', type: 'income' }),
});

describe('Add screen: first look', () => {
  it('shows an empty form titled Add Transaction with a Save button and no Delete button', async () => {
    await renderAdd();
    expect(screen.getByText('Add Transaction')).toBeTruthy();
    expect(screen.getByText('$0.00')).toBeTruthy();
    expect(categoryField().getByText('Select category…')).toBeTruthy();
    expect(screen.getByPlaceholderText('Optional details').props.value).toBe('');
    expect(screen.getByText('Save Transaction')).toBeTruthy();
    expect(screen.queryByText('Update Transaction')).toBeNull();
    expect(screen.queryByTestId('delete-transaction')).toBeNull();
  });

  it('is an expense dated now, and the Expense button is the highlighted one', async () => {
    await renderAdd();
    expect(screen.getByText('Expense').parent).toHaveStyle({ backgroundColor: colors.secondary });
    expect(screen.getByText('Income').parent).toHaveStyle({ backgroundColor: 'transparent' });
    expect(screen.getByText('3/20/2026')).toBeTruthy();
    expect(screen.getByText('12:00 PM')).toBeTruthy();
  });

  it('opens the calculator straight away, with the category picker closed', async () => {
    await renderAdd();
    expect(calculatorOpen()).toBe(true);
    expect(pickerOpen()).toBe(false);
  });

  it('the amount is shown in the placeholder colour until a value is entered', async () => {
    await renderAdd();
    expect(screen.getByText('$0.00')).toHaveStyle({ color: colors.outline });
    await press('5', 'done');
    expect(screen.getByText('$5')).toHaveStyle({ color: colors.onSurface });
  });

  it('starts on the date it was opened with from another screen', async () => {
    setSearchParams({ date: new Date(2026, 0, 5, 9, 30).toISOString() });
    await renderAdd();
    expect(screen.getByText('1/5/2026')).toBeTruthy();
    expect(screen.getByText('09:30 AM')).toBeTruthy();
  });

  it('falls back to now when the date it was opened with is not a date', async () => {
    setSearchParams({ date: 'not a date' });
    await renderAdd();
    expect(screen.getByText('3/20/2026')).toBeTruthy();
    expect(screen.getByText('12:00 PM')).toBeTruthy();
  });

  it('an editId that is not a number leaves the screen in Add mode', async () => {
    setSearchParams({ editId: 'abc' });
    await renderAdd();
    expect(screen.getByText('Add Transaction')).toBeTruthy();
    expect(screen.getByText('Save Transaction')).toBeTruthy();
  });
});

describe('Add screen: the calculator and the amount', () => {
  it('confirming the calculator puts the amount on screen and closes it', async () => {
    await renderAdd();
    await press('1', '2', '.', '5', 'done');
    expect(screen.getByText('$12.50')).toBeTruthy();
    expect(calculatorOpen()).toBe(false);
  });

  it('in Add mode confirming the amount opens the category picker next', async () => {
    seedCategories();
    await renderAdd();
    await press('9', 'done');
    expect(pickerOpen()).toBe(true);
  });

  it('shows the result of a calculation as the amount', async () => {
    await renderAdd();
    await press('2', '5', '0', '+', '1', '5', '*', '2', 'done');
    expect(screen.getByText('$530')).toBeTruthy(); // (250 + 15) * 2, left to right
  });

  it('tapping the amount reopens the calculator with the amount in it, and hides the keyboard', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await renderAdd();
    await press('4', '2', 'done');
    await fireEvent.press(screen.getByText('$42'));
    expect(calculatorOpen()).toBe(true);
    expect(dismiss).toHaveBeenCalled();
    expect(screen.getByTestId('calculator-display').props.children).toBe('42');
  });

  it('dismissing the calculator by its backdrop closes it without changing the amount', async () => {
    await renderAdd();
    await press('7');
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]); // the keypad is the last sheet
    expect(calculatorOpen()).toBe(false);
    expect(screen.getByText('$0.00')).toBeTruthy();
  });

  it('focusing the note field closes the calculator', async () => {
    await renderAdd();
    expect(calculatorOpen()).toBe(true);
    await fireEvent(screen.getByPlaceholderText('Optional details'), 'focus');
    expect(calculatorOpen()).toBe(false);
  });

  it('leaves room under the form for the calculator once it has been measured, and a fixed margin otherwise', async () => {
    await renderAdd();
    expect(bottomPadding()).toBe(32); // calculator open but not measured yet
    await fireEvent.layout(screen.getByTestId('calculator-display').parent!, { width: 300, height: 410 });
    expect(bottomPadding()).toBe(410);
    await press('done');
    expect(bottomPadding()).toBe(32);
  });

  it('opening the calculator in Edit mode does not open the category picker when confirmed', async () => {
    const id = makeTransaction({ amount: 10 });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    expect(calculatorOpen()).toBe(false); // not opened automatically when editing
    await fireEvent.press(screen.getByText('$10'));
    expect(calculatorOpen()).toBe(true);
    await press('3', 'done');
    expect(screen.getByText('$3')).toBeTruthy();
    expect(pickerOpen()).toBe(false);
  });
});

describe('Add screen: type and categories', () => {
  it('preselects the first expense category (most used first, then by name)', async () => {
    seedCategories();
    await renderAdd();
    expect(categoryField().getByText('🍔 Food')).toBeTruthy();
    expect(categoryField().queryByText('Select category…')).toBeNull();
  });

  it('preselects the most used expense category rather than the first by name', async () => {
    const { rent } = seedCategories();
    makeTransaction({ categoryId: rent });
    await renderAdd();
    expect(categoryField().getByText('Rent')).toBeTruthy();
    expect(categoryField().queryByText('🍔 Food')).toBeNull();
  });

  it('switching to Income highlights Income and preselects the first income category', async () => {
    seedCategories();
    await renderAdd();
    await fireEvent.press(screen.getByText('Income'));
    expect(screen.getByText('Income').parent).toHaveStyle({ backgroundColor: colors.primary });
    expect(screen.getByText('Expense').parent).toHaveStyle({ backgroundColor: 'transparent' });
    expect(categoryField().getByText('Bonus')).toBeTruthy();
    expect(categoryField().queryByText('🍔 Food')).toBeNull();
  });

  it('the picker offers only the categories of the chosen type', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    expect(pickerOpen()).toBe(true);
    expect(chip('🍔 Food')).toBeTruthy();
    expect(chip('Rent')).toBeTruthy();
    expect(within(picker()).queryByText('💰 Salary')).toBeNull();
    await fireEvent.press(screen.getByText('Income'));
    expect(chip('💰 Salary')).toBeTruthy();
    expect(chip('Bonus')).toBeTruthy();
    expect(within(picker()).queryByText('Rent')).toBeNull();
  });

  it('shows an empty-state message and no preselection when there is no category of the type', async () => {
    makeCategory({ name: 'Salary', type: 'income' });
    await renderAdd();
    expect(categoryField().getByText('Select category…')).toBeTruthy();
    await openPicker();
    expect(pickerOpen()).toBe(true);
    expect(screen.getByText('No categories yet.')).toBeTruthy();
  });

  it('choosing a category selects it and closes the picker', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    await fireEvent.press(chip('Rent'));
    expect(pickerOpen()).toBe(false);
    expect(categoryField().getByText('Rent')).toBeTruthy();
    expect(categoryField().queryByText('🍔 Food')).toBeNull();
  });

  it('highlights only the selected category in the picker', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    expect(chip('🍔 Food').parent).toHaveStyle({ backgroundColor: colors.secondary });
    expect(chip('Rent').parent).toHaveStyle({ backgroundColor: colors.surfaceContainerHigh });
    await fireEvent.press(screen.getByText('Income'));
    expect(chip('Bonus').parent).toHaveStyle({ backgroundColor: colors.primary }); // income accent
  });

  it('after choosing a category the note field is focused 300 ms later, not before', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    jest.useFakeTimers({ now: new Date(2026, 2, 20, 12) });
    await fireEvent.press(chip('Rent'));
    await act(async () => {
      jest.advanceTimersByTime(299);
    });
    expect(TextInput.prototype.focus).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(TextInput.prototype.focus).toHaveBeenCalledTimes(1);
  });

  it('keeps the chosen category when the type is set to what it already is', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    await fireEvent.press(chip('Rent'));
    await fireEvent.press(screen.getByText('Expense'));
    expect(categoryField().getByText('Rent')).toBeTruthy();
  });

  it('remembers the category chosen for each type when the type is switched away and back', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    await fireEvent.press(chip('Rent'));
    await fireEvent.press(screen.getByText('Income'));
    expect(categoryField().getByText('Bonus')).toBeTruthy(); // nothing chosen for income yet: the default
    await openPicker();
    await fireEvent.press(chip('💰 Salary'));
    await fireEvent.press(screen.getByText('Expense'));
    expect(categoryField().getByText('Rent')).toBeTruthy();
    await fireEvent.press(screen.getByText('Income'));
    expect(categoryField().getByText('💰 Salary')).toBeTruthy();
  });

  it('a remembered category that no longer exists is replaced by the default of its type', async () => {
    const { rent } = seedCategories();
    await renderAdd();
    await openPicker();
    await fireEvent.press(chip('Rent'));
    await fireEvent.press(screen.getByText('Income'));
    categoryRepository.delete(rent);
    await focusScreen();
    await fireEvent.press(screen.getByText('Expense'));
    expect(categoryField().getByText('🍔 Food')).toBeTruthy();
  });

  it('closing the picker with its close button or its backdrop leaves the category as it was', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    await fireEvent.press(screen.getByTestId('picker-close'));
    expect(pickerOpen()).toBe(false);
    await openPicker();
    expect(pickerOpen()).toBe(true);
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[0]); // the picker is the first sheet
    expect(pickerOpen()).toBe(false);
    expect(categoryField().getByText('🍔 Food')).toBeTruthy();
  });

  it('tapping the category field hides the keyboard', async () => {
    seedCategories();
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await renderAdd();
    await openPicker();
    expect(dismiss).toHaveBeenCalled();
  });

  it('"Manage Categories" closes the picker and opens the category screen for the current type', async () => {
    seedCategories();
    await renderAdd();
    await openPicker();
    await fireEvent.press(screen.getByText('+ Manage Categories'));
    expect(pickerOpen()).toBe(false);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/manage-categories', params: { from: 'add', type: 'expense' } });
  });

  it('"Manage Categories" passes income when the type is Income', async () => {
    seedCategories();
    await renderAdd();
    await fireEvent.press(screen.getByText('Income'));
    await openPicker();
    await fireEvent.press(screen.getByText('+ Manage Categories'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/manage-categories', params: { from: 'add', type: 'income' } });
  });

  it('picks up categories created elsewhere when the screen is focused again', async () => {
    await renderAdd();
    expect(categoryField().getByText('Select category…')).toBeTruthy();
    makeCategory({ emoji: '🚌', name: 'Transport' }); // added on the Manage Categories screen
    await focusScreen();
    expect(categoryField().getByText('🚌 Transport')).toBeTruthy();
    expect(categoryField().queryByText('Select category…')).toBeNull();
  });

  it('moves to another category when the selected one was deleted elsewhere', async () => {
    const { food } = seedCategories();
    await renderAdd();
    expect(categoryField().getByText('🍔 Food')).toBeTruthy();
    categoryRepository.delete(food);
    await focusScreen();
    expect(categoryField().getByText('Rent')).toBeTruthy();
  });
});

describe('Add screen: note suggestions', () => {
  const noteField = () => screen.getByTestId('note-input');
  const suggestions = () => screen.queryAllByTestId(/^note-suggestion-/).map((node) => within(node).getByText(/.+/).props.children);
  /** Focuses the note field and types. */
  const typeNote = async (text: string) => {
    await fireEvent(noteField(), 'focus');
    await fireEvent.changeText(noteField(), text);
  };

  it('offers earlier notes of the selected category; tapping one fills the note, and Save stores it', async () => {
    const { food, rent } = seedCategories();
    makeTransaction({ categoryId: food, note: 'Bus' });
    makeTransaction({ categoryId: rent, note: 'Balcony' });
    await renderAdd();
    await press('5', 'done');
    await typeNote('b');
    expect(suggestions()).toEqual(['Bus']); // Food is the default category
    await fireEvent.press(screen.getByTestId('note-suggestion-0'));
    expect(noteField().props.value).toBe('Bus');
    expect(suggestions()).toEqual([]);
    expect(savedTransactions()).toHaveLength(2); // nothing is saved until Save
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(savedTransactions().find((t) => t.amount === 5)).toMatchObject({ categoryId: food, note: 'Bus' });
  });

  it('shows them only while the field is focused and has text', async () => {
    makeTransaction({ note: 'Bus' });
    await renderAdd();
    await fireEvent(noteField(), 'focus');
    expect(suggestions()).toEqual([]);
    await fireEvent.changeText(noteField(), 'b');
    expect(suggestions()).toEqual(['Bus']);
    await fireEvent(noteField(), 'blur');
    expect(suggestions()).toEqual([]);
  });

  it('floats right under the note field, outside the card, so the form does not move', async () => {
    makeTransaction({ note: 'Bus' });
    await renderAdd();
    await fireEvent.layout(screen.getByTestId('transaction-card'), { y: 100, width: 300, height: 400 });
    await fireEvent.layout(noteField(), { y: 250, width: 280, height: 48 });
    await typeNote('b');
    expect(screen.getByTestId('note-suggestions')).toHaveStyle({ position: 'absolute', top: 398 });
    expect(within(screen.getByTestId('transaction-card')).queryByTestId('note-suggestions')).toBeNull();
  });

  it('choosing one hides the keyboard; typing does not', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockClear();
    makeTransaction({ note: 'Bus' });
    await renderAdd();
    await typeNote('b');
    expect(dismiss).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('note-suggestion-0'));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(noteField().props.value).toBe('Bus');
  });

  it('closes when one is chosen, and typing opens it again', async () => {
    makeTransaction({ note: 'Bus' });
    makeTransaction({ note: 'Bus' });
    makeTransaction({ note: 'Bus ticket' });
    await renderAdd();
    await typeNote('b');
    expect(suggestions()).toEqual(['Bus', 'Bus ticket']);
    await fireEvent.press(screen.getByTestId('note-suggestion-0'));
    expect(noteField().props.value).toBe('Bus');
    expect(suggestions()).toEqual([]); // although "Bus ticket" starts with "Bus"
    await fireEvent.changeText(noteField(), 'Bus ');
    expect(suggestions()).toEqual(['Bus ticket']);
  });

  it('closes when the keyboard is hidden, and stops listening when the screen is left', async () => {
    const remove = jest.fn();
    const addListener = jest.spyOn(Keyboard, 'addListener').mockReturnValue({ remove } as any);
    makeTransaction({ note: 'Bus' });
    const { unmount } = await renderAdd();
    await typeNote('b');
    expect(suggestions()).toEqual(['Bus']);
    const [, onHide] = addListener.mock.calls.find(([event]) => event === 'keyboardDidHide')!;
    await act(async () => onHide({} as any));
    expect(suggestions()).toEqual([]);
    await unmount();
    expect(remove).toHaveBeenCalled();
  });

  it('follows the category and the type, and keeps the typed text', async () => {
    const { food, rent, bonus } = seedCategories();
    makeTransaction({ categoryId: food, note: 'Bread' });
    makeTransaction({ categoryId: rent, note: 'Balcony' });
    makeTransaction({ categoryId: bonus, note: 'Big sale', type: 'income' });
    await renderAdd();
    await typeNote('b');
    expect(suggestions()).toEqual(['Bread']);
    await openPicker();
    await fireEvent.press(chip('Rent'));
    expect(suggestions()).toEqual(['Balcony']);
    await fireEvent.press(screen.getByText('Income'));
    expect(suggestions()).toEqual(['Big sale']);
    expect(noteField().props.value).toBe('b');
  });

  it('an edited transaction does not suggest its own note', async () => {
    const { food } = seedCategories();
    const id = makeTransaction({ categoryId: food, note: 'Bus ticket' });
    makeTransaction({ categoryId: food, note: 'Butter' });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    await typeNote('bu');
    expect(suggestions()).toEqual(['Butter']);
  });
});

describe('Add screen: saving a new transaction', () => {
  it('refuses an empty amount with an alert, and saves nothing', async () => {
    const alert = alertSpy();
    seedCategories();
    await renderAdd();
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(alert).toHaveBeenCalledWith('Invalid amount', 'Please enter a valid amount greater than 0.');
    expect(savedTransactions()).toHaveLength(0);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('refuses an amount of zero', async () => {
    const alert = alertSpy();
    await renderAdd();
    await press('0', 'done');
    expect(screen.getByText('$0')).toBeTruthy();
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(alert).toHaveBeenCalledWith('Invalid amount', 'Please enter a valid amount greater than 0.');
    expect(savedTransactions()).toHaveLength(0);
  });

  it('saves an expense with its category, trimmed note and date, then goes back', async () => {
    const { rent } = seedCategories();
    await renderAdd();
    await press('1', '2', '.', '5', 'done');
    await openPicker();
    await fireEvent.press(chip('Rent'));
    await fireEvent.changeText(screen.getByPlaceholderText('Optional details'), '  Monthly rent  ');
    await fireEvent.press(screen.getByText('Save Transaction'));

    const saved = savedTransactions();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ amount: 12.5, type: 'expense', categoryId: rent, note: 'Monthly rent', date: NOW_ISO() });
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('saves an income in the first income category', async () => {
    const { bonus } = seedCategories();
    await renderAdd();
    await press('2', '0', '0', '0', 'done');
    await fireEvent.press(screen.getByText('Income'));
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(savedTransactions()[0]).toMatchObject({ amount: 2000, type: 'income', categoryId: bonus, note: '' });
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('saves a transaction without a category when there is none to choose (uncategorised is supported)', async () => {
    await renderAdd();
    await press('8', 'done');
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(savedTransactions()[0]).toMatchObject({ amount: 8, categoryId: null });
  });

  it('saves the amount a calculation arrives at', async () => {
    await renderAdd();
    await press('1', '0', '+', '5', '*', '2', 'done'); // (10 + 5) * 2
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(savedTransactions()[0].amount).toBe(30);
  });

  it('saves the date and time chosen in the date field, keeping the other half unchanged', async () => {
    await renderAdd();
    await press('5', 'done');

    await fireEvent.press(screen.getByText('3/20/2026'));
    expect(mockPickerProps.mode).toBe('date');
    await act(async () => mockPickerProps.onValueChange({}, new Date(2026, 4, 1)));
    expect(screen.getByText('5/1/2026')).toBeTruthy();
    expect(screen.getByText('12:00 PM')).toBeTruthy();
    expect(screen.queryByTestId('date-picker')).toBeNull(); // the picker closes after a choice

    await fireEvent.press(screen.getByText('12:00 PM'));
    expect(mockPickerProps.mode).toBe('time');
    await act(async () => mockPickerProps.onValueChange({}, new Date(2000, 0, 1, 17, 45)));
    expect(screen.getByText('05:45 PM')).toBeTruthy();

    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(savedTransactions()[0].date).toBe(new Date(2026, 4, 1, 17, 45).toISOString());
  });

  it('keeps the date when the date picker is cancelled', async () => {
    await renderAdd();
    await fireEvent.press(screen.getByText('3/20/2026'));
    await act(async () => mockPickerProps.onValueChange({}, undefined));
    expect(screen.queryByTestId('date-picker')).toBeNull();
    expect(screen.getByText('3/20/2026')).toBeTruthy();
  });

  it('refuses a negative calculator result instead of saving it as a positive amount', async () => {
    const alert = alertSpy();
    await renderAdd();
    await press('2', '-', '5', 'done'); // 2 - 5 = -3
    expect(screen.getByText('$-3')).toBeTruthy();
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(alert).toHaveBeenCalledWith('Invalid amount', 'Please enter a valid amount greater than 0.');
    expect(savedTransactions()).toHaveLength(0);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('refuses a calculation that comes out at zero', async () => {
    const alert = alertSpy();
    await renderAdd();
    await press('5', '-', '5', 'done');
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(alert).toHaveBeenCalledWith('Invalid amount', 'Please enter a valid amount greater than 0.');
    expect(savedTransactions()).toHaveLength(0);
  });

  it('saves an amount that starts with a decimal point', async () => {
    await renderAdd();
    await press('.', '7', '5', 'done');
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(savedTransactions()[0].amount).toBe(0.75);
  });

  it('refuses a negative amount when updating, and keeps the stored amount', async () => {
    const alert = alertSpy();
    const id = makeTransaction({ amount: 40 });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    await fireEvent.press(screen.getByText('$40'));
    await press('1', '-', '9', 'done');
    await fireEvent.press(screen.getByText('Update Transaction'));
    expect(alert).toHaveBeenCalledWith('Invalid amount', 'Please enter a valid amount greater than 0.');
    expect(savedTransactions()[0].amount).toBe(40);
  });

  it('saves the date it was opened with from another screen', async () => {
    const opened = new Date(2026, 0, 5, 9, 30);
    setSearchParams({ date: opened.toISOString() });
    await renderAdd();
    await press('4', 'done');
    await fireEvent.press(screen.getByText('Save Transaction'));
    expect(savedTransactions()[0].date).toBe(opened.toISOString());
  });
});

describe('Add screen: editing', () => {
  const makeEditable = () => {
    const { salary } = seedCategories();
    const id = makeTransaction({
      amount: 2500.5,
      type: 'income',
      categoryId: salary,
      note: 'March pay',
      date: new Date(2026, 2, 10, 8, 30).toISOString(),
    });
    setSearchParams({ editId: String(id) });
    return { id, salary };
  };

  it('loads the transaction into the form, titled Edit Transaction with Update and Delete buttons', async () => {
    makeEditable();
    await renderAdd();
    expect(screen.getByText('Edit Transaction')).toBeTruthy();
    expect(screen.getByText('$2500.5')).toBeTruthy();
    expect(screen.getByText('Income').parent).toHaveStyle({ backgroundColor: colors.primary });
    expect(screen.getByPlaceholderText('Optional details').props.value).toBe('March pay');
    expect(screen.getByText('3/10/2026')).toBeTruthy();
    expect(screen.getByText('08:30 AM')).toBeTruthy();
    expect(screen.getByText('Update Transaction')).toBeTruthy();
    expect(screen.queryByText('Save Transaction')).toBeNull();
    expect(screen.getByTestId('delete-transaction')).toBeTruthy();
  });

  it('keeps the transaction\'s own expense category', async () => {
    const { rent } = seedCategories();
    setSearchParams({ editId: String(makeTransaction({ type: 'expense', categoryId: rent })) });
    await renderAdd();
    expect(categoryField().getByText('Rent')).toBeTruthy();
    expect(categoryField().queryByText('🍔 Food')).toBeNull();
  });

  it('shows the transaction\'s own income category, not the first income category', async () => {
    // The first income category by name is Bonus; this transaction is in Salary.
    makeEditable();
    await renderAdd();
    expect(categoryField().getByText('💰 Salary')).toBeTruthy();
  });

  it('updates the transaction in place and goes back', async () => {
    const { id, salary } = makeEditable();
    await renderAdd();
    await fireEvent.press(screen.getByText('$2500.5'));
    await press('3', '0', '0', '0', 'done');
    await fireEvent.changeText(screen.getByPlaceholderText('Optional details'), ' Pay + bonus ');
    await fireEvent.press(screen.getByText('Update Transaction'));

    const saved = savedTransactions();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      id,
      amount: 3000,
      type: 'income',
      categoryId: salary,
      note: 'Pay + bonus',
      date: new Date(2026, 2, 10, 8, 30).toISOString(),
    });
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('can turn an expense into an income in another category', async () => {
    const { rent, bonus } = seedCategories();
    const id = makeTransaction({ type: 'expense', categoryId: rent, amount: 40 });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    await fireEvent.press(screen.getByText('Income'));
    await fireEvent.press(screen.getByText('Update Transaction'));
    expect(savedTransactions()[0]).toMatchObject({ id, type: 'income', categoryId: bonus, amount: 40 });
  });

  it('refuses an amount of zero when updating', async () => {
    const alert = alertSpy();
    const { id } = makeEditable();
    await renderAdd();
    await fireEvent.press(screen.getByText('$2500.5'));
    await press('0', 'done');
    await fireEvent.press(screen.getByText('Update Transaction'));
    expect(alert).toHaveBeenCalledWith('Invalid amount', 'Please enter a valid amount greater than 0.');
    expect(savedTransactions().find((t) => t.id === id)!.amount).toBe(2500.5);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('keeps an uncategorised transaction uncategorised when it is updated', async () => {
    seedCategories();
    const id = makeTransaction({ type: 'expense', categoryId: null, amount: 9 });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    expect(categoryField().getByText('Select category…')).toBeTruthy();
    expect(categoryField().queryByText('🍔 Food')).toBeNull();
    await fireEvent.press(screen.getByText('Update Transaction'));
    expect(savedTransactions()[0].categoryId).toBeNull();
  });

  it('an uncategorised transaction gets a category only when the user picks one', async () => {
    const { rent } = seedCategories();
    const id = makeTransaction({ type: 'expense', categoryId: null, amount: 9 });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    await openPicker();
    await fireEvent.press(chip('Rent'));
    await fireEvent.press(screen.getByText('Update Transaction'));
    expect(savedTransactions()[0].categoryId).toBe(rent);
  });

  it('an uncategorised transaction is still uncategorised after the type is switched away and back', async () => {
    seedCategories();
    const id = makeTransaction({ type: 'expense', categoryId: null, amount: 9 });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    await fireEvent.press(screen.getByText('Income'));
    expect(categoryField().getByText('Bonus')).toBeTruthy(); // nothing stored for income: the default
    await fireEvent.press(screen.getByText('Expense'));
    expect(categoryField().getByText('Select category…')).toBeTruthy();
  });

  it('a new transaction still starts with the default category', async () => {
    seedCategories();
    await renderAdd();
    expect(categoryField().getByText('🍔 Food')).toBeTruthy();
  });

  it('shows an empty note for a transaction without one', async () => {
    const id = makeTransaction({ note: null });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    expect(screen.getByPlaceholderText('Optional details').props.value).toBe('');
  });

  it('keeps the current date when the stored date cannot be read', async () => {
    const id = makeTransaction({ date: 'garbage' });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    expect(screen.getByText('3/20/2026')).toBeTruthy();
  });

  it('tells the user when the transaction no longer exists, and goes back on OK', async () => {
    const alert = alertSpy();
    setSearchParams({ editId: '999' });
    await renderAdd();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0].slice(0, 2)).toEqual(['Not found', 'This transaction no longer exists.']);
    expect(alert.mock.calls[0][2]).toHaveLength(1);
    expect(alert.mock.calls[0][2]![0].text).toBe('OK');
    expect(router.back).not.toHaveBeenCalled();
    await pressAlertButton(alert, 0);
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});

describe('Add screen: deleting', () => {
  it('asks for confirmation first, and Cancel keeps the transaction', async () => {
    const alert = alertSpy();
    const id = makeTransaction({ note: 'Keep me' });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    await fireEvent.press(screen.getByTestId('delete-transaction'));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][0]).toBe('Delete transaction');
    expect(alert.mock.calls[0][1]).toBe('This cannot be undone. Are you sure?');
    expect(alert.mock.calls[0][2]!.map((b) => b.text)).toEqual(['Cancel', 'Delete']);
    expect(savedTransactions()).toHaveLength(1);
    expect(router.back).not.toHaveBeenCalled();
    expect(alert.mock.calls[0][2]![0].style).toBe('cancel');
  });

  it('Delete removes the transaction, records the deletion for syncing and goes back', async () => {
    const alert = alertSpy();
    const id = makeTransaction({ note: 'Remove me' });
    makeTransaction({ note: 'Other' });
    setSearchParams({ editId: String(id) });
    await renderAdd();
    await fireEvent.press(screen.getByTestId('delete-transaction'));
    await pressAlertButton(alert, 1);

    expect(savedTransactions().map((t) => t.note)).toEqual(['Other']);
    const tombstones = syncDeletionRepository.getDeletedSince('2000-01-01T00:00:00.000Z');
    expect(tombstones).toEqual([{ transactionId: id, deletedAt: expect.any(String) }]);
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});

describe('Add screen: header', () => {
  it('the back button goes back without saving', async () => {
    await renderAdd();
    await press('5', 'done');
    await fireEvent.press(screen.getByTestId('header-back'));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(savedTransactions()).toHaveLength(0);
  });

  it('has no action on the right of the header', async () => {
    await renderAdd();
    expect(screen.queryByTestId('header-right')).toBeNull();
    expect(screen.queryByLabelText('history')).toBeNull();
  });
});
