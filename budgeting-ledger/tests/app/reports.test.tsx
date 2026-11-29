/**
 * Reports screen (app/reports.tsx): this period's spending (or income) as a donut and a category
 * list with budgets, a seven-period bar chart that can be narrowed to one category, period
 * navigation and a drilldown into the transactions of a category. docs/MANUAL_TESTING.md "Reports".
 *
 * The chart library is replaced by stand-ins that expose the props they are given, so the tests check
 * the data the charts would draw (and how often the bar chart is mounted), not pixels. Dates are
 * date-only strings: every range query compares substr(date, 1, 10).
 */
import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react-native';
import Reports from '@/app/reports';
import { CHART_COLORS } from '@/components/charts/DonutChart';
import db from '@/database/connection';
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

let mockPieProps: any = null;
let mockBarProps: any = null;
let mockBarMounts = 0;
jest.mock('react-native-gifted-charts', () => {
  const React = require('react');
  return {
    PieChart: (props: any) => {
      mockPieProps = props;
      return React.createElement(React.Fragment, null, props.centerLabelComponent?.());
    },
    BarChart: (props: any) => {
      mockBarProps = props;
      React.useEffect(() => {
        mockBarMounts += 1;
      }, []);
      return null;
    },
  };
});

const colors = themes.dark.colors;
const RED = '#ef4444';

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  stubAnimations();
  useEnglishLocale();
  freezeTime(2026, 3, 20, 12);
  mockPieProps = null;
  mockBarProps = null;
  mockBarMounts = 0;
});

// ── data ────────────────────────────────────────────────────────────────────────────────────────
interface Seed {
  groceries: number;
  dining: number;
  utilities: number;
  transport: number;
  hobbies: number;
  salary: number;
  gifts: number;
  bonus: number;
}

/**
 * March 2026 (expense): Dining 150 (budget 100, over), Groceries 60 + 40 = 100 (budget 200, half),
 * Utilities 85 (budget 100, a warning), Transport 30 (no budget): 365 in all.
 * March income: Salary 3000 + Gifts 50 = 3050. February: Groceries 80, Dining 20, Salary 2800.
 * January: Groceries 10. Hobbies (expense) and Bonus (income) have no transactions.
 */
const seed = (): Seed => {
  const groceries = makeCategory({ emoji: '🛒', name: 'Groceries' });
  const dining = makeCategory({ emoji: '🍔', name: 'Dining' });
  const utilities = makeCategory({ emoji: '🔌', name: 'Utilities' });
  const transport = makeCategory({ emoji: '🚌', name: 'Transport' });
  const hobbies = makeCategory({ emoji: '🎨', name: 'Hobbies' });
  const salary = makeCategory({ emoji: '💼', name: 'Salary', type: 'income' });
  const gifts = makeCategory({ emoji: '🎁', name: 'Gifts', type: 'income' });
  const bonus = makeCategory({ emoji: '💎', name: 'Bonus', type: 'income' });
  makeBudget(groceries, 200);
  makeBudget(dining, 100);
  makeBudget(utilities, 100);

  makeTransaction({ categoryId: groceries, amount: 60, date: '2026-03-05', note: 'groceries-a' });
  makeTransaction({ categoryId: groceries, amount: 40, date: '2026-03-12', note: 'groceries-b' });
  makeTransaction({ categoryId: dining, amount: 150, date: '2026-03-08', note: 'dinner' });
  makeTransaction({ categoryId: utilities, amount: 85, date: '2026-03-03', note: 'power' });
  makeTransaction({ categoryId: transport, amount: 30, date: '2026-03-10', note: 'bus' });
  makeTransaction({ categoryId: salary, type: 'income', amount: 3000, date: '2026-03-01', note: 'march pay' });
  makeTransaction({ categoryId: gifts, type: 'income', amount: 50, date: '2026-03-15', note: 'birthday' });

  makeTransaction({ categoryId: groceries, amount: 80, date: '2026-02-10', note: 'feb groceries' });
  makeTransaction({ categoryId: dining, amount: 20, date: '2026-02-11', note: 'feb dinner' });
  makeTransaction({ categoryId: salary, type: 'income', amount: 2800, date: '2026-02-01', note: 'feb pay' });
  makeTransaction({ categoryId: groceries, amount: 10, date: '2026-01-15', note: 'jan groceries' });
  return { groceries, dining, utilities, transport, hobbies, salary, gifts, bonus };
};

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────
const findByTestId = (node: any, id: string): any => {
  if (!node || typeof node === 'string') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByTestId(child, id);
      if (found) return found;
    }
    return null;
  }
  if (node.props?.testID === id) return node;
  return findByTestId(node.children, id);
};
/** The rendered tree of one category row as JSON text (to look at its progress bar). */
const rowJson = (categoryId: number) => JSON.stringify(findByTestId(screen.toJSON(), `category-row-${categoryId}`));
const row = (categoryId: number) => screen.getByTestId(`category-row-${categoryId}`);
const barValues = () => mockBarProps.data.map((bar: any) => bar.value);
const barLabels = () => mockBarProps.data.map((bar: any) => bar.label);
const pill = () => within(screen.getByTestId('category-filter'));
const openPicker = async () => fireEvent.press(screen.getByTestId('category-filter'));
/** The chip of the picker sheet (it is rendered after the page content, so it is the last match). */
const chip = (text: string) => screen.getAllByText(text).at(-1)!;

describe('Reports: monthly spending (donut)', () => {
  it('shows an empty state everywhere for a new user', async () => {
    await renderWithTheme(<Reports />);
    expect(screen.getAllByText('Reports')).toHaveLength(2); // the header title and the navigation tab
    expect(screen.getByText('March 2026')).toBeTruthy();
    expect(screen.getByText('Monthly Spending')).toBeTruthy();
    expect(screen.getByText('No expenses')).toBeTruthy(); // donut
    expect(screen.getByText('No transactions')).toBeTruthy(); // category list
    expect(screen.getAllByText('No expense transactions recorded this month.')).toHaveLength(2);
    expect(screen.getByText('No data yet')).toBeTruthy(); // bar chart
    expect(mockPieProps).toBeNull();
    expect(mockBarProps).toBeNull();
  });

  it('gives the donut one slice per spending category, biggest first, with the total in the centre', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(mockPieProps.data).toEqual([
      { value: 150, color: CHART_COLORS[0], text: '' }, // Dining
      { value: 100, color: CHART_COLORS[1], text: '' }, // Groceries
      { value: 85, color: CHART_COLORS[2], text: '' }, // Utilities
      { value: 30, color: CHART_COLORS[3], text: '' }, // Transport
    ]);
    expect(screen.getByText('Total Spent')).toBeTruthy();
    expect(screen.getByText('$365.00')).toBeTruthy();
  });

  it('labels each slice in the legend with its category and whole-percent share', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(screen.getByText('🍔 Dining (41%)')).toBeTruthy(); // 150 / 365
    expect(screen.getByText('🛒 Groceries (27%)')).toBeTruthy(); // 100 / 365
    expect(screen.getByText('🔌 Utilities (23%)')).toBeTruthy(); // 85 / 365
    expect(screen.getByText('🚌 Transport (8%)')).toBeTruthy(); // 30 / 365
  });

  it('counts only the displayed period, and only expenses, in the donut', async () => {
    const ids = seed();
    makeTransaction({ categoryId: ids.hobbies, amount: 999, date: '2026-02-28' }); // the day before the period
    makeTransaction({ categoryId: ids.hobbies, amount: 888, date: '2026-04-01' }); // the day after
    await renderWithTheme(<Reports />);
    expect(screen.getByText('$365.00')).toBeTruthy(); // no income, nothing from February or April
    expect(screen.queryByTestId(`category-row-${ids.hobbies}`)).toBeNull();
  });

  it('reuses the six chart colours when there are more than six categories', async () => {
    for (let i = 0; i < 7; i++) {
      makeTransaction({ categoryId: makeCategory({ emoji: '🔹', name: `Cat ${i}` }), amount: 70 - i, date: '2026-03-10' });
    }
    await renderWithTheme(<Reports />);
    const slices = mockPieProps.data;
    expect(slices.map((s: any) => s.value)).toEqual([70, 69, 68, 67, 66, 65, 64]);
    expect(slices.map((s: any) => s.color)).toEqual([...CHART_COLORS, CHART_COLORS[0]]);
  });

  it('shows a money-bag emoji for a category that has none, and leaves out transactions without a category', async () => {
    makeTransaction({ categoryId: makeCategory({ emoji: null, name: 'Plain' }), amount: 12, date: '2026-03-10' });
    makeTransaction({ categoryId: null, amount: 500, date: '2026-03-11' });
    await renderWithTheme(<Reports />);
    expect(screen.getByText('💰 Plain (100%)')).toBeTruthy();
    expect(screen.getAllByText('$12.00')).toHaveLength(2); // donut total and list row; the uncategorised 500 is in no total
  });

  it('follows the toggle: Income shows income categories and "Total Income"', async () => {
    seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByText('Income'));
    expect(mockPieProps.data).toEqual([
      { value: 3000, color: CHART_COLORS[0], text: '' },
      { value: 50, color: CHART_COLORS[1], text: '' },
    ]);
    expect(screen.getByText('Total Income')).toBeTruthy();
    expect(screen.getByText('$3050.00')).toBeTruthy();
    expect(screen.getByText('💼 Salary (98%)')).toBeTruthy();
    expect(screen.getByText('🎁 Gifts (2%)')).toBeTruthy();
    expect(screen.queryByText('Total Spent')).toBeNull();

    await fireEvent.press(screen.getByText('Expenses'));
    expect(screen.getByText('Total Spent')).toBeTruthy();
    expect(screen.getByText('$365.00')).toBeTruthy();
  });

  it('colours the active toggle button: the warning colour for Expenses, the main colour for Income', async () => {
    await renderWithTheme(<Reports />);
    expect(screen.getByText('Expenses').parent).toHaveStyle({ backgroundColor: colors.secondary });
    expect(screen.getByText('Expenses')).toHaveStyle({ color: colors.surface });
    expect(screen.getByText('Income').parent).toHaveStyle({ backgroundColor: 'transparent' });
    await fireEvent.press(screen.getByText('Income'));
    expect(screen.getByText('Income').parent).toHaveStyle({ backgroundColor: colors.primary });
    expect(screen.getByText('Expenses').parent).toHaveStyle({ backgroundColor: 'transparent' });
  });

  it('uses income wording in the donut empty state when the Income view has no income, and expense wording for Expenses', async () => {
    await renderWithTheme(<Reports />);
    expect(screen.getByText('No expenses')).toBeTruthy();
    expect(screen.queryByText('No income')).toBeNull();
    await fireEvent.press(screen.getByText('Income'));
    expect(screen.getByText('No income')).toBeTruthy(); // donut
    expect(screen.queryByText('No expenses')).toBeNull();
    expect(screen.getAllByText('No income transactions recorded this month.')).toHaveLength(2); // donut and list
    expect(screen.queryByText('No expense transactions recorded this month.')).toBeNull();
    await fireEvent.press(screen.getByText('Expenses'));
    expect(screen.getByText('No expenses')).toBeTruthy();
    expect(screen.getAllByText('No expense transactions recorded this month.')).toHaveLength(2);
  });
});

describe('Reports: all categories (spent against budget)', () => {
  it('lists budgeted categories first, closest to their limit first, then the others', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    const order = screen.getAllByTestId(/^category-row-/).map((n) => n.props.testID);
    // budgeted by ratio 1.5, .85, .5, then the unbudgeted one
    expect(order).toEqual([ids.dining, ids.utilities, ids.groceries, ids.transport].map((id) => `category-row-${id}`));
  });

  it('shows spent against budget for a budgeted category and just the spent amount for the others', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(screen.getByText('$150.00 / $100.00')).toBeTruthy();
    expect(screen.getByText('$85.00 / $100.00')).toBeTruthy();
    expect(screen.getByText('$100.00 / $200.00')).toBeTruthy();
    expect(screen.getByText('$30.00')).toBeTruthy(); // Transport has no budget
  });

  it('fills each progress bar by the share of the budget used and colours it by how close to the limit it is', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    // Groceries: 100 of 200, healthy
    expect(rowJson(ids.groceries)).toContain('"width":"50%"');
    expect(rowJson(ids.groceries)).toContain(`"backgroundColor":"${colors.primary}"`);
    // Utilities: 85 of 100, close to the limit
    expect(rowJson(ids.utilities)).toContain('"width":"85%"');
    expect(rowJson(ids.utilities)).toContain(`"backgroundColor":"${colors.secondary}"`);
    // Dining: 150 of 100, over budget: the bar is full and red
    expect(rowJson(ids.dining)).toContain('"width":"100%"');
    expect(rowJson(ids.dining)).toContain(`"backgroundColor":"${RED}"`);
  });

  it('shows a category without a budget without a progress bar', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    expect(rowJson(ids.transport)).not.toMatch(/"width":"\d+%"/);
  });

  it('treats a budget of zero as an empty bar instead of dividing by zero', async () => {
    const cat = makeCategory({ emoji: '🧪', name: 'Zero' });
    makeBudget(cat, 0);
    makeTransaction({ categoryId: cat, amount: 30, date: '2026-03-10' });
    await renderWithTheme(<Reports />);
    expect(screen.getByText('$30.00 / $0.00')).toBeTruthy();
    expect(rowJson(cat)).toContain('"width":"0%"');
    expect(rowJson(cat)).toContain(`"backgroundColor":"${colors.primary}"`);
  });

  it('leaves out a budgeted category that has nothing spent in the period', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByTestId('month-previous')); // February: no Utilities spending
    expect(screen.queryByTestId(`category-row-${ids.utilities}`)).toBeNull();
    expect(screen.getByTestId(`category-row-${ids.groceries}`)).toBeTruthy();
  });

  it('switches to income per category without budgets or progress bars when Income is chosen', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByText('Income'));
    expect(screen.queryByTestId(`category-row-${ids.dining}`)).toBeNull();
    expect(row(ids.salary)).toBeTruthy();
    expect(screen.getByText('$3000.00')).toBeTruthy();
    expect(screen.getByText('$50.00')).toBeTruthy();
    expect(rowJson(ids.salary)).not.toMatch(/"width":"\d+%"/);
    expect(screen.queryByText(/\$\d+\.\d\d \/ \$/)).toBeNull();
  });

  it('shows the matching empty-state text for each type', async () => {
    makeTransaction({ categoryId: makeCategory({ type: 'income' }), type: 'income', amount: 5, date: '2026-03-10' });
    await renderWithTheme(<Reports />);
    expect(screen.getByText('No transactions')).toBeTruthy();
    expect(screen.getAllByText('No expense transactions recorded this month.')).toHaveLength(2);
    await fireEvent.press(screen.getByText('Income'));
    expect(screen.queryByText('No transactions')).toBeNull();
    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(screen.getByText('No transactions')).toBeTruthy();
    expect(screen.getAllByText('No income transactions recorded this month.')).toHaveLength(2); // donut and list
  });
});

describe('Reports: period navigation', () => {
  it('steps back and forth, and every card follows', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);

    await fireEvent.press(screen.getByLabelText('Previous month'));
    expect(screen.getByText('February 2026')).toBeTruthy();
    expect(screen.getByText('$100.00', { exact: true })).toBeTruthy(); // donut total: 80 + 20
    expect(screen.getByText('🛒 Groceries (80%)')).toBeTruthy();
    expect(screen.getByText('🍔 Dining (20%)')).toBeTruthy();
    expect(screen.getByText('$80.00 / $200.00')).toBeTruthy();
    expect(screen.getByText('$20.00 / $100.00')).toBeTruthy();
    expect(screen.queryByTestId(`category-row-${ids.transport}`)).toBeNull();
    // the bar chart is now centred on February: Nov .. May
    expect(barLabels()).toEqual(['NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY']);
    expect(barValues()).toEqual([0, 0, 10, 100, 365, 0, 0]);

    await fireEvent.press(screen.getByLabelText('Next month'));
    await fireEvent.press(screen.getByLabelText('Next month'));
    expect(screen.getByText('April 2026')).toBeTruthy();
    expect(screen.getByText('No expenses')).toBeTruthy();
    expect(screen.getByText('No transactions')).toBeTruthy();
    expect(barValues()).toEqual([10, 100, 365, 0, 0, 0, 0]); // Jan .. Jul
    expect(barLabels()).toEqual(['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL']);
  });

  it('crosses the year boundary', async () => {
    freezeTime(2026, 1, 15, 12);
    makeTransaction({ categoryId: makeCategory({ emoji: '🧾', name: 'Bills' }), amount: 5, date: '2026-01-10' }); // so there is a chart
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(screen.getByText('December 2025')).toBeTruthy();
    expect(barLabels()).toEqual(['SEP', 'OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR']);
  });

  it('keeps the chosen type and category while moving between periods', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByText('Income'));
    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(screen.getByText('Total Income')).toBeTruthy();
    expect(screen.getAllByText('$2800.00')).toHaveLength(2); // donut total and the Salary row
    expect(screen.getByTestId(`category-row-${ids.salary}`)).toBeTruthy();
  });

  it('keeps the period the user navigated to when the screen is focused again, and loads fresh data for it', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByTestId('month-previous'));
    makeTransaction({ categoryId: ids.groceries, amount: 20, date: '2026-02-20' });
    await focusScreen();
    expect(screen.getByText('February 2026')).toBeTruthy();
    expect(screen.getByText('$120.00', { exact: true })).toBeTruthy(); // 80 + 20 + 20
  });

  it('moves to the new period on focus when the month changed and the user had not navigated', async () => {
    seed();
    makeTransaction({ categoryId: makeCategory({ emoji: '🍕', name: 'Pizza' }), amount: 14, date: '2026-04-02' });
    await renderWithTheme(<Reports />);
    freezeTime(2026, 4, 3, 12);
    await focusScreen();
    expect(screen.getByText('April 2026')).toBeTruthy();
    expect(screen.getByText('🍕 Pizza (100%)')).toBeTruthy();
    expect(screen.getAllByText('$14.00')).toHaveLength(2); // donut total and the Pizza row
  });

  it('follows the month start day: the period, the donut and the bars all use 10 March - 9 April', async () => {
    settingsService.setMonthStartDay(10);
    const cat = makeCategory({ emoji: '🧾', name: 'Bills' });
    makeTransaction({ categoryId: cat, amount: 5, date: '2026-01-09' }); // Dec 10 - Jan 9
    makeTransaction({ categoryId: cat, amount: 7, date: '2026-01-10' }); // Jan 10 - Feb 9
    makeTransaction({ categoryId: cat, amount: 11, date: '2026-03-09' }); // Feb 10 - Mar 9
    makeTransaction({ categoryId: cat, amount: 13, date: '2026-03-10' }); // Mar 10 - Apr 9
    makeTransaction({ categoryId: cat, amount: 17, date: '2026-04-09' }); // Mar 10 - Apr 9
    makeTransaction({ categoryId: cat, amount: 19, date: '2026-04-10' }); // Apr 10 - May 9
    await renderWithTheme(<Reports />);
    expect(screen.getByText('March 2026')).toBeTruthy();
    expect(screen.getAllByText('$30.00')).toHaveLength(2); // donut total (13 + 17) and the Bills row
    expect(barLabels()).toEqual(['DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN']);
    expect(barValues()).toEqual([5, 7, 11, 30, 19, 0, 0]);
  });

  it('opens on the period that contains today when the month start day is after the 15th', async () => {
    // Regression test: on 20 March with start day 25 the current period is 25 Feb - 24 Mar ("February 2026",
    // named after the month it begins in). useMonthAnchor used to open on 25 Jan - 24 Feb.
    settingsService.setMonthStartDay(25);
    const cat = makeCategory({ emoji: '🧾', name: 'Bills' });
    makeTransaction({ categoryId: cat, amount: 40, date: '2026-03-10' }); // in the current period
    makeTransaction({ categoryId: cat, amount: 9, date: '2026-02-10' }); // in the previous period
    await renderWithTheme(<Reports />);
    expect(screen.getByText('February 2026')).toBeTruthy();
    expect(screen.getAllByText('$40.00')).toHaveLength(2); // donut total and the Bills row
    expect(screen.queryByText('$9.00')).toBeNull();
  });

  it('puts each bar on the period that BEGINS in that month, so the displayed period is the highlighted bar, when the start day is after the 15th', async () => {
    // Start day 25 on 20 March: the screen shows 25 Feb - 24 Mar ("February 2026", $40). The FEB bar is the
    // period beginning on 25 Feb ($40, highlighted); 25 Jan - 24 Feb ($9) is on the JAN bar.
    settingsService.setMonthStartDay(25);
    const cat = makeCategory({ emoji: '🧾', name: 'Bills' });
    makeTransaction({ categoryId: cat, amount: 40, date: '2026-03-10' });
    makeTransaction({ categoryId: cat, amount: 9, date: '2026-02-10' });
    await renderWithTheme(<Reports />);
    expect(barLabels()).toEqual(['NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY']);
    expect(barValues()).toEqual([0, 0, 9, 40, 0, 0, 0]);
    expect(mockBarProps.data[3].frontColor).toBe(colors.primary); // FEB is the highlighted bar
  });
});

describe('Reports: spending evolution (bar chart)', () => {
  it('shows seven calendar months centred on the displayed one, with the displayed one marked as current', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(screen.getByText('Spending Evolution')).toBeTruthy();
    expect(barLabels()).toEqual(['DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN']);
    expect(barValues()).toEqual([0, 10, 100, 365, 0, 0, 0]);
    expect(mockBarProps.data.map((bar: any) => bar.frontColor === colors.primary)).toEqual([
      false, false, false, true, false, false, false,
    ]);
  });

  it('shows the income of each period in the Income view', async () => {
    seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByText('Income'));
    expect(barValues()).toEqual([0, 0, 2800, 3050, 0, 0, 0]);
  });

  it('says so when there is nothing to chart', async () => {
    await renderWithTheme(<Reports />);
    expect(screen.getByText('No data yet')).toBeTruthy();
    expect(screen.getByText('No spending recorded for the selected period.')).toBeTruthy();
  });

  it('narrows the bars to one category chosen in the picker, and shows its name on the pill', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    expect(pill().getByText('All Categories')).toBeTruthy();
    await openPicker();
    await fireEvent.press(chip('🛒 Groceries'));
    expect(pill().getByText('🛒 Groceries')).toBeTruthy();
    expect(barValues()).toEqual([0, 10, 80, 100, 0, 0, 0]);
    // only the chart is narrowed: the donut and the list still show everything
    expect(screen.getByText('$365.00')).toBeTruthy();
    expect(screen.getByTestId(`category-row-${ids.dining}`)).toBeTruthy();
  });

  it('goes back to all categories from the picker', async () => {
    seed();
    await renderWithTheme(<Reports />);
    await openPicker();
    await fireEvent.press(chip('🛒 Groceries'));
    await openPicker();
    await fireEvent.press(chip('All Categories'));
    expect(pill().getByText('All Categories')).toBeTruthy();
    expect(barValues()).toEqual([0, 10, 100, 365, 0, 0, 0]);
  });

  it('closes the picker without changing anything from its close button', async () => {
    seed();
    await renderWithTheme(<Reports />);
    await openPicker();
    await fireEvent.press(screen.getByTestId('picker-close'));
    expect(pill().getByText('All Categories')).toBeTruthy();
    expect(barValues()).toEqual([0, 10, 100, 365, 0, 0, 0]);
  });

  it('offers the expense categories under Expenses and the income categories under Income, each with the title', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(screen.getByText('Filter by Category')).toBeTruthy();
    expect(screen.getByText('🎨 Hobbies')).toBeTruthy(); // expense category without transactions: only in the picker
    expect(screen.queryByText('💎 Bonus')).toBeNull();
    await fireEvent.press(screen.getByText('Income'));
    expect(screen.getByText('💎 Bonus')).toBeTruthy();
    expect(screen.queryByText('🎨 Hobbies')).toBeNull();
  });

  it('resets the category filter to all categories when the toggle is switched', async () => {
    seed();
    await renderWithTheme(<Reports />);
    await openPicker();
    await fireEvent.press(chip('🎨 Hobbies'));
    expect(pill().getByText('🎨 Hobbies')).toBeTruthy();
    expect(screen.getByText('No data yet')).toBeTruthy(); // Hobbies has no transactions
    await fireEvent.press(screen.getByText('Income'));
    expect(pill().getByText('All Categories')).toBeTruthy();
    expect(barValues()).toEqual([0, 0, 2800, 3050, 0, 0, 0]);
  });

  it('can chart one income category under Income', async () => {
    seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByText('Income'));
    await openPicker();
    await fireEvent.press(chip('🎁 Gifts'));
    expect(pill().getByText('🎁 Gifts')).toBeTruthy();
    expect(barValues()).toEqual([0, 0, 0, 50, 0, 0, 0]);
  });

  it('shows the name alone on the pill for a category without an emoji', async () => {
    makeTransaction({ categoryId: makeCategory({ emoji: null, name: 'Plain' }), amount: 4, date: '2026-03-10' });
    await renderWithTheme(<Reports />);
    await openPicker();
    await fireEvent.press(chip('Plain'));
    expect(pill().getByText('Plain')).toBeTruthy();
    expect(barValues()).toEqual([0, 0, 0, 4, 0, 0, 0]);
  });

  it('resets the filter to all categories as soon as the screen is focused after the chosen category was deleted', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await openPicker();
    await fireEvent.press(chip('🎨 Hobbies'));
    expect(screen.getByText('No data yet')).toBeTruthy(); // Hobbies has no transactions
    db.runSync('DELETE FROM categories WHERE id = ?', [ids.hobbies]);
    await focusScreen();
    expect(pill().getByText('All Categories')).toBeTruthy();
    expect(screen.queryByText('🎨 Hobbies')).toBeNull(); // gone from the picker too
    expect(screen.queryByText('No data yet')).toBeNull();
    expect(barValues()).toEqual([0, 10, 100, 365, 0, 0, 0]); // not filtered by the missing category any more
  });

  it('keeps the filter on focus while the chosen category still exists', async () => {
    seed();
    await renderWithTheme(<Reports />);
    await openPicker();
    await fireEvent.press(chip('🛒 Groceries'));
    await focusScreen();
    expect(pill().getByText('🛒 Groceries')).toBeTruthy();
    expect(barValues()).toEqual([0, 10, 80, 100, 0, 0, 0]);
  });

  it('shows a category created elsewhere in the picker after the screen is focused again', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(screen.queryByText('🧳 Travel')).toBeNull();
    makeCategory({ emoji: '🧳', name: 'Travel' });
    await focusScreen();
    expect(screen.getByText('🧳 Travel')).toBeTruthy();
  });
});

describe('Reports: the bar chart is rebuilt when what it shows changes', () => {
  // GOTCHAS.md: the chart is keyed by month, type and category so it remounts instead of drawing stale data.
  it('mounts once at first and again after a category change, a period change and a type change', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(mockBarMounts).toBe(1);

    await openPicker();
    await fireEvent.press(chip('🛒 Groceries'));
    expect(mockBarMounts).toBe(2);

    await fireEvent.press(screen.getByTestId('month-previous'));
    expect(mockBarMounts).toBe(3);

    await fireEvent.press(screen.getByText('Income'));
    expect(mockBarMounts).toBe(4);
  });

  it('keeps the same chart, with new data, when the screen is focused again', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    makeTransaction({ categoryId: ids.transport, amount: 35, date: '2026-03-18' });
    await focusScreen();
    expect(mockBarMounts).toBe(1);
    expect(barValues()).toEqual([0, 10, 100, 400, 0, 0, 0]);
    expect(screen.getByText('$400.00')).toBeTruthy(); // donut total, refreshed too
  });
});

describe('Reports: category drilldown', () => {
  it('shows nothing of a category until its row is pressed', async () => {
    seed();
    await renderWithTheme(<Reports />);
    expect(screen.queryByText('groceries-a')).toBeNull();
  });

  it('opens the transactions of the pressed category in the period, newest first, with the count and the total', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(row(ids.groceries));
    expect(screen.getByText('2 transactions · -$100.00')).toBeTruthy();
    expect(screen.queryAllByText(/^groceries-/).map((n) => n.props.children)).toEqual(['groceries-b', 'groceries-a']);
    expect(screen.queryByText('dinner')).toBeNull(); // another category
    expect(screen.queryByText('feb groceries')).toBeNull(); // another period
  });

  it('says "1 transaction" for a single one', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(row(ids.dining));
    expect(screen.getByText('1 transaction · -$150.00')).toBeTruthy();
    expect(screen.getByText('dinner')).toBeTruthy();
  });

  it('shows the category name with its emoji as the title', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    expect(screen.getAllByText('🍔 Dining')).toHaveLength(2); // the list row and the chip in the (closed) category picker
    await fireEvent.press(row(ids.dining));
    expect(screen.getAllByText('🍔 Dining')).toHaveLength(3); // plus the sheet title
  });

  it('shows income with a plus sign for an income category under Income', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByText('Income'));
    await fireEvent.press(row(ids.salary));
    expect(screen.getByText('1 transaction · +$3000.00')).toBeTruthy();
    expect(screen.getByText('march pay')).toBeTruthy();
  });

  it('uses the displayed period, not the current one', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByTestId('month-previous'));
    await fireEvent.press(row(ids.groceries));
    expect(screen.getByText('1 transaction · -$80.00')).toBeTruthy();
    expect(screen.getByText('feb groceries')).toBeTruthy();
    expect(screen.queryByText('groceries-a')).toBeNull();
  });

  it('closes again and shows nothing of the category', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(row(ids.dining));
    expect(screen.getByText('dinner')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('modal-close'));
    expect(screen.queryByText('dinner')).toBeNull();
  });

  it('can open another category after closing the first', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(row(ids.dining));
    await fireEvent.press(screen.getByTestId('modal-close'));
    await fireEvent.press(row(ids.transport));
    expect(screen.getByText('1 transaction · -$30.00')).toBeTruthy();
    expect(screen.getByText('bus')).toBeTruthy();
  });

  it('also lists the transactions of a category that has no budget', async () => {
    const ids = seed();
    await renderWithTheme(<Reports />);
    await fireEvent.press(row(ids.transport));
    expect(screen.getByText('bus')).toBeTruthy();
  });
});

describe('Reports: navigation', () => {
  it('opens Settings from the header', async () => {
    await renderWithTheme(<Reports />);
    await fireEvent.press(screen.getByTestId('header-right'));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });

  it('has the navigation bar', async () => {
    await renderWithTheme(<Reports />);
    expect(screen.getByText('Ledger')).toBeTruthy();
    expect(screen.getByText('History')).toBeTruthy();
    expect(screen.getByText('Budget')).toBeTruthy();
  });
});
