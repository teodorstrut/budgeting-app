/**
 * Small components: toggles, note suggestions, empty state, progress bar, navigation bar, month navigator, header,
 * animated backdrop. Rendered inside the real ThemeProvider (tests/support/render.tsx).
 */
import React from 'react';
import { Animated } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { ToggleButtonGroup } from '@/components/ui/ToggleButtonGroup';
import { OwnershipToggle } from '@/components/ui/OwnershipToggle';
import { NoteSuggestions } from '@/components/ui/NoteSuggestions';
import { EmptyState } from '@/components/ui/EmptyState';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { AnimatedBackdrop } from '@/components/ui/AnimatedBackdrop';
import { MonthNavigator } from '@/components/layout/MonthNavigator';
import { Header } from '@/components/layout/Header';
import { NavBar } from '@/components/layout/NavBar';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { renderWithTheme } from '../support/render';

const mockReplace = jest.fn();
let mockPathname = '/';
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => mockPathname,
}));

/** The whole rendered tree as text, for checking style values that have no text or label to find them by. */
const tree = () => JSON.stringify(screen.toJSON());

beforeEach(() => {
  freshDb({ seed: false });
  mockReplace.mockClear();
  mockPathname = '/';
});

describe('ToggleButtonGroup', () => {
  const colours = { activeColor: '#111', activeTextColor: '#fff', inactiveTextColor: '#999', borderColor: '#ccc' };
  const options = [
    { label: 'Expense', value: 'expense' as const },
    { label: 'Income', value: 'income' as const },
  ];

  it('shows every option and highlights the selected one', async () => {
    await renderWithTheme(<ToggleButtonGroup options={options} selected="income" onSelect={jest.fn()} {...colours} />);
    expect(screen.getByText('Expense')).toHaveStyle({ color: '#999' });
    expect(screen.getByText('Income')).toHaveStyle({ color: '#fff' });
  });

  it('calls onSelect with the value of the pressed option, including the already selected one', async () => {
    const onSelect = jest.fn();
    await renderWithTheme(<ToggleButtonGroup options={options} selected="expense" onSelect={onSelect} {...colours} />);
    await fireEvent.press(screen.getByText('Income'));
    expect(onSelect).toHaveBeenLastCalledWith('income');
    await fireEvent.press(screen.getByText('Expense'));
    expect(onSelect).toHaveBeenLastCalledWith('expense');
  });
});

describe('NoteSuggestions', () => {
  it('shows a row per note, in the order given, and reports the pressed one', async () => {
    const onSelect = jest.fn();
    await renderWithTheme(<NoteSuggestions suggestions={['Bus', 'Bus ticket']} onSelect={onSelect} />);
    expect(screen.getByTestId('note-suggestion-0')).toHaveTextContent('Bus');
    await fireEvent.press(screen.getByLabelText('Use note Bus ticket'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('Bus ticket');
  });

  it('floats over the content below instead of taking up room', async () => {
    await renderWithTheme(<NoteSuggestions suggestions={['Bus']} onSelect={jest.fn()} style={{ top: 120 }} />);
    expect(screen.getByTestId('note-suggestions')).toHaveStyle({ position: 'absolute', top: 120 });
  });

  it('renders nothing without suggestions', async () => {
    await renderWithTheme(<NoteSuggestions suggestions={[]} onSelect={jest.fn()} />);
    expect(screen.queryByTestId(/^note-suggestion-/)).toBeNull();
  });
});

describe('OwnershipToggle', () => {
  it('offers Mine and All and marks the current one', async () => {
    await renderWithTheme(<OwnershipToggle value="mine" onChange={jest.fn()} />);
    expect(screen.getByText('Mine')).toHaveStyle({ color: themes.dark.colors.onPrimary });
    expect(screen.getByText('All')).toHaveStyle({ color: themes.dark.colors.onSurfaceVariant });
  });

  it('reports the choice', async () => {
    const onChange = jest.fn();
    await renderWithTheme(<OwnershipToggle value="mine" onChange={onChange} />);
    await fireEvent.press(screen.getByText('All'));
    expect(onChange).toHaveBeenCalledWith('all');
    await fireEvent.press(screen.getByText('Mine'));
    expect(onChange).toHaveBeenLastCalledWith('mine');
  });

  it('follows the light theme', async () => {
    await renderWithTheme(<OwnershipToggle value="all" onChange={jest.fn()} />, { scheme: 'light' });
    expect(screen.getByText('All')).toHaveStyle({ color: themes.light.colors.onPrimary });
  });
});

describe('EmptyState', () => {
  it('shows the title only when that is all it gets', async () => {
    await renderWithTheme(<EmptyState title="Nothing here" />);
    expect(screen.getByText('Nothing here')).toBeTruthy();
    expect(screen.queryByText('📭')).toBeNull();
  });

  it('shows the icon and the subtitle when given', async () => {
    await renderWithTheme(<EmptyState title="No budgets" subtitle="Add one to start" icon="📭" />);
    expect(screen.getByText('📭')).toBeTruthy();
    expect(screen.getByText('No budgets')).toBeTruthy();
    expect(screen.getByText('Add one to start')).toBeTruthy();
  });
});

describe('ProgressBar', () => {
  it.each([
    [0, '0%'],
    [0.25, '25%'],
    [1, '100%'],
    [1.7, '100%'], // over budget: the bar stops at full
    [-0.5, '0%'],
  ])('progress %p fills %s of the track', async (progress, width) => {
    await renderWithTheme(<ProgressBar progress={progress} color="#0f0" trackColor="#eee" />);
    expect(tree()).toContain(`"width":"${width}"`);
  });

  it('uses the given colours, and a height of 8 unless another is given', async () => {
    const { rerender } = await renderWithTheme(<ProgressBar progress={0.5} color="#0f0" trackColor="#eee" />);
    expect(tree()).toContain('"backgroundColor":"#eee"');
    expect(tree()).toContain('"backgroundColor":"#0f0"');
    expect(tree()).toContain('"height":8');
    await rerender(<ProgressBar progress={0.5} color="#0f0" trackColor="#eee" height={20} />);
    expect(tree()).toContain('"height":20');
  });
});

describe('AnimatedBackdrop', () => {
  it('passes touches through while hidden and takes them while visible', async () => {
    const opacity = new Animated.Value(1);
    const { rerender } = await renderWithTheme(<AnimatedBackdrop opacity={opacity} visible={false} onPress={jest.fn()} />);
    expect(tree()).toContain('"pointerEvents":"none"');
    await rerender(<AnimatedBackdrop opacity={opacity} visible onPress={jest.fn()} />);
    expect(tree()).toContain('"pointerEvents":"auto"');
  });
});

describe('MonthNavigator', () => {
  it('shows the label and reports previous and next', async () => {
    const onPrevious = jest.fn();
    const onNext = jest.fn();
    await renderWithTheme(<MonthNavigator label="March 2026" onPrevious={onPrevious} onNext={onNext} />);
    expect(screen.getByText('March 2026')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Previous month'));
    await fireEvent.press(screen.getByLabelText('Next month'));
    await fireEvent.press(screen.getByLabelText('Next month'));
    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(2);
  });
});

describe('Header', () => {
  it('shows the title, no back button and no action by default', async () => {
    await renderWithTheme(<Header title="History" />);
    expect(screen.getByText('History')).toBeTruthy();
    expect(screen.queryByTestId('header-back')).toBeNull();
    expect(screen.queryByTestId('header-right')).toBeNull();
  });

  it('shows a back button that calls onBackPress', async () => {
    const onBackPress = jest.fn();
    await renderWithTheme(<Header title="Settings" showBackButton onBackPress={onBackPress} />);
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(onBackPress).toHaveBeenCalledTimes(1);
  });

  it('shows a right action when an icon is given, and calls onRightPress', async () => {
    const onRightPress = jest.fn();
    await renderWithTheme(<Header title="Ledger" rightIconName="gear" onRightPress={onRightPress} />);
    await fireEvent.press(screen.getByTestId('header-right'));
    expect(onRightPress).toHaveBeenCalledTimes(1);
  });

  it('uses the given title colour, and the theme colour otherwise', async () => {
    const { rerender } = await renderWithTheme(<Header title="A" titleColor="#123456" />);
    expect(screen.getByText('A')).toHaveStyle({ color: '#123456' });
    await rerender(<Header title="A" />);
    expect(screen.getByText('A')).toHaveStyle({ color: themes.dark.colors.primaryContainer });
  });
});

describe('NavBar', () => {
  it('shows the four tabs', async () => {
    await renderWithTheme(<NavBar />);
    for (const label of ['Ledger', 'History', 'Reports', 'Budget']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it('highlights the tab of the current route', async () => {
    mockPathname = '/reports';
    await renderWithTheme(<NavBar />);
    expect(screen.getByText('Reports')).toHaveStyle({ color: themes.dark.colors.onPrimary });
    expect(screen.getByText('Ledger')).toHaveStyle({ color: themes.dark.colors.onSurfaceVariant });
  });

  it('switches to another tab by replacing the route, and does nothing on the active tab', async () => {
    mockPathname = '/history';
    await renderWithTheme(<NavBar />);
    await fireEvent.press(screen.getByText('Budget'));
    expect(mockReplace).toHaveBeenCalledWith('/budgets');
    mockReplace.mockClear();
    await fireEvent.press(screen.getByText('History'));
    expect(mockReplace).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Ledger'));
    expect(mockReplace).toHaveBeenCalledWith('/');
  });
});
