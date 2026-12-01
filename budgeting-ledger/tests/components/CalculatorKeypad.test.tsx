/**
 * CalculatorKeypad: the amount calculator used by Add, Bill Splitter and Budgets.
 * Behaviour reference: docs/MANUAL_TESTING.md and the comments in the component.
 */
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { CalculatorKeypad } from '@/components/ui/CalculatorKeypad';
import { freshDb } from '../support/db';
import { renderWithTheme } from '../support/render';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));

const display = () => screen.getByTestId('calculator-display').props.children as string;
const tape = () => screen.getByTestId('calculator-tape').props.children as string;

/** Presses keys by name: digits, '.', '+', '-', '*', '/', 'backspace', 'done'. */
const press = async (...keys: string[]) => {
  for (const key of keys) {
    await fireEvent.press(screen.getByTestId(`key-${key}`));
  }
};

const renderKeypad = async (props: Partial<React.ComponentProps<typeof CalculatorKeypad>> = {}) => {
  const onConfirm = jest.fn();
  const onDismiss = jest.fn();
  const utils = await renderWithTheme(
    <CalculatorKeypad visible initialValue="" onConfirm={onConfirm} onDismiss={onDismiss} {...props} />
  );
  return { onConfirm, onDismiss, ...utils };
};

beforeEach(() => {
  freshDb({ seed: false });
  jest.mocked(Haptics.impactAsync).mockClear();
});

describe('display', () => {
  it('shows 0 when there is no initial value', async () => {
    await renderKeypad();
    expect(display()).toBe('0');
    expect(tape()).toBe('');
  });

  it('shows the initial value', async () => {
    await renderKeypad({ initialValue: '250' });
    expect(display()).toBe('250');
  });

  it('the first digit replaces the initial value, later digits are appended', async () => {
    await renderKeypad({ initialValue: '250' });
    await press('7');
    expect(display()).toBe('7');
    await press('5', '0');
    expect(display()).toBe('750');
  });

  it('accepts only one decimal point', async () => {
    await renderKeypad();
    await press('1', '.', '5', '.', '2');
    expect(display()).toBe('1.52');
  });

  it('can start with a decimal point', async () => {
    await renderKeypad();
    await press('.', '5');
    expect(display()).toBe('.5');
  });

  it('stops accepting digits at 14 characters', async () => {
    await renderKeypad();
    await press(...'12345678901234'.split(''));
    expect(display()).toBe('12345678901234');
    await press('5');
    expect(display()).toBe('12345678901234');
  });

  it('backspace removes the last character, and does nothing on an empty entry', async () => {
    await renderKeypad();
    await press('1', '2', '3', 'backspace');
    expect(display()).toBe('12');
    await press('backspace', 'backspace', 'backspace');
    expect(display()).toBe('0');
  });

  it('after a backspace the next digit is appended, not a replacement of the initial value', async () => {
    await renderKeypad({ initialValue: '250' });
    await press('backspace');
    expect(display()).toBe('25');
    await press('3');
    expect(display()).toBe('253');
  });

  it('gives light haptic feedback on every key', async () => {
    await renderKeypad();
    await press('1', '+', 'backspace', 'done');
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(4);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
  });
});

describe('calculating', () => {
  it.each([
    ['2 + 3', ['2', '+', '3'], '5'],
    ['10 - 4', ['1', '0', '-', '4'], '6'],
    ['6 × 7', ['6', '*', '7'], '42'],
    ['10 ÷ 4', ['1', '0', '/', '4'], '2.50'],
    ['0.1 + 0.2 (no floating point noise on screen)', ['.', '1', '+', '.', '2'], '0.30'],
    ['2 - 5 (below zero)', ['2', '-', '5'], '-3'],
  ])('%s gives %s', async (_label, keys, expected) => {
    const { onConfirm } = await renderKeypad();
    await press(...keys, 'done');
    expect(onConfirm).toHaveBeenCalledWith(expected);
  });

  it('shows the running tape after an operator and clears the entry', async () => {
    await renderKeypad();
    await press('2', '5', '0', '+');
    expect(tape()).toBe('250 +');
    expect(display()).toBe('0');
  });

  it('chains operations left to right, showing the result so far on the tape', async () => {
    const { onConfirm } = await renderKeypad();
    await press('2', '+', '3', '*');
    expect(tape()).toBe('5 ×');
    await press('4', 'done');
    expect(onConfirm).toHaveBeenCalledWith('20'); // (2 + 3) * 4, not 2 + 3 * 4
  });

  it('pressing another operator straight after one swaps it', async () => {
    const { onConfirm } = await renderKeypad();
    await press('2', '+');
    await press('*');
    expect(tape()).toBe('2 ×');
    await press('3', 'done');
    expect(onConfirm).toHaveBeenCalledWith('6');
  });

  it('the tape shows the same symbols as the keys: ÷ × − +', async () => {
    await renderKeypad();
    await press('8', '/');
    expect(tape()).toBe('8 ÷');
    await press('2', '*');
    expect(tape()).toBe('4 ×');
    await press('1', '-');
    expect(tape()).toBe('4 −');
    await press('+');
    expect(tape()).toBe('4 +');
  });

  it('dividing by zero leaves the value unchanged instead of producing Infinity or NaN', async () => {
    const { onConfirm } = await renderKeypad();
    await press('8', '/', '0', 'done');
    expect(onConfirm).toHaveBeenCalledWith('8');
  });

  it('dividing by zero in the middle of a chain also leaves the value unchanged', async () => {
    const { onConfirm } = await renderKeypad();
    await press('8', '/', '0', '+', '2', 'done');
    expect(onConfirm).toHaveBeenCalledWith('10');
  });

  it('an operator pressed with nothing typed starts from 0', async () => {
    const { onConfirm } = await renderKeypad();
    await press('+');
    expect(tape()).toBe('0 +');
    await press('5', 'done');
    expect(onConfirm).toHaveBeenCalledWith('5');
  });

  it('an operator after the initial value uses it as the first number', async () => {
    const { onConfirm } = await renderKeypad({ initialValue: '100' });
    await press('*', '2', 'done');
    expect(onConfirm).toHaveBeenCalledWith('200');
  });
});

describe('confirming', () => {
  it('confirms what is on the display, formatted: whole numbers without decimals, others with two', async () => {
    const { onConfirm } = await renderKeypad({ initialValue: '12.5' });
    await press('done');
    expect(onConfirm).toHaveBeenLastCalledWith('12.50');
  });

  it('confirms 0 when nothing was typed, or only a decimal point', async () => {
    const { onConfirm } = await renderKeypad();
    await press('done');
    expect(onConfirm).toHaveBeenLastCalledWith('0');
    await press('.', 'done');
    expect(onConfirm).toHaveBeenLastCalledWith('0');
  });

  it('confirms the running value when an operator is pending and no second number was typed', async () => {
    const { onConfirm } = await renderKeypad();
    await press('5', '+', 'done');
    expect(onConfirm).toHaveBeenCalledWith('5');
  });

  it('does not close itself: the screen decides what to do after confirming', async () => {
    const { onDismiss } = await renderKeypad();
    await press('5', 'done');
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe('opening and closing', () => {
  it('dismisses when the backdrop is pressed', async () => {
    const { onDismiss } = await renderKeypad();
    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('starts fresh each time it is reopened: entry, tape and pending operator are cleared', async () => {
    const props = { initialValue: '40', onConfirm: jest.fn(), onDismiss: jest.fn() };
    const { rerender } = await renderWithTheme(<CalculatorKeypad visible {...props} />);
    await press('9', '+', '1');
    expect(tape()).toBe('9 +');

    await rerender(<CalculatorKeypad visible={false} {...props} />);
    await rerender(<CalculatorKeypad visible {...props} />);
    expect(display()).toBe('40');
    expect(tape()).toBe('');
    await press('done'); // the old pending "9 +" is gone: confirms the initial value
    expect(props.onConfirm).toHaveBeenLastCalledWith('40');
  });

  it('takes a new initial value while visible (for example a different row of the bill splitter)', async () => {
    const props = { onConfirm: jest.fn(), onDismiss: jest.fn() };
    const { rerender } = await renderWithTheme(<CalculatorKeypad visible initialValue="10" {...props} />);
    await rerender(<CalculatorKeypad visible initialValue="75" {...props} />);
    expect(display()).toBe('75');
  });

  it('keeps what was typed while hidden (nothing is reset until it opens again)', async () => {
    const props = { initialValue: '', onConfirm: jest.fn(), onDismiss: jest.fn() };
    const { rerender } = await renderWithTheme(<CalculatorKeypad visible {...props} />);
    await press('7');
    await rerender(<CalculatorKeypad visible={false} {...props} />);
    expect(display()).toBe('7');
  });

  it('reports the sheet height to the screen', async () => {
    const onHeightChange = jest.fn();
    await renderKeypad({ onHeightChange });
    await fireEvent.layout(screen.getByTestId('calculator-display').parent!, { width: 300, height: 410 });
    expect(onHeightChange).toHaveBeenCalledWith(410);
  });
});
