/**
 * Budget Health screen (app/budget-health.tsx): every budgeted category against its spending in the
 * current period, most at-risk first.
 */
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import BudgetHealth from '@/app/budget-health';
import { settingsService } from '@/services/settingsService';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeBudget, makeCategory, makeTransaction } from '../support/factories';
import { focusScreen } from '../support/focus';
import { router, resetRouter } from '../support/router';
import { renderWithTheme } from '../support/render';
import { freezeTime } from '../support/time';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

const tree = () => JSON.stringify(screen.toJSON());

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  freezeTime(2026, 3, 20, 12);
});

describe('Budget Health screen', () => {
  it('says so when there is nothing to show', async () => {
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('Budget Health')).toBeTruthy();
    expect(screen.getByText('No data to display')).toBeTruthy();
  });

  it('says so when budgets exist but nothing has been spent in the period', async () => {
    makeBudget(makeCategory(), 100);
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('No data to display')).toBeTruthy();
  });

  it('goes back from the header', async () => {
    await renderWithTheme(<BudgetHealth />);
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('shows spent, budget and what is left for a category under its budget', async () => {
    const cat = makeCategory({ emoji: '🛒', name: 'Groceries' });
    makeBudget(cat, 400);
    makeTransaction({ categoryId: cat, amount: 150.25, date: '2026-03-05' });
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('🛒')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('$150.25')).toBeTruthy();
    expect(screen.getByText(/\/ \$400\.00 budget/)).toBeTruthy();
    expect(screen.getByText('-$249.75 left')).toHaveStyle({ color: themes.dark.colors.primary });
  });

  it('shows how much a category is over its budget, in red', async () => {
    const cat = makeCategory({ name: 'Dining' });
    makeBudget(cat, 100);
    makeTransaction({ categoryId: cat, amount: 130, date: '2026-03-05' });
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('+$30.00 over')).toHaveStyle({ color: '#ef4444' });
    expect(screen.getByText('$130.00')).toHaveStyle({ color: '#ef4444' });
    expect(tree()).toContain('"width":"100%"'); // the bar stops at full
  });

  it('says "At limit" when spending equals the budget exactly', async () => {
    const cat = makeCategory({ name: 'Fuel' });
    makeBudget(cat, 80);
    makeTransaction({ categoryId: cat, amount: 80, date: '2026-03-05' });
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('At limit')).toHaveStyle({ color: themes.dark.colors.secondary });
  });

  it('colours the spent amount by how close it is to the budget: healthy, warning, over', async () => {
    const healthy = makeCategory({ name: 'Healthy' });
    const warning = makeCategory({ name: 'Warning' });
    makeBudget(healthy, 100);
    makeBudget(warning, 100);
    makeTransaction({ categoryId: healthy, amount: 10, date: '2026-03-05' });
    makeTransaction({ categoryId: warning, amount: 85, date: '2026-03-05' });
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('$10.00')).toHaveStyle({ color: themes.dark.colors.primary });
    expect(screen.getByText('$85.00')).toHaveStyle({ color: themes.dark.colors.secondary });
  });

  it('lists the most at-risk category first', async () => {
    const calm = makeCategory({ name: 'Calm' });
    const risky = makeCategory({ name: 'Risky' });
    makeBudget(calm, 1000);
    makeBudget(risky, 100);
    makeTransaction({ categoryId: calm, amount: 100, date: '2026-03-05' });
    makeTransaction({ categoryId: risky, amount: 95, date: '2026-03-05' });
    await renderWithTheme(<BudgetHealth />);
    const names = screen.getAllByText(/^(Calm|Risky)$/).map((n) => n.props.children);
    expect(names).toEqual(['Risky', 'Calm']);
  });

  it('only counts the current period, which follows the month start day', async () => {
    settingsService.setMonthStartDay(15);
    const cat = makeCategory({ name: 'Food' });
    makeBudget(cat, 100);
    makeTransaction({ categoryId: cat, amount: 10, date: '2026-03-14' }); // previous period
    makeTransaction({ categoryId: cat, amount: 25, date: '2026-03-15' });
    makeTransaction({ categoryId: cat, amount: 5, date: '2026-04-14T23:59:00.000Z' }); // last day of the period
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('$30.00')).toBeTruthy();
  });

  it('refreshes when the screen comes back into focus', async () => {
    const cat = makeCategory({ name: 'Food' });
    makeBudget(cat, 100);
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('No data to display')).toBeTruthy();
    makeTransaction({ categoryId: cat, amount: 20, date: '2026-03-10' });
    await focusScreen();
    expect(screen.getByText('$20.00')).toBeTruthy();
  });

  it('has the navigation bar', async () => {
    await renderWithTheme(<BudgetHealth />);
    expect(screen.getByText('Ledger')).toBeTruthy();
    expect(screen.getByText('Budget')).toBeTruthy();
  });
});
