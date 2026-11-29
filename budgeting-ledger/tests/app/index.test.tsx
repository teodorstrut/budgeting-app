/**
 * Ledger screen (app/index.tsx): this period's balance, income and expenses, budget health, and the
 * five most recent transactions.
 */
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import Index from '@/app/index';
import { settingsService } from '@/services/settingsService';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeBudget, makeCategory, makeTransaction } from '../support/factories';
import { focusScreen } from '../support/focus';
import { stubAnimations } from '../support/animation';
import { router, resetRouter } from '../support/router';
import { renderWithTheme } from '../support/render';
import { freezeTime, useEnglishLocale } from '../support/time';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  stubAnimations();
  useEnglishLocale();
  freezeTime(2026, 3, 20, 12);
});

describe('Ledger screen: totals', () => {
  it('shows the month, a zero balance and an empty list for a new user', async () => {
    await renderWithTheme(<Index />);
    expect(screen.getByText('March 2026 Balance')).toBeTruthy();
    expect(screen.getAllByText('$0.00')).toHaveLength(3); // balance, income, expenses
    expect(screen.getByText('No transactions yet')).toBeTruthy();
    expect(screen.queryByText('Budget Health')).toBeNull(); // no budgets set
  });

  it('shows income, expenses and the balance of the current period only', async () => {
    makeTransaction({ type: 'income', amount: 2000, date: '2026-03-01' });
    makeTransaction({ type: 'expense', amount: 450.5, date: '2026-03-10' });
    makeTransaction({ type: 'expense', amount: 9999, date: '2026-02-28' }); // last month
    await renderWithTheme(<Index />);
    expect(screen.getByText('$2000.00', { exact: true })).toBeTruthy(); // income tile
    expect(screen.getByText('$450.50')).toBeTruthy();
    expect(screen.getByText('$1549.50')).toBeTruthy(); // balance
    expect(screen.getByText('$1549.50')).toHaveStyle({ color: themes.dark.colors.onPrimary });
  });

  it('shows an overspent period as a negative balance with the minus sign in front, in the warning colour', async () => {
    makeTransaction({ type: 'income', amount: 100, date: '2026-03-01' });
    makeTransaction({ type: 'expense', amount: 112, date: '2026-03-02' });
    await renderWithTheme(<Index />);
    expect(screen.getByText('-$12.00')).toHaveStyle({ color: themes.dark.colors.secondary });
  });

  it('follows the month start day: with day 25 on the 20th the period began on 25 February', async () => {
    settingsService.setMonthStartDay(25);
    makeTransaction({ type: 'expense', amount: 30, date: '2026-02-24' }); // before the period
    makeTransaction({ type: 'expense', amount: 40, date: '2026-02-25' });
    await renderWithTheme(<Index />);
    expect(screen.getByText('February 2026 Balance')).toBeTruthy();
    expect(screen.getAllByText('$40.00').length).toBeGreaterThan(0);
    expect(screen.queryByText('$70.00')).toBeNull();
  });

  it('picks up new data and a new month when the screen is focused again', async () => {
    await renderWithTheme(<Index />);
    makeTransaction({ type: 'expense', amount: 15, date: '2026-04-02' });
    freezeTime(2026, 4, 3, 12);
    await focusScreen();
    expect(screen.getByText('April 2026 Balance')).toBeTruthy();
    expect(screen.getAllByText('$15.00').length).toBeGreaterThan(0);
  });
});

describe('Ledger screen: budget health', () => {
  it('shows the Budget Health widget once any budget exists', async () => {
    const cat = makeCategory({ emoji: '🛒', name: 'Groceries' });
    makeBudget(cat, 200);
    makeTransaction({ categoryId: cat, amount: 50, date: '2026-03-05' });
    await renderWithTheme(<Index />);
    expect(screen.getByText('Budget Health')).toBeTruthy();
    expect(screen.getAllByText('Groceries').length).toBeGreaterThan(0); // in the widget and on the transaction row
  });

  it('shows the widget with its empty state when budgets exist but nothing was spent', async () => {
    makeBudget(makeCategory(), 200);
    await renderWithTheme(<Index />);
    expect(screen.getByText('Budget Health')).toBeTruthy();
    expect(screen.getByText('No transactions present')).toBeTruthy();
  });

  it('"See all" opens the Budget Health screen', async () => {
    makeBudget(makeCategory(), 200);
    await renderWithTheme(<Index />);
    await fireEvent.press(screen.getByText('See all'));
    expect(router.push).toHaveBeenCalledWith('/budget-health');
  });
});

describe('Ledger screen: recent transactions', () => {
  it('shows the five most recent transactions of the period, newest first', async () => {
    for (let day = 1; day <= 7; day++) {
      makeTransaction({ note: `Day ${day}`, amount: day, date: `2026-03-0${day}` });
    }
    await renderWithTheme(<Index />);
    expect(screen.getByText('Recent Transactions')).toBeTruthy();
    for (const day of [7, 6, 5, 4, 3]) expect(screen.getByText(`Day ${day}`)).toBeTruthy();
    expect(screen.queryByText('Day 2')).toBeNull();
    expect(screen.queryByText('Day 1')).toBeNull();
  });

  it("hides other people's transactions under Mine and shows them under All", async () => {
    makeTransaction({ note: 'My lunch', date: '2026-03-05' });
    makeTransaction({ note: 'Bob lunch', date: '2026-03-06', ownerKey: 'bob', isReadOnly: 1 });
    await renderWithTheme(<Index />);
    expect(screen.getByText('My lunch')).toBeTruthy();
    expect(screen.queryByText('Bob lunch')).toBeNull();
    await fireEvent.press(screen.getByText('All'));
    expect(screen.getByText('Bob lunch')).toBeTruthy();
    expect(screen.getByText('My lunch')).toBeTruthy();
    await fireEvent.press(screen.getByText('Mine'));
    expect(screen.queryByText('Bob lunch')).toBeNull();
  });

  it('opens a transaction for editing when its row is pressed', async () => {
    const id = makeTransaction({ note: 'Coffee', date: '2026-03-05' });
    await renderWithTheme(<Index />);
    await fireEvent.press(screen.getByText('Coffee'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/add', params: { editId: String(id) } });
  });

  it("does not open another person's transaction", async () => {
    makeTransaction({ note: 'Bob lunch', date: '2026-03-06', ownerKey: 'bob', isReadOnly: 1 });
    await renderWithTheme(<Index />);
    await fireEvent.press(screen.getByText('All'));
    await fireEvent.press(screen.getByText('Bob lunch'));
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('Ledger screen: navigation', () => {
  it('opens Settings from the header', async () => {
    await renderWithTheme(<Index />);
    await fireEvent.press(screen.getByTestId('header-right'));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });

  it('has the Add Transaction button and the navigation bar', async () => {
    await renderWithTheme(<Index />);
    await fireEvent.press(screen.getByText('Add Transaction'));
    expect(router.push).toHaveBeenCalledWith('/add');
    expect(screen.getByText('History')).toBeTruthy();
  });
});
