/**
 * Bill Splitter screen (app/bill-splitter.tsx): enter a total, split it across expense categories with
 * sliders or the calculator, then save one expense per split.
 * Behaviour reference: docs/MANUAL_TESTING.md and docs/GOTCHAS.md (calculator target, slider maximum).
 */
import React from 'react';
import { Alert, Platform, TextInput } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import BillSplitter from '@/app/bill-splitter';
import { transactionService } from '@/services/transactionService';
import { themes } from '@/theme/themes';
import db from '@/database/connection';
import { transactionRepository } from '@/database/repositories/transactionRepository';
import { freshDb } from '../support/db';
import { makeCategory, makeTransaction } from '../support/factories';
import { stubAnimations } from '../support/animation';
import { router, resetRouter } from '../support/router';
import { renderWithTheme } from '../support/render';
import { useEnglishLocale } from '../support/time';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

// The native slider is replaced by a plain view that carries the slider's props, so a test can read
// the maximum and the colour and call `onValueChange` like a drag would.
jest.mock('@react-native-community/slider', () => ({
  __esModule: true,
  default: (props: any) => {
    const { View } = jest.requireActual('react-native');
    return <View testID="split-slider" {...props} />;
  },
}));

// The date picker is native: a stand-in that exposes its props while it is on screen.
let mockPickerProps: any = null;
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: (props: any) => {
    const { View } = jest.requireActual('react-native');
    mockPickerProps = props;
    return <View testID="date-picker" />;
  },
}));

const NOW = new Date(2026, 2, 20, 14, 30, 15);
const colors = themes.dark.colors;

let groceries: number;
let dining: number;
let fuel: number;

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  stubAnimations();
  useEnglishLocale();
  mockPickerProps = null;
  // Everything is faked here (not only Date) so the 300 ms delays can be stepped through.
  jest.useFakeTimers({ now: NOW });
  groceries = makeCategory({ emoji: '🛒', name: 'Groceries' });
  dining = makeCategory({ emoji: '🍽️', name: 'Dining' });
  fuel = makeCategory({ emoji: null, name: 'Fuel' });
  makeCategory({ emoji: '💼', name: 'Salary', type: 'income' });
});

// ---- helpers ----------------------------------------------------------------------------------

const tick = async (ms = 300) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

/** Presses calculator keys by name: digits, '.', '+', '-', '*', '/', 'backspace', 'done'. */
const press = async (...keys: string[]) => {
  for (const key of keys) {
    await fireEvent.press(screen.getByTestId(`key-${key}`));
  }
};

/** Types an amount on the calculator and confirms it. */
const calculate = async (amount: string) => {
  await press(...amount.split(''), 'done');
};

const display = () => screen.getByTestId('calculator-display').props.children as string;
const total = () => screen.getByTestId('total-amount').props.children as string;
const remaining = () => screen.getByTestId('remaining-amount');
const assigned = () => screen.getByTestId('allocated-pct');
const amountPill = (index: number) => screen.getByTestId(`split-amount-${index}`);
const percentage = (index: number) => screen.getByTestId(`split-pct-${index}`);

/** The calculator and the category picker are always mounted; the sheet's pointerEvents says if it is open. */
const isOpen = (testId: string) => {
  let node: any = screen.getByTestId(testId);
  while (node && node.props.pointerEvents === undefined) node = node.parent;
  return node?.props.pointerEvents === 'auto';
};
const calculatorOpen = () => isOpen('calculator-display');
const pickerOpen = () => isOpen('picker-close');

/** Two sheets are mounted, the category picker first and the calculator second. */
const calculatorBackdrop = () => screen.getAllByTestId('sheet-backdrop')[1];

const slider = (index: number) => screen.getAllByTestId('split-slider')[index].props;
const drag = async (index: number, value: number) => {
  await act(async () => slider(index).onValueChange(value));
};

const renderScreen = () => renderWithTheme(<BillSplitter />);

/** Step 1: types the total on the calculator, which is open when the screen starts. */
const enterTotal = async (amount: string) => {
  await calculate(amount);
};

const goToAllocation = async () => {
  await fireEvent.press(screen.getByText('Continue →'));
};

/** Step 2: opens the picker, chooses the category and waits for the calculator that then opens. */
const addSplit = async (label: string) => {
  await fireEvent.press(screen.getByText('Assign Leftovers'));
  await fireEvent.press(screen.getByText(label));
  await tick();
};

/** Starts on step 2 with the given total. */
const startAllocating = async (amount = '100') => {
  await renderScreen();
  await enterTotal(amount);
  await goToAllocation();
};

/** Starts on step 2 with `amount` split into the named categories, each with the amount given. */
const allocate = async (amount: string, splits: [label: string, value: string][]) => {
  await startAllocating(amount);
  for (const [label, value] of splits) {
    await addSplit(label);
    await calculate(value);
  }
};

const saved = () => [...transactionService.getTransactions()].sort((a, b) => a.categoryId! - b.categoryId!);

/** Saved amounts by category id. */
const amountsByCategory = () => Object.fromEntries(saved().map((t) => [t.categoryId, t.amount]));
/** Everything saved, added up in whole cents. */
const savedCents = () => saved().reduce((sum, t) => sum + Math.round(t.amount * 100), 0);

const spyOnAlert = () => jest.spyOn(Alert, 'alert').mockImplementation(() => {});

// ---- step 1: the total ------------------------------------------------------------------------

describe('Bill Splitter: entering the total', () => {
  it('opens with the calculator ready for the total, a zero amount and Continue disabled', async () => {
    await renderScreen();
    expect(screen.getByText('Split Bill')).toBeTruthy();
    expect(screen.getByText('Total Bill Amount')).toBeTruthy();
    expect(total()).toBe('0');
    expect(screen.getByPlaceholderText("What's this bill for?").props.value).toBe('');
    expect(calculatorOpen()).toBe(true);
    expect(screen.getByText('Continue →')).toHaveStyle({ color: colors.onSurfaceVariant });
  });

  it('shows the confirmed total, closes the calculator and enables Continue', async () => {
    await renderScreen();
    await enterTotal('125');
    expect(total()).toBe('125');
    expect(calculatorOpen()).toBe(false);
    expect(screen.getByText('Continue →')).toHaveStyle({ color: colors.onPrimary });
  });

  it('adds up what is typed: 20 + 5.5 gives 25.50', async () => {
    await renderScreen();
    await press('2', '0', '+', '5', '.', '5', 'done');
    expect(total()).toBe('25.50');
  });

  it('keeps Continue disabled for a total of 0 and does not move on', async () => {
    await renderScreen();
    await enterTotal('0');
    await goToAllocation();
    expect(screen.getByText('Split Bill')).toBeTruthy();
    expect(screen.queryByText('Allocate Split')).toBeNull();
  });

  it('keeps Continue disabled for a negative total (2 - 5)', async () => {
    await renderScreen();
    await press('2', '-', '5', 'done');
    expect(total()).toBe('-3');
    await goToAllocation();
    expect(screen.queryByText('Allocate Split')).toBeNull();
  });

  it('reopens the calculator on the current total when the amount is pressed', async () => {
    await renderScreen();
    await enterTotal('80.5');
    expect(calculatorOpen()).toBe(false);
    await fireEvent.press(screen.getByTestId('total-amount-button'));
    expect(calculatorOpen()).toBe(true);
    expect(display()).toBe('80.50');
    await calculate('99');
    expect(total()).toBe('99');
  });

  it('closes the calculator without changing the total when it is dismissed', async () => {
    await renderScreen();
    await enterTotal('40');
    await fireEvent.press(screen.getByTestId('total-amount-button'));
    await press('7');
    await fireEvent.press(calculatorBackdrop());
    expect(calculatorOpen()).toBe(false);
    expect(total()).toBe('40');
  });

  it('moves the cursor to the note 300 ms after the total is confirmed', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockClear(); // the prototype method is already a mock
    await renderScreen();
    await enterTotal('60');
    await tick(299);
    expect(focus).not.toHaveBeenCalled();
    await tick(1);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('does not fail if the screen is gone before the cursor moves to the note', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockClear(); // the prototype method is already a mock
    const { unmount } = await renderScreen();
    await enterTotal('60');
    await unmount();
    await tick();
    expect(focus).not.toHaveBeenCalled();
  });

  it('keeps what is typed in the note', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText("What's this bill for?"), 'Team dinner');
    expect(screen.getByPlaceholderText("What's this bill for?").props.value).toBe('Team dinner');
  });

  it('goes back to the previous screen from the header', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('leaves room for the open calculator under the content (padding follows the reported keypad height)', async () => {
    await renderScreen();
    await fireEvent.layout(screen.getByTestId('calculator-display').parent!, { width: 300, height: 410 });
    expect(JSON.stringify(screen.toJSON())).toContain('"paddingBottom":410');
    await fireEvent.press(calculatorBackdrop());
    expect(JSON.stringify(screen.toJSON())).not.toContain('"paddingBottom":410');
  });

  it('avoids the keyboard with padding on iOS and height on Android', async () => {
    const { unmount } = await renderScreen();
    expect(JSON.stringify(screen.toJSON())).toContain('{"paddingBottom":0}');
    await unmount();
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderScreen();
    expect(JSON.stringify(screen.toJSON())).not.toContain('{"paddingBottom":0}');
  });
});

// ---- step 1: the date and time ----------------------------------------------------------------

describe('Bill Splitter: choosing the date', () => {
  /** Opens the picker by pressing the shown date or time, and answers it (undefined = cancelled). */
  const pick = async (shown: string, answer?: Date) => {
    await fireEvent.press(screen.getByText(shown));
    await act(async () => mockPickerProps.onValueChange({}, answer));
  };

  it('starts at the moment the screen was opened', async () => {
    await renderScreen();
    expect(screen.getByText('3/20/2026')).toBeTruthy();
    expect(screen.getByText('02:30 PM')).toBeTruthy();
    expect(screen.queryByTestId('date-picker')).toBeNull();
  });

  it('saves every slice with the chosen date and time', async () => {
    await renderScreen();
    await pick('3/20/2026', new Date(2026, 1, 14));
    await pick('02:30 PM', new Date(2026, 1, 14, 19, 45));
    await enterTotal('100');
    await goToAllocation();
    await addSplit('🍽️ Dining');
    await calculate('60');
    await addSplit('Fuel');
    await calculate('40');
    await fireEvent.press(screen.getByText('Finalize Split'));
    const chosen = new Date(2026, 1, 14, 19, 45).toISOString();
    expect(saved().map((t) => t.date)).toEqual([chosen, chosen]);
  });

  it('changing the date keeps the time, and cancelling keeps both', async () => {
    await renderScreen();
    await pick('3/20/2026', new Date(2026, 2, 5));
    expect(screen.getByText('3/5/2026')).toBeTruthy();
    expect(screen.getByText('02:30 PM')).toBeTruthy();
    await pick('3/5/2026');
    expect(screen.queryByTestId('date-picker')).toBeNull();
    expect(screen.getByText('3/5/2026')).toBeTruthy();
    expect(screen.getByText('02:30 PM')).toBeTruthy();
  });

  it('is kept when going to the allocation step and back', async () => {
    await renderScreen();
    await pick('3/20/2026', new Date(2026, 2, 5));
    await enterTotal('100');
    await goToAllocation();
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(screen.getByText('3/5/2026')).toBeTruthy();
  });
});

// ---- step 2: the allocation screen ------------------------------------------------------------

describe('Bill Splitter: allocation screen', () => {
  it('starts with nothing assigned, the whole total remaining and an empty state', async () => {
    await startAllocating('100');
    expect(screen.getByText('Allocate Split')).toBeTruthy();
    expect(screen.getByText('Allocation Status')).toBeTruthy();
    expect(assigned()).toHaveTextContent('0% Assigned');
    expect(remaining()).toHaveTextContent('$100.00');
    expect(screen.getByText('No categories added yet')).toBeTruthy();
    expect(screen.getByText('Tap Assign Leftovers to choose an expense category.')).toBeTruthy();
    expect(screen.getByText('Pick an expense category to allocate')).toBeTruthy();
    expect(screen.getByTestId('progress-remaining')).toHaveStyle({ flex: 100 });
    expect(screen.queryByTestId('progress-segment-0')).toBeNull();
  });

  it('goes back to the total with the total and the note kept', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText("What's this bill for?"), 'Dinner');
    await enterTotal('100');
    await goToAllocation();
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByText('Split Bill')).toBeTruthy();
    expect(total()).toBe('100');
    expect(screen.getByPlaceholderText("What's this bill for?").props.value).toBe('Dinner');
  });

  it('leaves room for the open calculator under the content on this step too', async () => {
    await startAllocating('100');
    await addSplit('🍽️ Dining'); // opens the calculator for the new row
    await fireEvent.layout(screen.getByTestId('calculator-display').parent!, { width: 300, height: 380 });
    expect(JSON.stringify(screen.toJSON())).toContain('"paddingBottom":380');
  });

  describe('choosing categories', () => {
    it('lists only expense categories, most used first, then by name', async () => {
      makeTransaction({ categoryId: fuel });
      makeTransaction({ categoryId: fuel });
      makeTransaction({ categoryId: groceries });
      await startAllocating();
      expect(pickerOpen()).toBe(false);
      await fireEvent.press(screen.getByText('Assign Leftovers'));
      expect(pickerOpen()).toBe(true);
      expect(screen.getByText('Pick Expense Category')).toBeTruthy();
      const chips = screen.getAllByText(/^(🍽️ Dining|Fuel|🛒 Groceries|💼 Salary)$/).map((n) => n.props.children.join(''));
      expect(chips).toEqual(['Fuel', '🛒 Groceries', '🍽️ Dining']);
    });

    it('closes the picker from its close button without adding anything', async () => {
      await startAllocating();
      await fireEvent.press(screen.getByText('Assign Leftovers'));
      await fireEvent.press(screen.getByTestId('picker-close'));
      expect(pickerOpen()).toBe(false);
      expect(screen.getByText('No categories added yet')).toBeTruthy();
    });

    it('adds the chosen category as a row at 0, closes the picker and opens the calculator for it after 300 ms', async () => {
      await startAllocating('100');
      await fireEvent.press(screen.getByText('Assign Leftovers'));
      await fireEvent.press(screen.getByText('🛒 Groceries'));
      expect(pickerOpen()).toBe(false);
      expect(screen.getByText('Groceries')).toBeTruthy();
      expect(screen.getByText('🛒')).toBeTruthy();
      expect(amountPill(0)).toHaveTextContent('$0.00');
      expect(percentage(0)).toHaveTextContent('0% of total');
      expect(screen.queryByText('No categories added yet')).toBeNull();
      expect(calculatorOpen()).toBe(false);
      await tick(299);
      expect(calculatorOpen()).toBe(false);
      await tick(1);
      expect(calculatorOpen()).toBe(true);
      expect(display()).toBe('0');
    });

    it('shows a money bag for a category without an emoji', async () => {
      await startAllocating();
      await addSplit('Fuel');
      expect(screen.getByText('Fuel')).toBeTruthy();
      expect(screen.getByText('💰')).toBeTruthy();
    });

    it('no longer offers a category that is already a row, and offers it again once the row is removed', async () => {
      await startAllocating();
      await addSplit('🍽️ Dining');
      await fireEvent.press(screen.getByText('Assign Leftovers'));
      expect(screen.queryByText('🍽️ Dining')).toBeNull();
      expect(screen.getByText('Fuel')).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('Remove Dining'));
      expect(screen.getByText('🍽️ Dining')).toBeTruthy();
    });

    it('disables Assign Leftovers once every expense category is a row, and says so', async () => {
      await startAllocating();
      await addSplit('🍽️ Dining');
      await addSplit('Fuel');
      expect(screen.getByText('Pick an expense category to allocate')).toBeTruthy();
      await addSplit('🛒 Groceries');
      expect(screen.getByText('All expense categories are already added')).toBeTruthy();
      expect(screen.queryByText('Pick an expense category to allocate')).toBeNull();
      await fireEvent.press(screen.getByText('Assign Leftovers'));
      expect(pickerOpen()).toBe(false);
      await fireEvent.press(screen.getByLabelText('Remove Fuel'));
      expect(screen.getByText('Pick an expense category to allocate')).toBeTruthy();
      await fireEvent.press(screen.getByText('Assign Leftovers'));
      expect(pickerOpen()).toBe(true);
    });

    it('removes only the row whose cross is pressed and gives its amount back', async () => {
      await allocate('100', [['🍽️ Dining', '30'], ['Fuel', '20'], ['🛒 Groceries', '10']]);
      expect(remaining()).toHaveTextContent('$40.00');
      await fireEvent.press(screen.getByLabelText('Remove Fuel'));
      expect(screen.queryByLabelText('Remove Fuel')).toBeNull();
      expect(screen.getByText('Dining')).toBeTruthy();
      expect(screen.getByText('Groceries')).toBeTruthy();
      expect(amountPill(0)).toHaveTextContent('$30.00');
      expect(amountPill(1)).toHaveTextContent('$10.00');
      expect(remaining()).toHaveTextContent('$60.00');
      expect(assigned()).toHaveTextContent('40% Assigned');
    });

    it('shows the empty state again when the last row is removed', async () => {
      await allocate('100', [['Fuel', '30']]);
      await fireEvent.press(screen.getByLabelText('Remove Fuel'));
      expect(screen.getByText('No categories added yet')).toBeTruthy();
      expect(remaining()).toHaveTextContent('$100.00');
    });
  });

  describe('setting an amount with the calculator', () => {
    it('sets the amount and the percentage, and updates what is assigned and remaining', async () => {
      await allocate('200', [['🛒 Groceries', '50']]);
      expect(amountPill(0)).toHaveTextContent('$50.00');
      expect(percentage(0)).toHaveTextContent('25% of total');
      expect(assigned()).toHaveTextContent('25% Assigned');
      expect(remaining()).toHaveTextContent('$150.00');
      expect(calculatorOpen()).toBe(false);
    });

    it('edits the first row (index 0, a falsy index) and not the total', async () => {
      await allocate('200', [['🛒 Groceries', '50']]);
      await fireEvent.press(amountPill(0));
      expect(display()).toBe('50');
      await calculate('80');
      expect(amountPill(0)).toHaveTextContent('$80.00');
      expect(remaining()).toHaveTextContent('$120.00'); // the total is still 200
      await fireEvent.press(screen.getByLabelText('Go back'));
      expect(total()).toBe('200');
    });

    it('opens the calculator on the amount of the row that was pressed', async () => {
      await allocate('200', [['🍽️ Dining', '50'], ['Fuel', '12.5'], ['🛒 Groceries', '0']]);
      await fireEvent.press(amountPill(1));
      expect(display()).toBe('12.50');
      await fireEvent.press(amountPill(0));
      expect(display()).toBe('50');
      await fireEvent.press(amountPill(2));
      expect(display()).toBe('0');
    });

    it('can set each row separately', async () => {
      await allocate('100', [['🍽️ Dining', '60'], ['Fuel', '25']]);
      expect(amountPill(0)).toHaveTextContent('$60.00');
      expect(amountPill(1)).toHaveTextContent('$25.00');
      expect(remaining()).toHaveTextContent('$15.00');
      await fireEvent.press(amountPill(1));
      await calculate('10');
      expect(amountPill(0)).toHaveTextContent('$60.00');
      expect(amountPill(1)).toHaveTextContent('$10.00');
    });

    it('cannot give a row more than what the other rows leave: 50 on top of 70 becomes 30', async () => {
      await allocate('100', [['🍽️ Dining', '70'], ['Fuel', '50']]);
      expect(amountPill(1)).toHaveTextContent('$30.00');
      expect(percentage(1)).toHaveTextContent('30% of total');
      expect(remaining()).toHaveTextContent('$0.00');
      expect(assigned()).toHaveTextContent('100% Assigned');
    });

    it('lets a row grow into what another row gave up, but not past the total', async () => {
      await allocate('100', [['🍽️ Dining', '70'], ['Fuel', '30']]);
      await fireEvent.press(amountPill(0));
      await calculate('90'); // the other row holds 30, so 70 is the most
      expect(amountPill(0)).toHaveTextContent('$70.00');
    });

    it('turns a negative result into 0', async () => {
      await allocate('100', [['Fuel', '40']]);
      await fireEvent.press(amountPill(0));
      await press('2', '-', '5', 'done');
      expect(amountPill(0)).toHaveTextContent('$0.00');
      expect(percentage(0)).toHaveTextContent('0% of total');
    });

    it('rounds an amount to cents and the percentage to two decimals: 10 / 3', async () => {
      await allocate('10', [['Fuel', '10/3']]);
      expect(amountPill(0)).toHaveTextContent('$3.33');
      expect(percentage(0)).toHaveTextContent('33% of total');
      expect(assigned()).toHaveTextContent('33% Assigned');
      expect(remaining()).toHaveTextContent('$6.67');
    });

    it('closes the calculator when a row is removed, so it is never aimed at a row that has moved', async () => {
      await allocate('100', [['🍽️ Dining', '30'], ['Fuel', '20']]);
      await fireEvent.press(amountPill(1)); // calculator open on Fuel (row 1)
      expect(calculatorOpen()).toBe(true);
      await fireEvent.press(screen.getByLabelText('Remove Dining')); // Fuel is now row 0
      expect(calculatorOpen()).toBe(false);
      expect(amountPill(0)).toHaveTextContent('$20.00');
      expect(remaining()).toHaveTextContent('$80.00');
    });

    it('closes the calculator when the only row is removed, and the next row opens its own', async () => {
      await startAllocating('100');
      await addSplit('Fuel'); // calculator open for row 0
      await fireEvent.press(screen.getByLabelText('Remove Fuel'));
      expect(calculatorOpen()).toBe(false);
      expect(screen.getByText('No categories added yet')).toBeTruthy();
      await addSplit('Fuel');
      expect(calculatorOpen()).toBe(true);
      await calculate('25');
      expect(amountPill(0)).toHaveTextContent('$25.00');
    });

    it('dismissing the calculator keeps the amount as it was', async () => {
      await allocate('100', [['Fuel', '40']]);
      await fireEvent.press(amountPill(0));
      await press('9');
      await fireEvent.press(calculatorBackdrop());
      expect(calculatorOpen()).toBe(false);
      expect(amountPill(0)).toHaveTextContent('$40.00');
    });
  });

  describe('setting an amount with the slider', () => {
    it('starts each slider at its percentage with a maximum of what the other rows leave over', async () => {
      await allocate('100', [['🍽️ Dining', '70']]);
      await addSplit('Fuel');
      expect(slider(0)).toMatchObject({ minimumValue: 0, maximumValue: 100, value: 70 });
      expect(slider(1)).toMatchObject({ minimumValue: 0, maximumValue: 30, value: 0 });
    });

    it('works out the maximum from the total: 200 with 50 given to another row leaves 75%', async () => {
      await allocate('200', [['🍽️ Dining', '50']]);
      await addSplit('Fuel');
      expect(slider(1).maximumValue).toBe(75);
    });

    it('moves the amount, the percentage and the remainder as the slider is dragged', async () => {
      await allocate('200', [['Fuel', '0']]);
      await drag(0, 25);
      expect(amountPill(0)).toHaveTextContent('$50.00');
      expect(percentage(0)).toHaveTextContent('25% of total');
      expect(remaining()).toHaveTextContent('$150.00');
      expect(assigned()).toHaveTextContent('25% Assigned');
    });

    it('shrinks the other sliders maximum as a row grows', async () => {
      await allocate('100', [['🍽️ Dining', '0'], ['Fuel', '0']]);
      expect(slider(1).maximumValue).toBe(100);
      await drag(0, 45);
      expect(slider(1).maximumValue).toBeCloseTo(55, 10);
      expect(slider(0).maximumValue).toBe(100); // its own maximum does not shrink while it is dragged
    });

    it('stops at what is left for the row: dragging past the maximum gives the maximum', async () => {
      await allocate('100', [['🍽️ Dining', '70'], ['Fuel', '0']]);
      await drag(1, 50);
      expect(amountPill(1)).toHaveTextContent('$30.00');
      expect(percentage(1)).toHaveTextContent('30% of total');
      expect(remaining()).toHaveTextContent('$0.00');
    });

    it('never goes below zero', async () => {
      await allocate('100', [['Fuel', '40']]);
      await drag(0, -12);
      expect(amountPill(0)).toHaveTextContent('$0.00');
      expect(percentage(0)).toHaveTextContent('0% of total');
    });

    it('keeps the amount unrounded while dragging, shows cents, and the percentage to two decimals', async () => {
      await allocate('100', [['Fuel', '0']]);
      await drag(0, 33.333333);
      expect(amountPill(0)).toHaveTextContent('$33.33');
      expect(percentage(0)).toHaveTextContent('33% of total');
      expect(slider(0).value).toBe(33.33);
    });

    it('keeps the percentages of the other rows when one is dragged', async () => {
      await allocate('100', [['🍽️ Dining', '20'], ['Fuel', '30']]);
      await drag(0, 25);
      expect(amountPill(0)).toHaveTextContent('$25.00');
      expect(amountPill(1)).toHaveTextContent('$30.00');
      expect(percentage(1)).toHaveTextContent('30% of total');
    });
  });

  describe('the progress bar', () => {
    it('has a segment per row sized by its amount, then the remainder, in the theme colours', async () => {
      await allocate('100', [['🍽️ Dining', '30'], ['Fuel', '20']]);
      expect(screen.getByTestId('progress-segment-0')).toHaveStyle({ flex: 30, backgroundColor: colors.primary });
      expect(screen.getByTestId('progress-segment-1')).toHaveStyle({ flex: 20, backgroundColor: colors.tertiaryContainer });
      expect(screen.getByTestId('progress-remaining')).toHaveStyle({ flex: 50, backgroundColor: colors.surfaceContainerHighest });
    });

    it('has no remainder segment once everything is assigned, and none for a row at 0', async () => {
      await allocate('100', [['🍽️ Dining', '100'], ['Fuel', '0']]);
      expect(screen.queryByTestId('progress-remaining')).toBeNull();
      expect(screen.getByTestId('progress-segment-0')).toBeTruthy();
      expect(screen.queryByTestId('progress-segment-1')).toBeNull();
    });

    it('colours rows primary, tertiary, secondary, primary container, and then starts over, on the bar and the slider', async () => {
      makeCategory({ name: 'Gifts' });
      makeCategory({ name: 'Health' });
      await allocate('100', [
        ['🍽️ Dining', '10'],
        ['Fuel', '10'],
        ['Gifts', '10'],
        ['Health', '10'],
        ['🛒 Groceries', '10'],
      ]);
      const expected = [
        colors.primary,
        colors.tertiaryContainer,
        colors.secondary,
        colors.primaryContainer,
        colors.primary,
      ];
      expected.forEach((color, index) => {
        expect(screen.getByTestId(`progress-segment-${index}`)).toHaveStyle({ backgroundColor: color });
        expect(slider(index).minimumTrackTintColor).toBe(color);
        expect(slider(index).thumbTintColor).toBe(color);
        expect(slider(index).maximumTrackTintColor).toBe(colors.surfaceContainerHighest);
      });
    });
  });

  describe('moving between the steps', () => {
    it('Continue closes the total calculator and discards what was typed but not confirmed', async () => {
      await renderScreen();
      await enterTotal('100');
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await press('4', '0');
      expect(calculatorOpen()).toBe(true);
      await goToAllocation();
      expect(screen.getByText('Allocate Split')).toBeTruthy();
      expect(calculatorOpen()).toBe(false);
      expect(remaining()).toHaveTextContent('$100.00'); // the total is still 100
    });

    it('a row added after that opens its own calculator and edits the row, not the total', async () => {
      await renderScreen();
      await enterTotal('100');
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await goToAllocation();
      await addSplit('Fuel');
      await calculate('30');
      expect(amountPill(0)).toHaveTextContent('$30.00');
      expect(remaining()).toHaveTextContent('$70.00');
    });

    it('going back to the total closes a calculator that was open for a row', async () => {
      await startAllocating('100');
      await addSplit('Fuel'); // calculator open for row 0
      await fireEvent.press(screen.getByLabelText('Go back'));
      expect(screen.getByText('Split Bill')).toBeTruthy();
      expect(calculatorOpen()).toBe(false);
    });
  });

  describe('changing the total after splitting', () => {
    it('works the percentages out from the amounts and the new total when it is raised', async () => {
      await allocate('100', [['🍽️ Dining', '30'], ['Fuel', '20']]);
      await fireEvent.press(screen.getByLabelText('Go back'));
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await calculate('200');
      await goToAllocation();
      expect(percentage(0)).toHaveTextContent('15% of total');
      expect(percentage(1)).toHaveTextContent('10% of total');
      expect(assigned()).toHaveTextContent('25% Assigned');
      expect(remaining()).toHaveTextContent('$150.00');
      expect(slider(0).value).toBe(15);
      expect(slider(1).maximumValue).toBe(85); // 200 - 30 = 170 of 200
    });

    it('says the split is over-allocated, by how much, when the total is lowered below it', async () => {
      await allocate('100', [['Fuel', '60']]);
      await fireEvent.press(screen.getByLabelText('Go back'));
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await calculate('50');
      await goToAllocation();
      expect(amountPill(0)).toHaveTextContent('$60.00');
      expect(percentage(0)).toHaveTextContent('120% of total'); // of the current total, not the old one
      expect(assigned()).toHaveTextContent('120% Assigned');
      expect(remaining()).toHaveTextContent('$10.00');
      expect(screen.getByText('Over-allocated')).toBeTruthy();
      expect(screen.queryByText('Remaining')).toBeNull();
      expect(screen.queryByText('$0.00')).toBeNull(); // never "$0.00 left" for too much
      expect(slider(0).maximumValue).toBe(120); // the slider's range always covers the current value
      expect(screen.queryByTestId('progress-remaining')).toBeNull();
    });

    it('goes back to Remaining once the split fits the total again', async () => {
      await allocate('100', [['Fuel', '60']]);
      await fireEvent.press(screen.getByLabelText('Go back'));
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await calculate('50');
      await goToAllocation();
      await fireEvent.press(amountPill(0));
      await calculate('40');
      expect(screen.getByText('Remaining')).toBeTruthy();
      expect(screen.queryByText('Over-allocated')).toBeNull();
      expect(remaining()).toHaveTextContent('$10.00');
      expect(percentage(0)).toHaveTextContent('80% of total');
    });

    it('blocks Finalize while over-allocated, with a message about too much and not about money left', async () => {
      const alert = spyOnAlert();
      await allocate('100', [['Fuel', '60']]);
      await fireEvent.press(screen.getByLabelText('Go back'));
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await calculate('50');
      await goToAllocation();
      await fireEvent.press(screen.getByText('Finalize Split'));
      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert).toHaveBeenCalledWith(
        'Allocation too high',
        'You have allocated $10.00 more than the bill total of $50.00. Reduce a split before finalizing.'
      );
      expect(saved()).toHaveLength(0);
      expect(router.back).not.toHaveBeenCalled();
    });

    it('lets the rows be saved after the total is raised to match them again', async () => {
      await allocate('100', [['Fuel', '60']]);
      await fireEvent.press(screen.getByLabelText('Go back'));
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await calculate('60');
      await goToAllocation();
      await fireEvent.press(screen.getByText('Finalize Split'));
      expect(saved().map((t) => t.amount)).toEqual([60]);
    });

    it('saves exactly the new total when the split is one cent over it: the last row gives the cent back', async () => {
      const alert = spyOnAlert();
      await allocate('100', [['🍽️ Dining', '60'], ['Fuel', '40']]);
      await fireEvent.press(screen.getByLabelText('Go back'));
      await fireEvent.press(screen.getByTestId('total-amount-button'));
      await calculate('99.99');
      await goToAllocation();
      await fireEvent.press(screen.getByText('Finalize Split'));
      expect(alert).not.toHaveBeenCalled();
      expect(amountsByCategory()).toEqual({ [dining]: 60, [fuel]: 39.99 });
      expect(savedCents()).toBe(9999);
    });
  });
});

// ---- finalizing -------------------------------------------------------------------------------

describe('Bill Splitter: finalizing', () => {
  it('does nothing while nothing is assigned', async () => {
    const alert = spyOnAlert();
    await startAllocating('100');
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).not.toHaveBeenCalled();
    expect(saved()).toHaveLength(0);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('styles Finalize as available only once something is assigned', async () => {
    await startAllocating('100');
    expect(screen.getByText('Finalize Split')).toHaveStyle({ color: colors.onSurfaceVariant });
    await addSplit('Fuel');
    await calculate('10');
    expect(screen.getByText('Finalize Split')).toHaveStyle({ color: colors.onPrimary });
  });

  it('refuses to save while money is left, and says how much', async () => {
    const alert = spyOnAlert();
    await allocate('100', [['Fuel', '40']]);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(
      'Allocation incomplete',
      'You have $60.00 left unallocated. Please allocate the full amount before finalizing.'
    );
    expect(saved()).toHaveLength(0);
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByText('Allocate Split')).toBeTruthy();
  });

  it('refuses when two cents are left', async () => {
    const alert = spyOnAlert();
    await allocate('100', [['Fuel', '99.98']]);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert.mock.calls[0][1]).toContain('$0.02 left unallocated');
    expect(saved()).toHaveLength(0);
  });

  it('saves one expense per split with its category, amount, the note and the time the screen was opened, then goes back', async () => {
    const alert = spyOnAlert();
    await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText("What's this bill for?"), 'Team dinner');
    await enterTotal('100');
    await goToAllocation();
    await addSplit('🍽️ Dining');
    await calculate('60.5');
    await addSplit('🛒 Groceries');
    await calculate('39.5');
    expect(Date.now()).toBeGreaterThan(NOW.getTime()); // time has passed since the screen opened
    await fireEvent.press(screen.getByText('Finalize Split'));

    expect(alert).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(saved()).toMatchObject([
      { categoryId: groceries, amount: 39.5, type: 'expense', note: 'Team dinner', date: NOW.toISOString() },
      { categoryId: dining, amount: 60.5, type: 'expense', note: 'Team dinner', date: NOW.toISOString() },
    ]);
    expect(saved()).toHaveLength(2);
  });

  it('saves no note when the note is blank', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText("What's this bill for?"), '   ');
    await enterTotal('20');
    await goToAllocation();
    await addSplit('Fuel');
    await calculate('20');
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(saved()[0].note).toBeNull();

  });

  it('trims spaces around the note', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByPlaceholderText("What's this bill for?"), '  Rent share  ');
    await enterTotal('20');
    await goToAllocation();
    await addSplit('Fuel');
    await calculate('20');
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(saved()[0].note).toBe('Rent share');
  });

  it('skips rows left at 0', async () => {
    await allocate('100', [['🍽️ Dining', '100'], ['Fuel', '0']]);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(saved()).toMatchObject([{ categoryId: dining, amount: 100 }]);
    expect(saved()).toHaveLength(1);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('saves the amounts after the user moved them with the sliders, to the cent', async () => {
    await allocate('80', [['🍽️ Dining', '0'], ['Fuel', '0']]);
    await drag(0, 62.5);
    await drag(1, 37.5);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(saved()).toMatchObject([
      { categoryId: dining, amount: 50 },
      { categoryId: fuel, amount: 30 },
    ]);
  });

  it('makes the saved amounts add up to the total exactly: three slider thirds of 100 save 33.33, 33.33 and 33.34', async () => {
    const alert = spyOnAlert();
    await allocate('100', [['🍽️ Dining', '0'], ['Fuel', '0'], ['🛒 Groceries', '0']]);
    await drag(0, 33.333333);
    await drag(1, 33.333333);
    await drag(2, 33.333333);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).not.toHaveBeenCalled();
    expect(amountsByCategory()).toEqual({ [dining]: 33.33, [fuel]: 33.33, [groceries]: 33.34 });
    expect(savedCents()).toBe(10000);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('makes $10 split three ways save 3.33, 3.33 and 3.34', async () => {
    const alert = spyOnAlert();
    await allocate('10', [['🍽️ Dining', '10/3'], ['Fuel', '10/3'], ['🛒 Groceries', '10/3']]);
    expect(remaining()).toHaveTextContent('$0.01');
    expect(amountPill(2)).toHaveTextContent('$3.33'); // the screen shows what the user entered
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).not.toHaveBeenCalled();
    expect(amountsByCategory()).toEqual({ [dining]: 3.33, [fuel]: 3.33, [groceries]: 3.34 });
    expect(savedCents()).toBe(1000);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('gives the remainder to the last row that is saved, not to a row left at 0', async () => {
    makeCategory({ emoji: '🎁', name: 'Gifts' });
    await allocate('10', [['🍽️ Dining', '10/3'], ['Fuel', '10/3'], ['🛒 Groceries', '10/3'], ['🎁 Gifts', '0']]);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(amountsByCategory()).toEqual({ [dining]: 3.33, [fuel]: 3.33, [groceries]: 3.34 });
    expect(saved()).toHaveLength(3);
  });

  it('blocks a split that is two cents over the total, though one cent is tolerated', async () => {
    const alert = spyOnAlert();
    await allocate('100', [['🍽️ Dining', '60'], ['Fuel', '40']]);
    await fireEvent.press(screen.getByLabelText('Go back'));
    await fireEvent.press(screen.getByTestId('total-amount-button'));
    await calculate('99.98');
    await goToAllocation();
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).toHaveBeenCalledWith(
      'Allocation too high',
      'You have allocated $0.02 more than the bill total of $99.98. Reduce a split before finalizing.'
    );
    expect(saved()).toHaveLength(0);
  });

  it('saves amounts whose cents are not exact in floating point as typed: 0.29', async () => {
    await allocate('0.29', [['Fuel', '0.29']]);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(amountsByCategory()).toEqual({ [fuel]: 0.29 });
  });

  it('drops a last row that would be left at 0 after giving its cent back', async () => {
    await allocate('100', [['🍽️ Dining', '99.99'], ['Fuel', '0.01']]);
    await fireEvent.press(screen.getByLabelText('Go back'));
    await fireEvent.press(screen.getByTestId('total-amount-button'));
    await calculate('99.99');
    await goToAllocation();
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(amountsByCategory()).toEqual({ [dining]: 99.99 });
    expect(saved()).toHaveLength(1);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('changes nothing when the rows already add up exactly', async () => {
    await allocate('100.10', [['🍽️ Dining', '60.05'], ['Fuel', '40.05']]);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(amountsByCategory()).toEqual({ [dining]: 60.05, [fuel]: 40.05 });
    expect(savedCents()).toBe(10010);
  });

  it('rounds slider amounts to whole cents on the screen as well as when saving', async () => {
    await allocate('100', [['Fuel', '0']]);
    await drag(0, 12.3456);
    expect(amountPill(0)).toHaveTextContent('$12.35');
    expect(assigned()).toHaveTextContent('12% Assigned');
    expect(remaining()).toHaveTextContent('$87.65');
  });

  it('saves nothing, says why and stays on the screen when one row cannot be saved, so a retry cannot duplicate rows', async () => {
    const alert = spyOnAlert();
    await allocate('100', [['🍽️ Dining', '60'], ['Fuel', '40']]);
    db.runSync('DELETE FROM categories WHERE id = ?', [fuel]);
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('Could not save split', `Category with id ${fuel} does not exist.`);
    expect(saved()).toHaveLength(0); // the Dining row was not saved either
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByText('Allocate Split')).toBeTruthy();
    await fireEvent.press(screen.getByText('Finalize Split')); // retry
    expect(alert).toHaveBeenCalledTimes(2);
    expect(saved()).toHaveLength(0);
  });

  it('rolls back every row when the database fails part way', async () => {
    const alert = spyOnAlert();
    await allocate('100', [['🍽️ Dining', '60'], ['Fuel', '40']]);
    const create = transactionRepository.create;
    let calls = 0;
    jest.spyOn(transactionRepository, 'create').mockImplementation((t) => {
      calls += 1;
      if (calls === 2) throw new Error('disk is full');
      return create(t);
    });
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).toHaveBeenCalledWith('Could not save split', 'disk is full');
    expect(saved()).toHaveLength(0);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('uses a generic message when something that is not an error is thrown', async () => {
    const alert = spyOnAlert();
    await allocate('100', [['Fuel', '100']]);
    jest.spyOn(transactionService, 'addTransactions').mockImplementation(() => {
      throw 'boom';
    });
    await fireEvent.press(screen.getByText('Finalize Split'));
    expect(alert).toHaveBeenCalledWith('Could not save split', 'An unexpected error occurred.');
    expect(router.back).not.toHaveBeenCalled();
  });
});
