/**
 * History screen (app/history.tsx): the transactions of one billing period grouped by day, newest
 * first, with a search box, a Mine/All switch, period navigation and an add shortcut per day.
 * docs/MANUAL_TESTING.md "History".
 *
 * Transaction dates are LOCAL date-times without a zone suffix ('2026-03-20T10:30:00'): the screen
 * compares them as instants against the local period, so they mean the same thing in every zone.
 */
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import History from '@/app/history';
import db from '@/database/connection';
import { settingsService } from '@/services/settingsService';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeCategory, makeTransaction } from '../support/factories';
import { focusScreen } from '../support/focus';
import { stubAnimations } from '../support/animation';
import { router, resetRouter } from '../support/router';
import { renderWithTheme } from '../support/render';
import { freezeTime, useEnglishLocale } from '../support/time';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

const SEARCH = 'Search note, category, or amount';

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  stubAnimations();
  useEnglishLocale();
  freezeTime(2026, 3, 20, 12); // a Friday
});

/** The notes currently listed, top to bottom (notes in these tests all start with "n-"). */
const listedNotes = () => screen.queryAllByText(/^n-/).map((node) => node.props.children as string);
const search = async (text: string) => fireEvent.changeText(screen.getByPlaceholderText(SEARCH), text);

describe('History: the period and its list', () => {
  it('shows the title, the month, the month start day and an empty state for a new user', async () => {
    await renderWithTheme(<History />);
    expect(screen.getAllByText('History')).toHaveLength(2); // the header title and the navigation tab
    expect(screen.getByText('March 2026')).toBeTruthy();
    expect(screen.getByText('Month starts on day 1')).toBeTruthy();
    expect(screen.getByText('No transactions in this period')).toBeTruthy();
    expect(screen.getByText('Adjust month or search to see entries.')).toBeTruthy();
  });

  it('lists the period by day, newest day first, with Today and Yesterday headings', async () => {
    makeTransaction({ note: 'n-mid', date: '2026-03-17T09:00:00' });
    makeTransaction({ note: 'n-today', date: '2026-03-20T08:00:00' });
    makeTransaction({ note: 'n-yesterday', date: '2026-03-19T18:00:00' });
    await renderWithTheme(<History />);
    expect(screen.queryAllByText(/^(Today|Yesterday|Tue|Wed|Thu|Fri)/).map((n) => n.props.children)).toEqual([
      'Today, Mar 20',
      'Yesterday, Mar 19',
      'Tue, Mar 17', // 17 March 2026 is a Tuesday
    ]);
    expect(listedNotes()).toEqual(['n-today', 'n-yesterday', 'n-mid']);
  });

  it('orders the transactions of one day by time, latest first, under a single heading', async () => {
    makeTransaction({ note: 'n-morning', date: '2026-03-20T07:15:00' });
    makeTransaction({ note: 'n-evening', date: '2026-03-20T21:45:00' });
    makeTransaction({ note: 'n-noon', date: '2026-03-20T12:30:00' });
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual(['n-evening', 'n-noon', 'n-morning']);
    expect(screen.getAllByText(/^Today, /)).toHaveLength(1);
  });

  it('shows the note, category, emoji, signed amount and time of a row', async () => {
    const cat = makeCategory({ emoji: '🛒', name: 'Groceries' });
    const salary = makeCategory({ emoji: '💼', name: 'Salary', type: 'income' });
    makeTransaction({ note: 'n-shop', categoryId: cat, amount: 42.5, date: '2026-03-20T10:30:00' });
    makeTransaction({ note: 'n-pay', categoryId: salary, type: 'income', amount: 1000, date: '2026-03-20T09:05:00' });
    await renderWithTheme(<History />);
    expect(screen.getByText('🛒')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('-$42.50')).toHaveStyle({ color: themes.dark.colors.secondary });
    expect(screen.getByText(/^10:30\sAM$/)).toBeTruthy();
    expect(screen.getByText('💼')).toBeTruthy();
    expect(screen.getByText('Salary')).toBeTruthy();
    expect(screen.getByText('+$1000.00', { exact: true })).toBeTruthy();
    expect(screen.getByText(/^0?9:05\sAM$/)).toBeTruthy();
  });

  it('shows an uncategorised row with a dot, "Uncategorized" and "Unnamed" when it has no note', async () => {
    makeTransaction({ note: null, categoryId: null, amount: 5, date: '2026-03-20T10:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getAllByText('•')).toHaveLength(2); // the emoji badge and the divider before the date
    expect(screen.getByText('Uncategorized')).toBeTruthy();
    expect(screen.getByText('Unnamed')).toBeTruthy();
  });

  it('shows the period as an inclusive window: its first and last minute are in, the minutes around it are out', async () => {
    makeTransaction({ note: 'n-before', date: '2026-02-28T23:59:59' });
    makeTransaction({ note: 'n-first', date: '2026-03-01T00:00:00' });
    makeTransaction({ note: 'n-last', date: '2026-03-31T23:59:00' });
    makeTransaction({ note: 'n-after', date: '2026-04-01T00:00:00' });
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual(['n-last', 'n-first']);
  });

  it('reads a date-only transaction as that local day: the first and last day of the period are in, the days around it are out', async () => {
    makeTransaction({ note: 'n-before', date: '2026-02-28' });
    makeTransaction({ note: 'n-first', date: '2026-03-01' });
    makeTransaction({ note: 'n-last', date: '2026-03-31' });
    makeTransaction({ note: 'n-after', date: '2026-04-01' });
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual(['n-last', 'n-first']);
    // and each is listed under its own day, not the day before (1 March 2026 is a Sunday, 31 March a Tuesday)
    expect(screen.getByText('Tue, Mar 31')).toBeTruthy();
    expect(screen.getByText('Sun, Mar 1')).toBeTruthy();
    expect(screen.getAllByText('All day')).toHaveLength(2);
  });

  it('leaves out a transaction whose date cannot be read', async () => {
    makeTransaction({ note: 'n-broken', date: 'not-a-date' });
    makeTransaction({ note: 'n-fine', date: '2026-03-10T10:00:00' });
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual(['n-fine']);
  });

  it('shows the net total of each day with a sign and colour: money in is green, money out is the warning colour', async () => {
    makeTransaction({ note: 'n-a', type: 'income', amount: 100, date: '2026-03-20T08:00:00' });
    makeTransaction({ note: 'n-b', type: 'expense', amount: 30.5, date: '2026-03-20T09:00:00' });
    makeTransaction({ note: 'n-c', type: 'expense', amount: 12, date: '2026-03-19T09:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getByText('+$69.50')).toHaveStyle({ color: themes.dark.colors.primary });
  });

  it('colours a spending-only day total in the warning colour', async () => {
    makeTransaction({ note: 'n-c', type: 'expense', amount: 12, date: '2026-03-19T09:00:00' });
    await renderWithTheme(<History />);
    // the day total and the row amount both read -$12.00; the total is the first of the two
    const [dayTotal, rowAmount] = screen.getAllByText('-$12.00');
    expect(dayTotal).toHaveStyle({ color: themes.dark.colors.secondary });
    expect(rowAmount).toHaveStyle({ color: themes.dark.colors.secondary });
  });

  it('shows a day that nets to zero as +$0.00 in the positive colour', async () => {
    makeTransaction({ note: 'n-in', type: 'income', amount: 25, date: '2026-03-20T08:00:00' });
    makeTransaction({ note: 'n-out', type: 'expense', amount: 25, date: '2026-03-20T09:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getByText('+$0.00')).toHaveStyle({ color: themes.dark.colors.primary });
  });

  it('shows an income-only day as a positive total', async () => {
    makeTransaction({ note: 'n-in', type: 'income', amount: 80, date: '2026-03-18T08:00:00' });
    await renderWithTheme(<History />);
    const [dayTotal] = screen.getAllByText('+$80.00');
    expect(dayTotal).toHaveStyle({ color: themes.dark.colors.primary });
  });
});

describe('History: Mine and All', () => {
  beforeEach(() => {
    makeTransaction({ note: 'n-mine', date: '2026-03-10T10:00:00' });
    makeTransaction({ note: 'n-bob', date: '2026-03-11T10:00:00', ownerKey: 'bob', isReadOnly: 1 });
  });

  it("hides other people's transactions by default (Mine)", async () => {
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual(['n-mine']);
  });

  it('shows them under All and hides them again under Mine', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByText('All'));
    expect(listedNotes()).toEqual(['n-bob', 'n-mine']);
    await fireEvent.press(screen.getByText('Mine'));
    expect(listedNotes()).toEqual(['n-mine']);
  });

  it('does not open the edit screen for a foreign transaction, but does for your own', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByText('All'));
    await fireEvent.press(screen.getByText('n-bob'));
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('n-mine'));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('applies the search to foreign transactions too when All is chosen', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByText('All'));
    await search('bob');
    expect(listedNotes()).toEqual(['n-bob']);
  });
});

describe('History: search', () => {
  beforeEach(() => {
    const food = makeCategory({ emoji: '🍔', name: 'Dining' });
    const fun = makeCategory({ emoji: '🎬', name: 'Cinema' });
    makeTransaction({ note: 'n-Lunch with Ana', categoryId: food, amount: 18.5, date: '2026-03-12T13:00:00' });
    makeTransaction({ note: 'n-Movie night', categoryId: fun, amount: 30, date: '2026-03-13T20:00:00' });
    makeTransaction({ note: 'n-Taxi', categoryId: null, amount: 7, date: '2026-03-14T23:00:00' });
  });

  it('starts with everything listed', async () => {
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual(['n-Taxi', 'n-Movie night', 'n-Lunch with Ana']);
  });

  it('finds a transaction by a part of its note, ignoring case', async () => {
    await renderWithTheme(<History />);
    await search('lunch');
    expect(listedNotes()).toEqual(['n-Lunch with Ana']);
    await search('NIGHT');
    expect(listedNotes()).toEqual(['n-Movie night']);
  });

  it('finds a transaction by its category name', async () => {
    await renderWithTheme(<History />);
    await search('cine');
    expect(listedNotes()).toEqual(['n-Movie night']);
  });

  it('finds a transaction by its amount, whole or in part', async () => {
    await renderWithTheme(<History />);
    await search('18.5');
    expect(listedNotes()).toEqual(['n-Lunch with Ana']);
    await search('30');
    expect(listedNotes()).toEqual(['n-Movie night']);
    await search('.5'); // part of 18.5
    expect(listedNotes()).toEqual(['n-Lunch with Ana']);
  });

  it('ignores spaces around the search text', async () => {
    await renderWithTheme(<History />);
    await search('   taxi  ');
    expect(listedNotes()).toEqual(['n-Taxi']);
  });

  it('treats a search of only spaces as no search', async () => {
    await renderWithTheme(<History />);
    await search('    ');
    expect(listedNotes()).toHaveLength(3);
  });

  it('says so when nothing matches, and lists everything again once the search is cleared', async () => {
    await renderWithTheme(<History />);
    await search('zzz');
    expect(listedNotes()).toEqual([]);
    expect(screen.getByText('No transactions in this period')).toBeTruthy();
    await search('');
    expect(listedNotes()).toHaveLength(3);
  });

  it('only searches the displayed period', async () => {
    makeTransaction({ note: 'n-Lunch in February', date: '2026-02-12T13:00:00' });
    await renderWithTheme(<History />);
    await search('lunch');
    expect(listedNotes()).toEqual(['n-Lunch with Ana']);
  });

  it('keeps the search when moving to another period', async () => {
    makeTransaction({ note: 'n-Lunch in February', date: '2026-02-12T13:00:00' });
    makeTransaction({ note: 'n-Taxi in February', date: '2026-02-13T13:00:00' });
    await renderWithTheme(<History />);
    await search('lunch');
    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(listedNotes()).toEqual(['n-Lunch in February']);
  });

  it('finds an uncategorised transaction by the word "Uncategorized" its row shows', async () => {
    // n-Taxi (set up above) has no category; the other rows have one
    makeTransaction({ note: null, categoryId: null, amount: 9, date: '2026-03-15T10:00:00' });
    await renderWithTheme(<History />);
    await search('uncategorized');
    expect(listedNotes()).toEqual(['n-Taxi']);
    expect(screen.getByText('Unnamed')).toBeTruthy(); // the note-less row has no category either
    await search('UNCATEG');
    expect(listedNotes()).toEqual(['n-Taxi']);
    expect(screen.getByText('Unnamed')).toBeTruthy();
  });

  it('finds a transaction without a note by the word "Unnamed" its row shows, and nothing that has a note', async () => {
    makeTransaction({ note: null, categoryId: null, amount: 9, date: '2026-03-15T10:00:00' });
    makeTransaction({ note: '', categoryId: null, amount: 8, date: '2026-03-16T10:00:00' });
    await renderWithTheme(<History />);
    await search('unnamed');
    expect(screen.getAllByText('Unnamed')).toHaveLength(2); // a null note and an empty note
    expect(listedNotes()).toEqual([]);
    await search('');
    expect(screen.getAllByText('Unnamed')).toHaveLength(2);
    expect(listedNotes()).toHaveLength(3);
  });

  it('finds a transaction without a note by its category', async () => {
    const cat = makeCategory({ name: 'Pharmacy' });
    makeTransaction({ note: null, categoryId: cat, amount: 9, date: '2026-03-15T10:00:00' });
    await renderWithTheme(<History />);
    await search('pharm');
    expect(screen.getByText('Unnamed')).toBeTruthy();
    expect(listedNotes()).toEqual([]);
  });
});

describe('History: period navigation', () => {
  beforeEach(() => {
    makeTransaction({ note: 'n-jan', date: '2026-01-20T10:00:00' });
    makeTransaction({ note: 'n-feb', date: '2026-02-20T10:00:00' });
    makeTransaction({ note: 'n-mar', date: '2026-03-10T10:00:00' });
    makeTransaction({ note: 'n-apr', date: '2026-04-05T10:00:00' });
  });

  it('steps back and forth one month at a time', async () => {
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual(['n-mar']);

    await fireEvent.press(screen.getByLabelText('Previous month'));
    expect(screen.getByText('February 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-feb']);

    await fireEvent.press(screen.getByLabelText('Previous month'));
    expect(screen.getByText('January 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-jan']);

    await fireEvent.press(screen.getByLabelText('Next month'));
    await fireEvent.press(screen.getByLabelText('Next month'));
    await fireEvent.press(screen.getByLabelText('Next month'));
    expect(screen.getByText('April 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-apr']);
  });

  it('shows the empty state for a month without transactions', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByTestId('month-previous'));
    await fireEvent.press(screen.getByTestId('month-previous'));
    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(screen.getByText('December 2025')).toBeTruthy();
    expect(screen.getByText('No transactions in this period')).toBeTruthy();
  });

  it('uses Today/Yesterday headings only relative to the real today, not the displayed month', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(screen.getByText('Fri, Feb 20')).toBeTruthy(); // 20 February 2026 is a Friday
    expect(screen.queryByText(/^Today/)).toBeNull();
  });

  it('keeps the chosen period when the screen comes into focus again, but loads new data for it', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByTestId('month-previous'));
    makeTransaction({ note: 'n-late-feb', date: '2026-02-27T10:00:00' });
    await focusScreen();
    expect(screen.getByText('February 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-late-feb', 'n-feb']);
  });
});

describe('History: month start day', () => {
  // Start day 10 unless a test sets another (the last test uses 25, a start day after the 15th).
  beforeEach(() => {
    settingsService.setMonthStartDay(10);
    makeTransaction({ note: 'n-before', date: '2026-03-09T23:59:00' });
    makeTransaction({ note: 'n-starts', date: '2026-03-10T00:00:00' });
    makeTransaction({ note: 'n-ends', date: '2026-04-09T23:30:00' });
    makeTransaction({ note: 'n-next', date: '2026-04-10T00:00:00' });
    makeTransaction({ note: 'n-feb', date: '2026-02-20T10:00:00' });
  });

  it('follows a month start day other than 1: the label becomes a date range and the window moves with it', async () => {
    await renderWithTheme(<History />);
    // on 20 March the period began on 10 March
    expect(screen.getByText('Mar 10 - Apr 9, 2026')).toBeTruthy();
    expect(screen.getByText('Month starts on day 10')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-ends', 'n-starts']);

    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(screen.getByText('Feb 10 - Mar 9, 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-before', 'n-feb']);

    await fireEvent.press(screen.getByTestId('month-next'));
    await fireEvent.press(screen.getByTestId('month-next'));
    expect(screen.getByText('Apr 10 - May 9, 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-next']);
  });

  it('shows the year of the last day in the label of a period that spans New Year', async () => {
    freezeTime(2026, 1, 5, 12);
    makeTransaction({ note: 'n-dec', date: '2025-12-30T10:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getByText('Dec 10 - Jan 9, 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-dec']);
  });

  it('opens on the period that contains today when the month start day is after the 15th', async () => {
    // Regression test: on 20 March with start day 25 the current period is 25 Feb - 24 Mar. useMonthAnchor
    // used to look up the period holding the 15th of the anchor month, which showed 25 Jan - 24 Feb.
    settingsService.setMonthStartDay(25);
    makeTransaction({ note: 'n-current-period', date: '2026-03-10T10:00:00' });
    makeTransaction({ note: 'n-previous-period', date: '2026-02-10T10:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getByText('Month starts on day 25')).toBeTruthy();
    expect(screen.getByText('Feb 25 - Mar 24, 2026')).toBeTruthy();
    // newest first; 'n-starts' and 'n-before' come from the setup above and also lie inside 25 Feb - 24 Mar
    expect(listedNotes()).toEqual(['n-current-period', 'n-starts', 'n-before']);
    expect(screen.queryByText('n-previous-period')).toBeNull();
    expect(screen.queryByText('n-feb')).toBeNull(); // 20 Feb is in the period before
  });
});

describe('History: coming back to the screen', () => {
  it('shows a transaction added elsewhere once the screen is focused again', async () => {
    await renderWithTheme(<History />);
    expect(listedNotes()).toEqual([]);
    makeTransaction({ note: 'n-new', date: '2026-03-20T10:00:00' });
    await focusScreen();
    expect(listedNotes()).toEqual(['n-new']);
  });

  it('moves to the new period when the month changed while the app was open and the user did not navigate', async () => {
    makeTransaction({ note: 'n-apr', date: '2026-04-02T10:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getByText('March 2026')).toBeTruthy();
    freezeTime(2026, 4, 3, 12);
    await focusScreen();
    expect(screen.getByText('April 2026')).toBeTruthy();
    expect(listedNotes()).toEqual(['n-apr']);
  });

  it('picks up a changed month start day on focus', async () => {
    await renderWithTheme(<History />);
    settingsService.setMonthStartDay(15);
    await focusScreen();
    expect(screen.getByText('Month starts on day 15')).toBeTruthy();
    expect(screen.getByText('Mar 15 - Apr 14, 2026')).toBeTruthy();
  });

  it('shows the name of a category created while the screen was away once it is focused again, and finds the transaction by it', async () => {
    await renderWithTheme(<History />);
    const cat = makeCategory({ emoji: '🧪', name: 'Late category' });
    makeTransaction({ note: 'n-late', categoryId: cat, date: '2026-03-20T10:00:00' });
    await focusScreen();
    expect(screen.getByText('n-late')).toBeTruthy();
    expect(screen.getByText('Late category')).toBeTruthy();
    expect(screen.getByText('🧪')).toBeTruthy();
    expect(screen.queryByText('Uncategorized')).toBeNull();
    await search('late cat');
    expect(listedNotes()).toEqual(['n-late']);
  });

  it('shows the new name of a category that was renamed while the screen was away', async () => {
    const cat = makeCategory({ emoji: '🍕', name: 'Pizza' });
    makeTransaction({ note: 'n-slice', categoryId: cat, date: '2026-03-20T10:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getByText('Pizza')).toBeTruthy();
    db.runSync('UPDATE categories SET name = ?, emoji = ? WHERE id = ?', ['Takeaway', '🥡', cat]);
    await focusScreen();
    expect(screen.getByText('Takeaway')).toBeTruthy();
    expect(screen.getByText('🥡')).toBeTruthy();
    expect(screen.queryByText('Pizza')).toBeNull();
    await search('takeaway');
    expect(listedNotes()).toEqual(['n-slice']);
  });
});

describe('History: opening and adding', () => {
  it('opens the edit screen for a transaction when its row is pressed', async () => {
    const id = makeTransaction({ note: 'n-edit', date: '2026-03-10T10:00:00' });
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByText('n-edit'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/add', params: { editId: String(id) } });
  });

  it('opens the Add screen for a day with that day\'s date from the "+" next to its heading', async () => {
    makeTransaction({ note: 'n-early', date: '2026-03-17T08:00:00' });
    makeTransaction({ note: 'n-late', date: '2026-03-17T19:00:00' });
    makeTransaction({ note: 'n-other', date: '2026-03-12T10:00:00' });
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByTestId('day-add-2026-03-12'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/add', params: { date: '2026-03-12T10:00:00' } });
    // for a day with several entries the date of the newest one is passed on
    await fireEvent.press(screen.getByTestId('day-add-2026-03-17'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/add', params: { date: '2026-03-17T19:00:00' } });
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  it('offers one "+" per day shown', async () => {
    makeTransaction({ note: 'n-a', date: '2026-03-17T08:00:00' });
    makeTransaction({ note: 'n-b', date: '2026-03-18T08:00:00' });
    await renderWithTheme(<History />);
    expect(screen.getAllByLabelText(/^Add transaction on /)).toHaveLength(2);
    expect(screen.getByLabelText('Add transaction on Wed, Mar 18')).toBeTruthy(); // 18 March 2026 is a Wednesday
  });

  it('opens Settings from the header', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByTestId('header-right'));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });

  it('has the Add Transaction button and the navigation bar', async () => {
    await renderWithTheme(<History />);
    await fireEvent.press(screen.getByText('Add Transaction'));
    expect(router.push).toHaveBeenCalledWith('/add');
    expect(screen.getByText('Reports')).toBeTruthy(); // a tab of the navigation bar
  });
});
