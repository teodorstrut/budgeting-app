/**
 * Set Budget screen (app/budgets.tsx): a monthly budget per expense category, entered with the
 * calculator keypad. Saving replaces every budget with what is on screen.
 */
import React from 'react';
import { Alert, StyleSheet } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import Budgets from '@/app/budgets';
import { budgetRepository } from '@/database/repositories/budgetRepository';
import { budgetService } from '@/services/budgetService';
import { freshDb } from '../support/db';
import { makeBudget, makeCategory, makeTransaction } from '../support/factories';
import { focusScreen } from '../support/focus';
import { stubAnimations } from '../support/animation';
import { router, resetRouter } from '../support/router';
import { renderWithTheme } from '../support/render';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

let alert: jest.SpyInstance;

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  stubAnimations();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

/** The category picker and the calculator are always mounted; each counts as open when its backdrop takes touches. */
const isOpen = (which: 'picker' | 'calculator') =>
  screen.getAllByTestId('sheet-backdrop')[which === 'picker' ? 0 : 1].parent!.props.pointerEvents === 'auto';

const display = () => screen.getByTestId('calculator-display').props.children as string;

/** Presses calculator keys by name: digits, '.', '+', '-', '*', '/', 'backspace', 'done'. */
const press = async (...keys: string[]) => {
  for (const key of keys) {
    await fireEvent.press(screen.getByTestId(`key-${key}`));
  }
};

/** Runs the 300 ms the screen waits for the picker to finish closing. */
const waitForPickerToClose = async () => {
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
};

/** Names of the budget rows on screen, in order. */
const rowNames = () =>
  screen.queryAllByLabelText(/^Remove budget for /).map((el) => String(el.props.accessibilityLabel).replace('Remove budget for ', ''));

/** Shows "$whole" and ".cents" as two texts: this returns them joined, as the user reads it. */
const total = () => {
  const whole = screen.getByText(/^\$[\d,]+$/, { exact: false });
  const cents = screen.getByText(/^\.\d\d$/);
  return `${whole.props.children}${cents.props.children}`;
};

const savedBudgets = () =>
  budgetService
    .getBudgetsWithCategories()
    .map((b) => `${b.categoryName}:${b.amount}`)
    .sort();

const pressSave = async () => {
  await fireEvent.press(screen.getByText('Save Budgets'));
};

describe('Set Budget screen: what is shown', () => {
  it('shows a zero total and an empty state when there are no budgets', async () => {
    await renderWithTheme(<Budgets />);
    expect(screen.getByText('Set Budget')).toBeTruthy();
    expect(screen.getByText('MONTHLY CAP')).toBeTruthy();
    expect(screen.getByText('Total distribution across all active categories')).toBeTruthy();
    expect(screen.getByText('Active Categories')).toBeTruthy();
    expect(total()).toBe('$0.00');
    expect(screen.getByText('No budgets set yet')).toBeTruthy();
    expect(screen.getByText('Tap "Add New" to set a spending limit for an expense category.')).toBeTruthy();
    expect(screen.getByText('Save Budgets')).toBeTruthy();
  });

  it('shows each existing budget with its emoji, name and amount, and the total of them all', async () => {
    makeBudget(makeCategory({ emoji: '🛒', name: 'Groceries' }), 1234.5);
    makeBudget(makeCategory({ emoji: '🚌', name: 'Transport' }), 100);
    await renderWithTheme(<Budgets />);

    expect(screen.getByText('🛒')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('1,234.5')).toBeTruthy();
    expect(screen.getByText('🚌')).toBeTruthy();
    expect(screen.getByText('Transport')).toBeTruthy();
    expect(screen.getByText('100')).toBeTruthy();
    expect(total()).toBe('$1,334.50');
    expect(screen.queryByText('No budgets set yet')).toBeNull();
  });

  it('shows a money bag for a category without an emoji', async () => {
    makeBudget(makeCategory({ emoji: null, name: 'Plain' }), 20);
    await renderWithTheme(<Budgets />);
    expect(screen.getByText('💰')).toBeTruthy();
  });

  it('rounds a budget amount to two decimals for display', async () => {
    makeBudget(makeCategory({ name: 'Odd' }), 10.456);
    await renderWithTheme(<Budgets />);
    expect(screen.getByText('10.46')).toBeTruthy();
  });

  it('shows 0 for a budget of zero', async () => {
    makeBudget(makeCategory({ name: 'Zero' }), 0);
    await renderWithTheme(<Budgets />);
    expect(screen.getByLabelText('Edit budget for Zero')).toHaveTextContent('$0');
    expect(total()).toBe('$0.00');
  });

  it('opens Settings from the header', async () => {
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByTestId('header-right'));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });

  it('has the navigation bar', async () => {
    await renderWithTheme(<Budgets />);
    expect(screen.getByText('Ledger')).toBeTruthy();
    expect(screen.getByText('History')).toBeTruthy();
  });

  it('reloads the budgets from the database when the screen comes back into focus', async () => {
    const cat = makeCategory({ name: 'Groceries' });
    await renderWithTheme(<Budgets />);
    expect(rowNames()).toEqual([]);
    makeBudget(cat, 80);
    await focusScreen();
    expect(rowNames()).toEqual(['Groceries']);
    expect(total()).toBe('$80.00');
  });

  it('keeps a removed row removed when the screen comes back into focus before saving', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 80);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    await focusScreen();
    expect(rowNames()).toEqual([]);
    expect(savedBudgets()).toEqual(['Groceries:80']); // still not saved
  });

  it('keeps a changed amount when the screen comes back into focus before saving', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 80);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('9', '5', 'done');
    await focusScreen();
    expect(screen.getByLabelText('Edit budget for Groceries')).toHaveTextContent('$95');
    expect(total()).toBe('$95.00');
  });

  it('keeps an added row when the screen comes back into focus before saving', async () => {
    jest.useFakeTimers();
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    await press('7', '0', '0', 'done');
    await focusScreen();
    expect(rowNames()).toEqual(['Rent']);
    expect(total()).toBe('$700.00');
  });

  it('still offers the right categories in the picker after a focus with unsaved changes', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 80);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    makeCategory({ name: 'Dining' });
    await focusScreen();
    await fireEvent.press(screen.getByText('Add New'));
    expect(screen.getByText('Dining')).toBeTruthy(); // created elsewhere in the meantime
    expect(screen.getByText('Groceries')).toBeTruthy(); // its row was removed, so it is available again
  });

  it('reloads from the database on focus again once the changes have been saved', async () => {
    const groceries = makeCategory({ name: 'Groceries' });
    makeBudget(groceries, 80);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    await pressSave();
    expect(savedBudgets()).toEqual([]);

    makeBudget(groceries, 120); // changed elsewhere after the save
    await focusScreen();
    expect(rowNames()).toEqual(['Groceries']);
    expect(total()).toBe('$120.00');
  });

  it('keeps unsaved changes across several focuses, also after a failed save', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 80);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    jest.spyOn(budgetService, 'saveBudgets').mockImplementation(() => {
      throw new Error('nope');
    });
    await pressSave(); // fails: the changes are still unsaved
    await focusScreen();
    await focusScreen();
    expect(rowNames()).toEqual([]);
  });
});

describe('Set Budget screen: choosing a category', () => {
  it('opens a picker with the expense categories that have no budget yet, and nothing else', async () => {
    makeCategory({ emoji: '🍔', name: 'Dining' });
    makeCategory({ name: 'Rent' });
    makeCategory({ name: 'Salary', type: 'income' });
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);

    expect(isOpen('picker')).toBe(false);
    await fireEvent.press(screen.getByText('Add New'));
    expect(isOpen('picker')).toBe(true);
    expect(screen.getByText('Choose Category')).toBeTruthy();
    expect(screen.getByText('🍔 Dining')).toBeTruthy();
    expect(screen.getByText('Rent')).toBeTruthy();
    expect(screen.queryByText('Salary')).toBeNull(); // income
    expect(screen.getAllByText('Groceries')).toHaveLength(1); // only the existing row, not a chip
  });

  it('lists the most used categories first, then by name', async () => {
    const busy = makeCategory({ name: 'Zebra' });
    makeCategory({ name: 'Beta' });
    makeCategory({ name: 'Alpha' });
    makeTransaction({ categoryId: busy });
    makeTransaction({ categoryId: busy });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    const chips = screen.getAllByText(/^(Zebra|Beta|Alpha)$/).map((n) => n.props.children.join(''));
    expect(chips).toEqual(['Zebra', 'Alpha', 'Beta']);
  });

  it('says so when every expense category already has a budget', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeCategory({ name: 'Salary', type: 'income' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    expect(screen.getByText('All expense categories already have budgets assigned.')).toBeTruthy();
  });

  it('closes the picker without adding anything when it is dismissed', async () => {
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByTestId('picker-close'));
    expect(isOpen('picker')).toBe(false);
    expect(rowNames()).toEqual([]);

    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[0]);
    expect(isOpen('picker')).toBe(false);
    expect(rowNames()).toEqual([]);
  });

  it('adds the chosen category as a row at 0 and closes the picker straight away', async () => {
    jest.useFakeTimers();
    makeCategory({ emoji: '🏠', name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('🏠 Rent'));

    expect(isOpen('picker')).toBe(false);
    expect(rowNames()).toEqual(['Rent']);
    expect(screen.getByText('🏠')).toBeTruthy();
    expect(screen.getByLabelText('Edit budget for Rent')).toHaveTextContent('$0');
    expect(screen.queryByText('No budgets set yet')).toBeNull();
    expect(total()).toBe('$0.00');
  });

  it('shows a money bag for a chosen category without an emoji', async () => {
    jest.useFakeTimers();
    makeCategory({ emoji: null, name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    expect(screen.getByText('💰')).toBeTruthy();
  });

  it('opens the calculator for the new row only after the picker has finished closing (300 ms)', async () => {
    jest.useFakeTimers();
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));

    expect(isOpen('calculator')).toBe(false);
    await act(async () => {
      jest.advanceTimersByTime(299);
    });
    expect(isOpen('calculator')).toBe(false);
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(isOpen('calculator')).toBe(true);
    expect(display()).toBe('0');
  });

  it('puts the amount typed into the calculator on the new row', async () => {
    jest.useFakeTimers();
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();

    await press('1', '2', '0', '0', 'done');

    expect(isOpen('calculator')).toBe(false);
    expect(screen.getByLabelText('Edit budget for Rent')).toHaveTextContent('$1,200');
    expect(screen.getByLabelText('Edit budget for Groceries')).toHaveTextContent('$50'); // the other row is untouched
    expect(total()).toBe('$1,250.00');
    expect(rowNames()).toEqual(['Groceries', 'Rent']);
  });

  it('removes a category from the picker once it has a row', async () => {
    jest.useFakeTimers();
    makeCategory({ name: 'Rent' });
    makeCategory({ name: 'Dining' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    await press('done');

    await fireEvent.press(screen.getByText('Add New'));
    expect(screen.getAllByText('Rent')).toHaveLength(1); // the row only
    expect(screen.getByText('Dining')).toBeTruthy();
  });
});

describe('Set Budget screen: the calculator', () => {
  it('opens on a row when its amount is pressed, starting from the current amount', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 1234);
    await renderWithTheme(<Budgets />);
    expect(isOpen('calculator')).toBe(false);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    expect(isOpen('calculator')).toBe(true);
    expect(display()).toBe('1234');
  });

  it('starts from the amount with two decimals when it has cents, and from 0 when the budget is zero', async () => {
    makeBudget(makeCategory({ name: 'Cents' }), 12.5);
    makeBudget(makeCategory({ name: 'Zero' }), 0);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Cents'));
    expect(display()).toBe('12.50');
    await fireEvent.press(screen.getByLabelText('Edit budget for Zero'));
    expect(display()).toBe('0');
  });

  it('replaces the amount of the pressed row with what is confirmed', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeBudget(makeCategory({ name: 'Transport' }), 30);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Transport'));
    await press('7', '5', 'done');

    expect(isOpen('calculator')).toBe(false);
    expect(screen.getByLabelText('Edit budget for Transport')).toHaveTextContent('$75');
    expect(screen.getByLabelText('Edit budget for Groceries')).toHaveTextContent('$50');
    expect(total()).toBe('$125.00');
  });

  it('works out a sum typed into the calculator', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('1', '0', '0', '+', '2', '5', '.', '5', 'done');
    expect(screen.getByLabelText('Edit budget for Groceries')).toHaveTextContent('$125.5');
    expect(total()).toBe('$125.50');
  });

  it('can be set to 0 by confirming straight away after typing 0', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('0', 'done');
    expect(screen.getByLabelText('Edit budget for Groceries')).toHaveTextContent('$0');
    expect(total()).toBe('$0.00');
  });

  it('turns a negative result into a negative amount that does not count as a budget', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('2', '-', '5', 'done');
    expect(screen.getByLabelText('Edit budget for Groceries')).toHaveTextContent('$0'); // shown as 0
    await pressSave();
    expect(savedBudgets()).toEqual([]);
  });

  it('closes without changing the amount when dismissed', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('9', '9');
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]);
    expect(isOpen('calculator')).toBe(false);
    expect(screen.getByLabelText('Edit budget for Groceries')).toHaveTextContent('$50');
  });

  it('starts fresh from the row amount each time it is opened', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('9', '9');
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    expect(display()).toBe('50');
  });

  it('adds room under the list for the keypad once it reports its height, and less when it is closed', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    const padding = () => {
      let node: ReturnType<typeof screen.getByText> | null = screen.getByText('MONTHLY CAP');
      while (node && !node.props.contentContainerStyle) node = node.parent;
      return StyleSheet.flatten(node!.props.contentContainerStyle).paddingBottom;
    };

    expect(padding()).toBe(160); // no safe-area inset in tests
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    expect(padding()).toBe(160); // opened, but its height is not known yet
    let node: ReturnType<typeof screen.getByText> | null = screen.getByTestId('calculator-display');
    while (node && typeof node.props.onLayout !== 'function') node = node.parent;
    await fireEvent(node!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 410 } } });
    expect(padding()).toBe(426);
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]);
    expect(padding()).toBe(160);
  });

  it('ignores the keypad keys while it is closed', async () => {
    makeBudget(makeCategory({ name: 'Alpha' }), 10);
    await renderWithTheme(<Budgets />);
    await press('4', 'done');
    expect(screen.getByLabelText('Edit budget for Alpha')).toHaveTextContent('$10');
  });
});

describe('Set Budget screen: removing and clearing', () => {
  it('removes a row and takes it out of the total', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeBudget(makeCategory({ name: 'Transport' }), 30);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    expect(rowNames()).toEqual(['Transport']);
    expect(total()).toBe('$30.00');
  });

  it('shows the empty state again after the last row is removed, and offers the category in the picker again', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    expect(screen.getByText('No budgets set yet')).toBeTruthy();
    await fireEvent.press(screen.getByText('Add New'));
    expect(screen.getByText('Groceries')).toBeTruthy(); // a chip now
  });

  it('removing a row does not touch the database until Save', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    expect(savedBudgets()).toEqual(['Groceries:50']);
  });
});

describe('Set Budget screen: saving', () => {
  it('saves every row, tells the user, and goes back when OK is pressed', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeBudget(makeCategory({ name: 'Transport' }), 30);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('7', '5', '.', '5', 'done');
    await pressSave();

    expect(savedBudgets()).toEqual(['Groceries:75.5', 'Transport:30']);
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alert.mock.calls[0];
    expect(title).toBe('Saved');
    expect(message).toBe('Your budgets have been saved.');
    expect(buttons.map((b: { text: string }) => b.text)).toEqual(['OK']);
    expect(router.back).not.toHaveBeenCalled(); // not until OK

    await act(async () => buttons[0].onPress());
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('goes to the Ledger instead when there is no screen to go back to', async () => {
    router.canGoBack.mockReturnValueOnce(false);
    await renderWithTheme(<Budgets />);
    await pressSave();
    await act(async () => alert.mock.calls[0][2][0].onPress());
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('saves a budget added with the picker and the calculator', async () => {
    jest.useFakeTimers();
    const rent = makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    await press('9', '5', '0', 'done');
    await pressSave();

    expect(budgetService.getBudgetsWithCategories()).toEqual([
      { categoryId: rent, categoryName: 'Rent', emoji: '💰', amount: 950 },
    ]);
  });

  it('drops rows at 0, including a category added and confirmed at 0', async () => {
    jest.useFakeTimers();
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeBudget(makeCategory({ name: 'Transport' }), 30);
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Edit budget for Groceries'));
    await press('0', 'done'); // cleared
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    await press('0', 'done'); // confirmed at 0 on purpose: the row stays on screen
    expect(rowNames()).toEqual(['Groceries', 'Transport', 'Rent']);
    await pressSave();

    expect(savedBudgets()).toEqual(['Transport:30']);
  });

  it('removes a category that was added and then dismissed from the calculator without an amount', async () => {
    jest.useFakeTimers();
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    expect(rowNames()).toEqual(['Groceries', 'Rent']);
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]);

    expect(isOpen('calculator')).toBe(false);
    expect(rowNames()).toEqual(['Groceries']);
    expect(total()).toBe('$50.00');
    await fireEvent.press(screen.getByText('Add New'));
    expect(screen.getByText('Rent')).toBeTruthy(); // available in the picker again
    await pressSave();
    expect(savedBudgets()).toEqual(['Groceries:50']);
  });

  it('shows the empty state again when the only row was added and dismissed', async () => {
    jest.useFakeTimers();
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]);
    expect(screen.getByText('No budgets set yet')).toBeTruthy();
  });

  it('keeps an added category when its amount is confirmed, and keeps it on a later dismiss', async () => {
    jest.useFakeTimers();
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    await press('4', '0', 'done');
    await fireEvent.press(screen.getByLabelText('Edit budget for Rent'));
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]); // reopened and dismissed
    expect(rowNames()).toEqual(['Rent']);
    expect(screen.getByLabelText('Edit budget for Rent')).toHaveTextContent('$40');
  });

  it('after an added row is dismissed, a focus still reloads from the database when nothing else changed', async () => {
    jest.useFakeTimers();
    const groceries = makeCategory({ name: 'Groceries' });
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByText('Add New'));
    await fireEvent.press(screen.getByText('Rent'));
    await waitForPickerToClose();
    await fireEvent.press(screen.getAllByTestId('sheet-backdrop')[1]);
    makeBudget(groceries, 60);
    await focusScreen();
    expect(rowNames()).toEqual(['Groceries']);
  });

  it('replaces all budgets: a removed row is deleted from the database', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeBudget(makeCategory({ name: 'Transport' }), 30);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    await pressSave();
    expect(savedBudgets()).toEqual(['Transport:30']);
  });

  it('with no rows, clears every budget', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await fireEvent.press(screen.getByLabelText('Remove budget for Groceries'));
    await pressSave();
    expect(savedBudgets()).toEqual([]);
    expect(alert).toHaveBeenCalledWith('Saved', 'Your budgets have been saved.', expect.any(Array));
  });

  it('does not store a budget for the same category twice when saved again', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    await pressSave();
    await pressSave();
    expect(savedBudgets()).toEqual(['Groceries:50']);
  });

  it('tells the user when saving fails, keeps the previous budgets and stays on the screen', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    makeBudget(makeCategory({ name: 'Transport' }), 30);
    await renderWithTheme(<Budgets />);
    const upsert = budgetRepository.upsert;
    let calls = 0;
    jest.spyOn(budgetRepository, 'upsert').mockImplementation((...args) => {
      calls += 1;
      if (calls === 2) throw new Error('disk full');
      return upsert(...args);
    });

    await pressSave();

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('Could not save budgets', 'disk full'); // and no "Saved"
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(savedBudgets()).toEqual(['Groceries:50', 'Transport:30']); // all-or-nothing: nothing was lost
    expect(screen.getByText('Save Budgets')).toBeTruthy(); // still on the screen, rows intact
    expect(rowNames()).toEqual(['Groceries', 'Transport']);
  });

  it('still gives a message when what was thrown is not an Error', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    jest.spyOn(budgetService, 'saveBudgets').mockImplementation(() => {
      throw 'locked';
    });
    await pressSave();
    expect(alert).toHaveBeenCalledWith('Could not save budgets', 'locked');
  });

  it('can be saved again after a failure', async () => {
    makeBudget(makeCategory({ name: 'Groceries' }), 50);
    await renderWithTheme(<Budgets />);
    jest.spyOn(budgetService, 'saveBudgets').mockImplementationOnce(() => {
      throw new Error('busy');
    });
    await pressSave();
    await pressSave();
    expect(alert.mock.calls.map(([title]) => title)).toEqual(['Could not save budgets', 'Saved']);
    expect(savedBudgets()).toEqual(['Groceries:50']);
  });
});
