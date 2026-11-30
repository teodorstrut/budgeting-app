/**
 * Categories screen (app/manage-categories.tsx): list, add, edit and delete categories, split by
 * Expense / Income, with a count of linked transactions and a "Shared with You" section.
 */
import React from 'react';
import { Alert, Keyboard, StyleSheet } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import ManageCategories from '@/app/manage-categories';
import db from '@/database/connection';
import { categoryRepository } from '@/database/repositories/categoryRepository';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeCategory, makeTransaction } from '../support/factories';
import { focusScreen } from '../support/focus';
import { stubAnimations } from '../support/animation';
import { router, resetRouter, setSearchParams } from '../support/router';
import { renderWithTheme } from '../support/render';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

let timing: ReturnType<typeof stubAnimations>['timing'];
let alert: jest.SpyInstance;

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  timing = stubAnimations().timing;
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

/** The add/edit sheet is always mounted; it counts as open when its backdrop takes touches. */
const isSheetOpen = () => screen.getByTestId('sheet-backdrop').parent!.props.pointerEvents === 'auto';

/** Names of the category rows on screen, in order (every row has a "linked transaction(s)" line). */
const listedNames = () =>
  screen
    .queryAllByText(/linked transactions?$/)
    .map((meta) => {
      const info = meta.parent!;
      return info.children
        .map((child) => (typeof child === 'string' ? child : child.props.children))
        .flat()[0] as string;
    });

/** Style value of the closest ancestor (starting at the element itself) that sets it. */
const inheritedStyle = (element: ReturnType<typeof screen.getByText>, prop: string) => {
  let node: typeof element | null = element;
  while (node) {
    const value = (StyleSheet.flatten(node.props.style) as Record<string, unknown> | undefined)?.[prop];
    if (value !== undefined) return value;
    node = node.parent;
  }
  return undefined;
};

/** Tells the sheet it was measured at this height, like the device does after the first layout. */
const layoutSheet = async (height: number) => {
  let node: ReturnType<typeof screen.getByText> | null = screen.getByText('Cancel');
  while (node && typeof node.props.onLayout !== 'function') node = node.parent;
  await fireEvent(node!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } });
};

const rowsOf =(...names: string[]) => names.forEach((name) => makeCategory({ name }));

const allCategories = () => categoryRepository.getAll();
const byName = (name: string) => allCategories().find((c) => c.name === name);

const openAdd = async () => {
  await fireEvent.press(screen.getByText(/^\+ Add /));
};

describe('Categories screen: list', () => {
  it('shows the Expense tab by default, with its categories and linked transaction counts', async () => {
    const groceries = makeCategory({ emoji: '🛒', name: 'Groceries' });
    makeCategory({ emoji: '💼', name: 'Salary', type: 'income' });
    makeTransaction({ categoryId: groceries });
    makeTransaction({ categoryId: groceries });
    await renderWithTheme(<ManageCategories />);

    expect(screen.getByText('Categories')).toBeTruthy();
    expect(screen.getByText('Expense Categories')).toBeTruthy();
    expect(screen.getByText('+ Add Expense')).toBeTruthy();
    expect(screen.getByText('🛒')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('2 linked transactions')).toBeTruthy();
    expect(screen.queryByText('Salary')).toBeNull();
  });

  it('says "1 linked transaction" in the singular and "0 linked transactions" when unused', async () => {
    const used = makeCategory({ name: 'Used' });
    makeCategory({ name: 'Unused' });
    makeTransaction({ categoryId: used });
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('1 linked transaction')).toBeTruthy();
    expect(screen.getByText('0 linked transactions')).toBeTruthy();
  });

  it('counts transactions of every kind, and ignores transactions without a category', async () => {
    const cat = makeCategory({ name: 'Mixed' });
    makeTransaction({ categoryId: cat });
    makeTransaction({ categoryId: cat, type: 'income' });
    makeTransaction({ categoryId: cat, ownerKey: 'bob', isReadOnly: 1 });
    makeTransaction({ categoryId: null });
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('3 linked transactions')).toBeTruthy();
  });

  it('lists categories alphabetically', async () => {
    rowsOf('Zoo', 'apple', 'Mango');
    await renderWithTheme(<ManageCategories />);
    expect(listedNames()).toEqual(['apple', 'Mango', 'Zoo']);
  });

  it('shows a tag icon instead of an emoji for a category without one', async () => {
    makeCategory({ emoji: null, name: 'Plain' });
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('🏷️')).toBeTruthy();
  });

  it('shows an empty state for an expense list with nothing in it', async () => {
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('No expense categories')).toBeTruthy();
    expect(screen.getByText('Tap "Add Expense" to create your first expense category.')).toBeTruthy();
  });

  it('switches to the Income tab and back', async () => {
    makeCategory({ name: 'Groceries' });
    makeCategory({ name: 'Salary', type: 'income' });
    await renderWithTheme(<ManageCategories />);

    await fireEvent.press(screen.getByText('Income'));
    expect(screen.getByText('Income Categories')).toBeTruthy();
    expect(screen.getByText('+ Add Income')).toBeTruthy();
    expect(screen.getByText('Salary')).toBeTruthy();
    expect(screen.queryByText('Groceries')).toBeNull();

    await fireEvent.press(screen.getByText('Expense'));
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.queryByText('Salary')).toBeNull();
  });

  it('shows an empty state for the Income tab too', async () => {
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByText('Income'));
    expect(screen.getByText('No income categories')).toBeTruthy();
    expect(screen.getByText('Tap "Add Income" to create your first income category.')).toBeTruthy();
  });

  it('colours the active tab by type: the warning colour for Expense, the primary colour for Income', async () => {
    await renderWithTheme(<ManageCategories />);
    expect(inheritedStyle(screen.getByText('Expense'), 'backgroundColor')).toBe(themes.dark.colors.secondary);
    await fireEvent.press(screen.getByText('Income'));
    expect(inheritedStyle(screen.getByText('Income'), 'backgroundColor')).toBe(themes.dark.colors.primary);
    expect(screen.getByText('Income')).toHaveStyle({ color: themes.dark.colors.onPrimary });
  });

  it('opens on the type given in the route params', async () => {
    makeCategory({ name: 'Groceries' });
    makeCategory({ name: 'Salary', type: 'income' });
    setSearchParams({ type: 'income' });
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('Income Categories')).toBeTruthy();
    expect(screen.getByText('Salary')).toBeTruthy();
  });

  it('falls back to Expense when the type in the route params is not a valid type', async () => {
    setSearchParams({ type: 'bogus' });
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('Expense Categories')).toBeTruthy();
  });

  it('goes back from the header', async () => {
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('works in the light theme too', async () => {
    makeCategory({ name: 'Groceries' });
    await renderWithTheme(<ManageCategories />, { scheme: 'light' });
    expect(screen.getByText('Groceries')).toHaveStyle({ color: themes.light.colors.onSurface });
  });

  it('refreshes the list when the screen comes back into focus', async () => {
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('No expense categories')).toBeTruthy();
    makeCategory({ name: 'Added elsewhere' });
    await focusScreen();
    expect(screen.getByText('Added elsewhere')).toBeTruthy();
    expect(screen.queryByText('No expense categories')).toBeNull();
  });

  it('updates the linked transaction counts when the screen comes back into focus', async () => {
    const cat = makeCategory({ name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('0 linked transactions')).toBeTruthy();
    makeTransaction({ categoryId: cat });
    await focusScreen();
    expect(screen.getByText('1 linked transaction')).toBeTruthy();
    makeTransaction({ categoryId: cat });
    await focusScreen();
    expect(screen.getByText('2 linked transactions')).toBeTruthy();
  });

  it('updates the counts of the other categories after adding, editing and deleting', async () => {
    const cat = makeCategory({ name: 'Groceries' });
    makeCategory({ name: 'Spare' });
    await renderWithTheme(<ManageCategories />);

    makeTransaction({ categoryId: cat });
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'New');
    await fireEvent.press(screen.getByText('Add Category'));
    expect(screen.getByText('1 linked transaction')).toBeTruthy(); // after adding

    makeTransaction({ categoryId: cat });
    await fireEvent.press(screen.getByLabelText('Edit New'));
    await fireEvent.press(screen.getByText('Update Category'));
    expect(screen.getByText('2 linked transactions')).toBeTruthy(); // after editing

    makeTransaction({ categoryId: cat });
    await fireEvent.press(screen.getByLabelText('Delete Spare'));
    await act(async () => alert.mock.calls[0][2][1].onPress());
    expect(screen.getByText('3 linked transactions')).toBeTruthy(); // after deleting
  });
});

describe('Categories screen: shared with you', () => {
  it('lists adopted categories with the others, and keeps categories not yet adopted out of the main list', async () => {
    makeCategory({ name: 'Mine' });
    makeCategory({ name: 'Adopted', ownerKey: 'bob', isAdopted: 1 });
    makeCategory({ name: 'Bobs', ownerKey: 'bob', isAdopted: 0 });
    await renderWithTheme(<ManageCategories />);
    expect(listedNames()).toEqual(['Adopted', 'Mine']);
  });

  it('shows categories from another user under "Shared with You" for the selected type', async () => {
    makeCategory({ emoji: '🎮', name: 'Games', ownerKey: 'bob' });
    makeCategory({ name: 'Bonus', type: 'income', ownerKey: 'bob' });
    await renderWithTheme(<ManageCategories />);

    expect(screen.getByText('Shared with You')).toBeTruthy();
    expect(screen.getByText('🎮')).toBeTruthy();
    expect(screen.getByText('Games')).toBeTruthy();
    expect(screen.getByText('From another user')).toBeTruthy();
    expect(screen.queryByText('Bonus')).toBeNull();

    await fireEvent.press(screen.getByText('Income'));
    expect(screen.getByText('Bonus')).toBeTruthy();
    expect(screen.queryByText('Games')).toBeNull();
  });

  it('shows no "Shared with You" section when there is nothing shared for the selected type', async () => {
    makeCategory({ name: 'Bonus', type: 'income', ownerKey: 'bob' });
    await renderWithTheme(<ManageCategories />);
    expect(screen.queryByText('Shared with You')).toBeNull();
  });

  it('sorts shared categories by name and shows a tag icon for those without an emoji', async () => {
    makeCategory({ emoji: null, name: 'Zed', ownerKey: 'bob' });
    makeCategory({ emoji: null, name: 'Abe', ownerKey: 'bob' });
    await renderWithTheme(<ManageCategories />);
    const names = screen.getAllByText(/^(Zed|Abe)$/).map((n) => n.props.children);
    expect(names).toEqual(['Abe', 'Zed']);
    expect(screen.getAllByText('🏷️')).toHaveLength(2);
  });

  it('adopting a shared category moves it into the main list and removes it from the shared section', async () => {
    makeCategory({ name: 'Games', ownerKey: 'bob' });
    await renderWithTheme(<ManageCategories />);

    await fireEvent.press(screen.getByLabelText('Add Games to my categories'));

    expect(screen.queryByText('Shared with You')).toBeNull();
    expect(screen.queryByText('From another user')).toBeNull();
    expect(listedNames()).toEqual(['Games']);
    expect(byName('Games')?.isAdopted).toBe(1);
  });
});

describe('Categories screen: adding', () => {
  it('opens an empty "New Expense Category" form from the Add button', async () => {
    await renderWithTheme(<ManageCategories />);
    expect(isSheetOpen()).toBe(false);
    await openAdd();
    expect(isSheetOpen()).toBe(true);
    expect(screen.getByText('New Expense Category')).toBeTruthy();
    expect(screen.getByText('Add Category')).toBeTruthy();
    expect(screen.getByPlaceholderText('e.g. 🛒')).toHaveDisplayValue('');
    expect(screen.getByPlaceholderText('Category name')).toHaveDisplayValue('');
  });

  it('limits the emoji field to 8 characters and explains how to type one', async () => {
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByPlaceholderText('e.g. 🛒').props.maxLength).toBe(8);
    expect(screen.getByText(/use your keyboard's emoji key/)).toBeTruthy();
  });

  it('creates an expense category with the typed emoji and name, closes the form and lists it', async () => {
    await renderWithTheme(<ManageCategories />);
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 🛒'), '🛒');
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Groceries');
    await fireEvent.press(screen.getByText('Add Category'));

    expect(allCategories()).toEqual([expect.objectContaining({ emoji: '🛒', name: 'Groceries', type: 'expense' })]);
    expect(isSheetOpen()).toBe(false);
    expect(listedNames()).toEqual(['Groceries']);
    expect(screen.getByText('🛒')).toBeTruthy();
    expect(screen.getByText('0 linked transactions')).toBeTruthy();
  });

  it('hides the keyboard when the form closes, so the next tap on the list reaches its button', async () => {
    // Found by the end-to-end run: the name field stays focused inside the closed sheet, the keyboard
    // stayed up, and the list's ScrollView used the first tap on Edit only to dismiss it.
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await renderWithTheme(<ManageCategories />);

    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Archery');
    await fireEvent.press(screen.getByText('Add Category'));
    expect(dismiss).toHaveBeenCalledTimes(1); // saved

    await openAdd();
    await fireEvent.press(screen.getByText('Cancel'));
    expect(dismiss).toHaveBeenCalledTimes(2); // cancelled

    await openAdd();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(dismiss).toHaveBeenCalledTimes(3); // closed with the X
  });

  it('creates an income category when the Income tab is selected', async () => {
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByText('Income'));
    await openAdd();
    expect(screen.getByText('New Income Category')).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Salary');
    await fireEvent.press(screen.getByText('Add Category'));

    expect(allCategories()).toEqual([expect.objectContaining({ name: 'Salary', type: 'income' })]);
    expect(screen.getByText('Salary')).toBeTruthy();
  });

  it('trims the name, and stores no emoji when the emoji field is empty or only spaces', async () => {
    await renderWithTheme(<ManageCategories />);
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 🛒'), '   ');
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), '  Rent  ');
    await fireEvent.press(screen.getByText('Add Category'));

    expect(allCategories()).toEqual([expect.objectContaining({ emoji: null, name: 'Rent' })]);
    expect(screen.getByText('🏷️')).toBeTruthy();
  });

  it('asks for a name, and creates nothing, when the name is empty', async () => {
    await renderWithTheme(<ManageCategories />);
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 🛒'), '🛒');
    await fireEvent.press(screen.getByText('Add Category'));

    expect(alert).toHaveBeenCalledWith('Name required', 'Please enter a category name.');
    expect(allCategories()).toEqual([]);
    expect(isSheetOpen()).toBe(true);
    expect(screen.getByPlaceholderText('e.g. 🛒')).toHaveDisplayValue('🛒'); // what was typed is kept
  });

  it('treats a name of only spaces as empty', async () => {
    await renderWithTheme(<ManageCategories />);
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), '   ');
    await fireEvent.press(screen.getByText('Add Category'));
    expect(alert).toHaveBeenCalledWith('Name required', 'Please enter a category name.');
    expect(allCategories()).toEqual([]);
  });

  it.each([
    ['Cancel', () => screen.getByText('Cancel')],
    ['the close icon', () => screen.getByLabelText('Close')],
    ['the backdrop', () => screen.getByTestId('sheet-backdrop')],
  ])('closes the form without saving when %s is pressed', async (_label, target) => {
    await renderWithTheme(<ManageCategories />);
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Draft');
    await fireEvent.press(target());

    expect(isSheetOpen()).toBe(false);
    expect(allCategories()).toEqual([]);
    expect(alert).not.toHaveBeenCalled();
  });

  it('starts from an empty form every time it is opened, including after typing and cancelling', async () => {
    await renderWithTheme(<ManageCategories />);
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 🛒'), '🎁');
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Draft');
    await fireEvent.press(screen.getByText('Cancel'));

    await openAdd();
    expect(screen.getByPlaceholderText('e.g. 🛒')).toHaveDisplayValue('');
    expect(screen.getByPlaceholderText('Category name')).toHaveDisplayValue('');
  });

  it('shows a hint about Add Transaction only when the screen was opened from the add flow', async () => {
    setSearchParams({ from: 'add' });
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('When you go back, your new categories will be available in Add Transaction.')).toBeTruthy();
  });

  it('does not show that hint when opened from anywhere else', async () => {
    await renderWithTheme(<ManageCategories />);
    expect(screen.queryByText(/available in Add Transaction/)).toBeNull();
  });

  it('does not show that hint while editing, even from the add flow', async () => {
    setSearchParams({ from: 'add' });
    makeCategory({ name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));
    expect(screen.queryByText(/available in Add Transaction/)).toBeNull();
  });
});

describe('Categories screen: editing', () => {
  it('opens the form filled with the category and "Update Category" as the action', async () => {
    makeCategory({ emoji: '🛒', name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));

    expect(isSheetOpen()).toBe(true);
    expect(screen.getByText('Edit Category')).toBeTruthy();
    expect(screen.getByText('Update Category')).toBeTruthy();
    expect(screen.queryByText('Add Category')).toBeNull();
    expect(screen.getByPlaceholderText('e.g. 🛒')).toHaveDisplayValue('🛒');
    expect(screen.getByPlaceholderText('Category name')).toHaveDisplayValue('Groceries');
  });

  it('opens with an empty emoji field for a category that has none', async () => {
    makeCategory({ emoji: null, name: 'Plain' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Plain'));
    expect(screen.getByPlaceholderText('e.g. 🛒')).toHaveDisplayValue('');
  });

  it('saves a new emoji and name on the same category, keeping its type and transactions', async () => {
    const id = makeCategory({ emoji: '🛒', name: 'Groceries' });
    makeTransaction({ categoryId: id });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 🛒'), '🥦');
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), '  Food  ');
    await fireEvent.press(screen.getByText('Update Category'));

    expect(allCategories()).toEqual([expect.objectContaining({ id, emoji: '🥦', name: 'Food', type: 'expense' })]);
    expect(isSheetOpen()).toBe(false);
    expect(listedNames()).toEqual(['Food']);
    expect(screen.getByText('🥦')).toBeTruthy();
    expect(screen.queryByText('Groceries')).toBeNull();
    expect(screen.getByText('1 linked transaction')).toBeTruthy();
  });

  it('clears the emoji when the emoji field is emptied (the category then shows the tag icon)', async () => {
    makeCategory({ emoji: '🛒', name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 🛒'), '');
    await fireEvent.press(screen.getByText('Update Category'));

    expect(byName('Groceries')?.emoji).toBeNull();
    expect(screen.queryByText('🛒')).toBeNull();
    expect(screen.getByText('🏷️')).toBeTruthy();
  });

  it('never changes the type of the category it edits (the form has no type selector on purpose)', async () => {
    makeCategory({ name: 'Salary', type: 'income' });
    setSearchParams({ type: 'income' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Salary'));
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Pay');
    await fireEvent.press(screen.getByText('Update Category'));

    expect(allCategories()).toEqual([expect.objectContaining({ name: 'Pay', type: 'income' })]);
    expect(screen.getByText('Pay')).toBeTruthy();
  });

  it('asks for a name when the name is cleared, and leaves the category as it was', async () => {
    makeCategory({ emoji: '🛒', name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), ' ');
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 🛒'), '🥦');
    await fireEvent.press(screen.getByText('Update Category'));

    expect(alert).toHaveBeenCalledWith('Name required', 'Please enter a category name.');
    expect(allCategories()).toEqual([expect.objectContaining({ emoji: '🛒', name: 'Groceries' })]);
    expect(isSheetOpen()).toBe(true);
  });

  it('cancelling an edit changes nothing', async () => {
    makeCategory({ emoji: '🛒', name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Changed');
    await fireEvent.press(screen.getByText('Cancel'));

    expect(byName('Groceries')).toBeTruthy();
    expect(byName('Changed')).toBeUndefined();
  });

  it('opening Add after an edit gives an empty form that creates a new category', async () => {
    makeCategory({ emoji: '🛒', name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));
    await fireEvent.press(screen.getByText('Cancel'));
    await openAdd();

    expect(screen.getByText('New Expense Category')).toBeTruthy();
    expect(screen.getByPlaceholderText('Category name')).toHaveDisplayValue('');
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Rent');
    await fireEvent.press(screen.getByText('Add Category'));
    expect(allCategories().map((c) => c.name).sort()).toEqual(['Groceries', 'Rent']);
  });

  it('opening Edit after Add switches the form to the edited category', async () => {
    makeCategory({ emoji: '🛒', name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await openAdd();
    await fireEvent.changeText(screen.getByPlaceholderText('Category name'), 'Half typed');
    await fireEvent.press(screen.getByText('Cancel'));
    await fireEvent.press(screen.getByLabelText('Edit Groceries'));
    expect(screen.getByPlaceholderText('Category name')).toHaveDisplayValue('Groceries');
  });
});

describe('Categories screen: the form sheet', () => {
  it('slides the sheet and backdrop in when it opens and out when it closes', async () => {
    await renderWithTheme(<ManageCategories />);
    // The sheet reports its height once laid out; only then does it animate (see useAnimatedSheet).
    await layoutSheet(320);
    timing.mockClear();

    await openAdd();
    const openedTo = timing.mock.calls.map(([, config]) => config.toValue);
    expect(openedTo).toEqual([0, 1]); // sheet to its resting place, backdrop fully visible

    timing.mockClear();
    await fireEvent.press(screen.getByText('Cancel'));
    const closedTo = timing.mock.calls.map(([, config]) => config.toValue);
    expect(closedTo).toEqual([320, 0]); // sheet back down by its own height, backdrop gone
  });

  it('plays the same animation every time the sheet is reopened', async () => {
    makeCategory({ name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await layoutSheet(320);

    for (let i = 0; i < 2; i++) {
      timing.mockClear();
      await fireEvent.press(screen.getByLabelText('Edit Groceries'));
      expect(timing.mock.calls.map(([, config]) => config.toValue)).toEqual([0, 1]);
      await fireEvent.press(screen.getByLabelText('Close'));
      expect(isSheetOpen()).toBe(false);
    }
  });

  it('raises the sheet above the keyboard while it is showing, and lowers it again when it hides', async () => {
    const listeners: Record<string, (event?: { endCoordinates: { height: number } }) => void> = {};
    const remove = jest.fn();
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: never) => {
      listeners[name] = listener;
      return { remove };
    }) as never);
    const { unmount } = await renderWithTheme(<ManageCategories />);
    const padding = () => inheritedStyle(screen.getByText('Cancel'), 'paddingBottom');

    const resting = padding() as number;
    await act(async () => listeners.keyboardDidShow({ endCoordinates: { height: 300 } }));
    expect(padding()).toBe(resting + 300);
    await act(async () => listeners.keyboardDidHide());
    expect(padding()).toBe(resting);

    await unmount();
    expect(remove).toHaveBeenCalledTimes(2); // both listeners are removed with the screen
  });
});

describe('Categories screen: deleting', () => {
  it('asks for confirmation, and deletes the category when confirmed', async () => {
    makeCategory({ name: 'Groceries' });
    makeCategory({ name: 'Rent' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Delete Groceries'));

    expect(alert).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alert.mock.calls[0];
    expect(title).toBe('Delete category');
    expect(message).toBe('Delete Groceries?');
    expect(buttons.map((b: { text: string }) => b.text)).toEqual(['Cancel', 'Delete']);
    expect(buttons[0].style).toBe('cancel');
    expect(buttons[1].style).toBe('destructive');
    expect(byName('Groceries')).toBeTruthy(); // nothing happens until confirmed

    await act(async () => buttons[1].onPress());

    expect(allCategories().map((c) => c.name)).toEqual(['Rent']);
    expect(listedNames()).toEqual(['Rent']);
  });

  it('keeps the category when the dialog is cancelled', async () => {
    makeCategory({ name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Delete Groceries'));
    const cancel = alert.mock.calls[0][2][0];
    await act(async () => cancel.onPress?.());

    expect(byName('Groceries')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
  });

  it('shows the empty state after deleting the last category of the tab', async () => {
    makeCategory({ name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Delete Groceries'));
    await act(async () => alert.mock.calls[0][2][1].onPress());
    expect(screen.getByText('No expense categories')).toBeTruthy();
  });

  it('refuses to delete a category used by one transaction, saying so in the singular', async () => {
    const id = makeCategory({ name: 'Groceries' });
    makeTransaction({ categoryId: id });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Delete Groceries'));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(
      'Category in use',
      'Groceries is currently used by 1 transaction. Reassign those transactions before deleting this category.'
    );
    expect(byName('Groceries')).toBeTruthy();
  });

  it('refuses to delete a category used by several transactions, saying so in the plural', async () => {
    const id = makeCategory({ name: 'Groceries' });
    makeTransaction({ categoryId: id });
    makeTransaction({ categoryId: id });
    makeTransaction({ categoryId: id });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Delete Groceries'));

    expect(alert).toHaveBeenCalledWith(
      'Category in use',
      'Groceries is currently used by 3 transactions. Reassign those transactions before deleting this category.'
    );
    expect(alert.mock.calls[0]).toHaveLength(2); // a plain message, no confirm button
    expect(byName('Groceries')).toBeTruthy();
  });

  it('refuses to delete a category that got a transaction after the screen opened, without needing a refocus', async () => {
    const id = makeCategory({ name: 'Groceries' });
    await renderWithTheme(<ManageCategories />);
    makeTransaction({ categoryId: id });
    await fireEvent.press(screen.getByLabelText('Delete Groceries'));

    expect(alert).toHaveBeenCalledWith(
      'Category in use',
      'Groceries is currently used by 1 transaction. Reassign those transactions before deleting this category.'
    );
    expect(byName('Groceries')).toBeTruthy();
  });

  it('allows deleting a category whose transactions were all removed after the screen opened', async () => {
    const id = makeCategory({ name: 'Groceries' });
    const tx = makeTransaction({ categoryId: id });
    await renderWithTheme(<ManageCategories />);
    db.runSync('DELETE FROM transactions WHERE id = ?', [tx]);
    await fireEvent.press(screen.getByLabelText('Delete Groceries'));
    expect(alert.mock.calls[0][0]).toBe('Delete category');
  });

  it('can delete an income category from the Income tab', async () => {
    makeCategory({ name: 'Salary', type: 'income' });
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByText('Income'));
    await fireEvent.press(screen.getByLabelText('Delete Salary'));
    expect(alert.mock.calls[0][1]).toBe('Delete Salary?');
    await act(async () => alert.mock.calls[0][2][1].onPress());
    expect(allCategories()).toEqual([]);
  });
});

describe('Categories screen: rows without an id (current behaviour)', () => {
  // The database always gives a category an id, so this cannot happen today. The screen has guards for
  // it, and these tests pin that those guards do nothing rather than act on a missing id.
  const withoutId = (overrides: Partial<ReturnType<typeof categoryRepository.getAll>[number]> = {}) => ({
    name: 'Ghost',
    type: 'expense' as const,
    ...overrides,
  });

  it('lists a category without an id with no linked transactions', async () => {
    jest.spyOn(categoryRepository, 'getAll').mockReturnValue([withoutId({ emoji: '👻' })]);
    await renderWithTheme(<ManageCategories />);
    expect(screen.getByText('Ghost')).toBeTruthy();
    expect(screen.getByText('0 linked transactions')).toBeTruthy();
  });

  it('does nothing when Delete is pressed on it', async () => {
    jest.spyOn(categoryRepository, 'getAll').mockReturnValue([withoutId()]);
    const remove = jest.spyOn(categoryRepository, 'delete');
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Delete Ghost'));
    expect(alert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('saving an edit of it creates a new category instead of updating one', async () => {
    jest.spyOn(categoryRepository, 'getAll').mockReturnValue([withoutId({ emoji: '👻' })]);
    const update = jest.spyOn(categoryRepository, 'update');
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Edit Ghost'));
    await fireEvent.press(screen.getByText('Update Category'));
    expect(update).not.toHaveBeenCalled();
    expect(
      db.getAllSync('SELECT name, emoji, type FROM categories')
    ).toEqual([{ name: 'Ghost', emoji: '👻', type: 'expense' }]);
  });

  it('does nothing when Add is pressed on a shared one', async () => {
    jest.spyOn(categoryRepository, 'getForeignCategories').mockReturnValue([withoutId({ name: 'Shared ghost' })]);
    const adopt = jest.spyOn(categoryRepository, 'adoptCategory');
    await renderWithTheme(<ManageCategories />);
    await fireEvent.press(screen.getByLabelText('Add Shared ghost to my categories'));
    expect(adopt).not.toHaveBeenCalled();
    expect(screen.getByText('Shared ghost')).toBeTruthy();
  });
});
