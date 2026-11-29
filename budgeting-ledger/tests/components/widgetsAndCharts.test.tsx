/**
 * BudgetHealthWidget, DonutChart, SpendingBarChart and AddTransactionButton. The chart library is
 * replaced by stand-ins that expose the data they are given, so the tests check the data shaping
 * (what the chart will show), not pixels.
 */
import React from 'react';
import { Animated, Dimensions } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { BudgetHealthWidget } from '@/components/ui/BudgetHealthWidget';
import { DonutChart, CHART_COLORS } from '@/components/charts/DonutChart';
import { SpendingBarChart } from '@/components/charts/SpendingBarChart';
import { AddTransactionButton } from '@/components/layout/AddTransactionButton';
import type { BudgetHealthEntry } from '@/services/budgetService';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { renderWithTheme } from '../support/render';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

let mockPieProps: any = null;
let mockBarProps: any = null;
jest.mock('react-native-gifted-charts', () => {
  const React = require('react');
  return {
    PieChart: (props: any) => {
      mockPieProps = props;
      return React.createElement(React.Fragment, null, props.centerLabelComponent?.());
    },
    BarChart: (props: any) => {
      mockBarProps = props;
      return null;
    },
  };
});

beforeEach(() => {
  freshDb({ seed: false });
  mockPush.mockClear();
  mockPieProps = null;
  mockBarProps = null;
});

const entry = (over: Partial<BudgetHealthEntry> & { categoryId: number }): BudgetHealthEntry => ({
  categoryName: `Category ${over.categoryId}`,
  emoji: '🍎',
  amount: 100,
  spent: 50,
  delta: -50,
  ...over,
});

describe('BudgetHealthWidget', () => {
  const tree = () => JSON.stringify(screen.toJSON());

  it('shows an empty state when there is nothing to compare', async () => {
    await renderWithTheme(<BudgetHealthWidget entries={[]} />);
    expect(screen.getByText('Budget Health')).toBeTruthy();
    expect(screen.getByText('No transactions present')).toBeTruthy();
  });

  it('opens the full Budget Health screen from "See all"', async () => {
    await renderWithTheme(<BudgetHealthWidget entries={[]} />);
    await fireEvent.press(screen.getByText('See all'));
    expect(mockPush).toHaveBeenCalledWith('/budget-health');
  });

  it('shows each category with spent and budget in whole dollars', async () => {
    await renderWithTheme(<BudgetHealthWidget entries={[entry({ categoryId: 1, categoryName: 'Groceries', emoji: '🛒', amount: 400, spent: 123.4 })]} />);
    expect(screen.getByText('🛒')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText(/\$123\s+\/ \$400/)).toBeTruthy();
    expect(screen.queryByText('No transactions present')).toBeNull();
  });

  it('shows only the first five entries', async () => {
    const entries = [1, 2, 3, 4, 5, 6, 7].map((id) => entry({ categoryId: id }));
    await renderWithTheme(<BudgetHealthWidget entries={entries} />);
    expect(screen.getByText('Category 5')).toBeTruthy();
    expect(screen.queryByText('Category 6')).toBeNull();
  });

  it.each([
    ['healthy (below 80%)', 79, themes.dark.colors.primary],
    ['a warning (80% up to the budget)', 80, themes.dark.colors.secondary],
    ['a warning just below the limit', 99, themes.dark.colors.secondary],
    ['over budget', 100, '#ef4444'],
    ['far over budget', 250, '#ef4444'],
  ])('%s uses the matching bar colour', async (_label, spent, colour) => {
    await renderWithTheme(<BudgetHealthWidget entries={[entry({ categoryId: 1, amount: 100, spent })]} />);
    expect(tree()).toContain(`"backgroundColor":"${colour}"`);
  });

  it('fills the bar by the share spent, never beyond full', async () => {
    const { rerender } = await renderWithTheme(<BudgetHealthWidget entries={[entry({ categoryId: 1, amount: 200, spent: 50 })]} />);
    expect(tree()).toContain('"width":"25%"');
    await rerender(<BudgetHealthWidget entries={[entry({ categoryId: 1, amount: 100, spent: 300 })]} />);
    expect(tree()).toContain('"width":"100%"');
  });

  it('treats a budget of zero as an empty bar instead of dividing by zero', async () => {
    await renderWithTheme(<BudgetHealthWidget entries={[entry({ categoryId: 1, amount: 0, spent: 30 })]} />);
    expect(tree()).toContain('"width":"0%"');
    expect(screen.getByText(/\$30\s+\/ \$0/)).toBeTruthy();
  });
});

describe('DonutChart', () => {
  const slices = [
    { label: 'Rent', value: 750, color: '#111' },
    { label: 'Food', value: 250, color: '#222' },
  ];

  it('shows an empty state for no data, and for data that is all zero', async () => {
    const { rerender } = await renderWithTheme(<DonutChart data={[]} totalLabel="Total" totalValue="$0" />);
    expect(screen.getByText('No expenses')).toBeTruthy();
    expect(mockPieProps).toBeNull();
    await rerender(<DonutChart data={[{ label: 'A', value: 0, color: '#111' }]} totalLabel="Total" totalValue="$0" />);
    expect(screen.getByText('No expenses')).toBeTruthy();
  });

  it('shows the given empty-state texts instead of the expense ones', async () => {
    await renderWithTheme(
      <DonutChart data={[]} totalLabel="Total" totalValue="$0" emptyTitle="No income" emptySubtitle="No income transactions recorded this month." />
    );
    expect(screen.getByText('No income')).toBeTruthy();
    expect(screen.getByText('No income transactions recorded this month.')).toBeTruthy();
    expect(screen.queryByText('No expenses')).toBeNull();
    expect(screen.queryByText('No expense transactions recorded this month.')).toBeNull();
  });

  it('keeps the expense empty-state texts when none are given', async () => {
    await renderWithTheme(<DonutChart data={[]} totalLabel="Total" totalValue="$0" />);
    expect(screen.getByText('No expenses')).toBeTruthy();
    expect(screen.getByText('No expense transactions recorded this month.')).toBeTruthy();
  });

  it('gives the chart one slice per entry with its colour and value, and no text on the slices', async () => {
    await renderWithTheme(<DonutChart data={slices} totalLabel="Spent" totalValue="$1000" />);
    expect(mockPieProps.data).toEqual([
      { value: 750, color: '#111', text: '' },
      { value: 250, color: '#222', text: '' },
    ]);
    expect(mockPieProps).toMatchObject({ donut: true, showText: false, focusOnPress: false });
  });

  it('sizes the ring from the diameter (200 by default)', async () => {
    const { rerender } = await renderWithTheme(<DonutChart data={slices} totalLabel="Spent" totalValue="$1" />);
    expect(mockPieProps).toMatchObject({ radius: 100, innerRadius: 60 });
    await rerender(<DonutChart data={slices} totalLabel="Spent" totalValue="$1" size={100} />);
    expect(mockPieProps).toMatchObject({ radius: 50, innerRadius: 30 });
  });

  it('shows the total in the centre', async () => {
    await renderWithTheme(<DonutChart data={slices} totalLabel="Spent" totalValue="$1000.00" />);
    expect(screen.getByText('Spent')).toBeTruthy();
    expect(screen.getByText('$1000.00')).toBeTruthy();
  });

  it('shows a legend with each share as a whole percent', async () => {
    await renderWithTheme(
      <DonutChart
        data={[
          { label: 'A', value: 1, color: '#111' },
          { label: 'B', value: 1, color: '#222' },
          { label: 'C', value: 1, color: '#333' },
        ]}
        totalLabel="T"
        totalValue="$3"
      />
    );
    expect(screen.getByText('A (33%)')).toBeTruthy();
    expect(screen.getByText('B (33%)')).toBeTruthy();
    expect(screen.getByText('C (33%)')).toBeTruthy();
  });

  it('shows 75% and 25% for the 750/250 split', async () => {
    await renderWithTheme(<DonutChart data={slices} totalLabel="T" totalValue="$1" />);
    expect(screen.getByText('Rent (75%)')).toBeTruthy();
    expect(screen.getByText('Food (25%)')).toBeTruthy();
  });

  it('exports six chart colours', () => {
    expect(CHART_COLORS).toHaveLength(6);
    expect(new Set(CHART_COLORS).size).toBe(6);
  });
});

describe('SpendingBarChart', () => {
  const points = (values: number[], currentIndex = values.length - 1) =>
    values.map((value, i) => ({ label: `m${i}`, value, isCurrent: i === currentIndex }));
  const chartWidth = () => Dimensions.get('window').width - 72;

  it('shows an empty state when every value is zero, and for no data', async () => {
    const { rerender } = await renderWithTheme(<SpendingBarChart data={points([0, 0, 0])} />);
    expect(screen.getByText('No data yet')).toBeTruthy();
    expect(mockBarProps).toBeNull();
    await rerender(<SpendingBarChart data={[]} />);
    expect(screen.getByText('No data yet')).toBeTruthy();
  });

  it('gives the chart a bar per point, labels in capitals, and the current bar in full colour', async () => {
    await renderWithTheme(<SpendingBarChart data={points([10, 20, 30])} />);
    const bars = mockBarProps.data;
    expect(bars.map((b: any) => [b.value, b.label])).toEqual([[10, 'M0'], [20, 'M1'], [30, 'M2']]);
    expect(bars[2].frontColor).toBe(themes.dark.colors.primary);
    expect(bars[0].frontColor).toBe(themes.dark.colors.primary + '99');
    expect(bars[2].labelTextStyle).toMatchObject({ color: themes.dark.colors.primary, fontWeight: '700' });
    expect(bars[0].labelTextStyle).toMatchObject({ color: themes.dark.colors.onSurfaceVariant, fontWeight: '500' });
  });

  it('leaves 15% of headroom above the tallest bar', async () => {
    await renderWithTheme(<SpendingBarChart data={points([10, 200, 30])} />);
    expect(mockBarProps.maxValue).toBeCloseTo(230, 6);
  });

  it('fits the bars to the available width', async () => {
    await renderWithTheme(<SpendingBarChart data={points([1, 2, 3, 4, 5, 6, 7])} />);
    const expected = Math.max(8, Math.floor((chartWidth() - 20 - 7 * 28) / 6));
    expect(mockBarProps.spacing).toBe(expected);
    expect(mockBarProps.width).toBe(chartWidth());
  });

  it('never squeezes the bars closer than 8', async () => {
    await renderWithTheme(<SpendingBarChart data={points(Array.from({ length: 60 }, (_, i) => i + 1))} />);
    expect(mockBarProps.spacing).toBe(8);
  });

  it('copes with a single data point (the spacing stays a finite number)', async () => {
    await renderWithTheme(<SpendingBarChart data={points([42])} />);
    expect(Number.isFinite(mockBarProps.spacing)).toBe(true);
  });
});

describe('AddTransactionButton', () => {
  // The expand animation is replaced by a recorder (it would otherwise run on real timers outside act).
  const spyOnTiming = () =>
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() }) as any);
  beforeEach(() => {
    spyOnTiming();
  });

  it('opens the Add screen from the main area', async () => {
    await renderWithTheme(<AddTransactionButton />);
    expect(screen.getByText('Record expense or income')).toBeTruthy();
    await fireEvent.press(screen.getByText('Add Transaction'));
    expect(mockPush).toHaveBeenCalledWith('/add');
  });

  it('opens the Bill Splitter from the expanded area', async () => {
    await renderWithTheme(<AddTransactionButton />);
    await fireEvent.press(screen.getByText('Split Bill'));
    expect(mockPush).toHaveBeenCalledWith('/bill-splitter');
  });

  it('the plus button expands the extra row and the next press collapses it again', async () => {
    const timing = jest.mocked(Animated.timing);
    await renderWithTheme(<AddTransactionButton />);
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), { toValue: 0, duration: 220, useNativeDriver: false });
    await fireEvent.press(screen.getByTestId('add-expand'));
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), { toValue: 1, duration: 220, useNativeDriver: false });
    await fireEvent.press(screen.getByTestId('add-expand'));
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), { toValue: 0, duration: 220, useNativeDriver: false });
  });

  it('expanding does not navigate', async () => {
    await renderWithTheme(<AddTransactionButton />);
    await fireEvent.press(screen.getByTestId('add-expand'));
    expect(mockPush).not.toHaveBeenCalled();
  });
});
