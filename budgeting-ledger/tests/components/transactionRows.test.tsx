/**
 * TransactionItem (one row) and TransactionList (rows for a list of transactions).
 */
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { TransactionItem } from '@/components/data/TransactionItem';
import { TransactionList } from '@/components/data/TransactionList';
import type { Transaction } from '@/database/repositories/transactionRepository';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeCategory } from '../support/factories';
import { renderWithTheme } from '../support/render';
import { freezeTime, useEnglishLocale } from '../support/time';

const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: 1,
  amount: 12.5,
  type: 'expense',
  note: 'Lunch',
  date: '2026-03-15T09:30:00',
  ...over,
});

beforeEach(() => {
  freshDb({ seed: false });
  useEnglishLocale();
  freezeTime(2026, 3, 15, 12, 0, 0);
});

describe('TransactionItem', () => {
  it('shows the note, the signed amount, the category and how long ago it was', async () => {
    await renderWithTheme(<TransactionItem transaction={tx()} categoryEmoji="🍎" categoryName="Groceries" />);
    expect(screen.getByText('Lunch')).toBeTruthy();
    expect(screen.getByText('-$12.50')).toBeTruthy();
    expect(screen.getByText('🍎')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('2 hours ago')).toBeTruthy();
  });

  it('shows the time of day instead when asked', async () => {
    await renderWithTheme(<TransactionItem transaction={tx()} dateDisplayMode="time" />);
    expect(screen.getByText('09:30 AM')).toBeTruthy();
    expect(screen.queryByText('2 hours ago')).toBeNull();
  });

  it('shows income with a plus sign and the primary colour, expenses with the secondary colour', async () => {
    const { rerender } = await renderWithTheme(<TransactionItem transaction={tx({ type: 'income', amount: 2000 })} />);
    expect(screen.getByText('+$2000.00')).toHaveStyle({ color: themes.dark.colors.primary });
    await rerender(<TransactionItem transaction={tx()} />);
    expect(screen.getByText('-$12.50')).toHaveStyle({ color: themes.dark.colors.secondary });
  });

  it('falls back to "Unnamed" and a bullet when there is no note and no category emoji', async () => {
    await renderWithTheme(<TransactionItem transaction={tx({ note: undefined })} />);
    expect(screen.getByText('Unnamed')).toBeTruthy();
    expect(screen.getByText('•')).toBeTruthy();
  });

  it('shows no category name, and no divider dot next to it, when there is none', async () => {
    await renderWithTheme(<TransactionItem transaction={tx()} />);
    // only the emoji badge fallback bullet; the divider bullet after a category name is absent
    expect(screen.getAllByText('•')).toHaveLength(1);
  });

  it('calls onPress with the transaction', async () => {
    const onPress = jest.fn();
    const transaction = tx();
    await renderWithTheme(<TransactionItem transaction={transaction} onPress={onPress} />);
    await fireEvent.press(screen.getByText('Lunch'));
    expect(onPress).toHaveBeenCalledWith(transaction);
  });

  it('does nothing when pressed and no handler was given', async () => {
    await renderWithTheme(<TransactionItem transaction={tx()} />);
    await expect(fireEvent.press(screen.getByText('Lunch'))).resolves.not.toThrow();
  });

  it("another person's transaction is read-only: marked, dimmed, and not pressable", async () => {
    const onPress = jest.fn();
    await renderWithTheme(<TransactionItem transaction={tx()} onPress={onPress} isForeign />);
    await fireEvent.press(screen.getByText('Lunch'));
    expect(onPress).not.toHaveBeenCalled();
    expect(JSON.stringify(screen.toJSON())).toContain('"opacity":0.7');
  });

  it('an own transaction is not dimmed', async () => {
    await renderWithTheme(<TransactionItem transaction={tx()} onPress={jest.fn()} />);
    expect(JSON.stringify(screen.toJSON())).toContain('"opacity":1');
  });
});

describe('TransactionList', () => {
  it('shows an empty state when there are no transactions', async () => {
    await renderWithTheme(<TransactionList transactions={[]} title="Recent" />);
    expect(screen.getByText('No transactions yet')).toBeTruthy();
    expect(screen.queryByText('Recent')).toBeNull();
  });

  it('shows a title when given, and one row per transaction with its category from the database', async () => {
    const food = makeCategory({ emoji: '🍎', name: 'Groceries' });
    await renderWithTheme(
      <TransactionList
        title="Recent"
        transactions={[tx({ id: 1, note: 'Apples', categoryId: food }), tx({ id: 2, note: 'Cash', categoryId: undefined })]}
      />
    );
    expect(screen.getByText('Recent')).toBeTruthy();
    expect(screen.getByText('Apples')).toBeTruthy();
    expect(screen.getByText('Cash')).toBeTruthy();
    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByText('🍎')).toBeTruthy();
  });

  it('shows no category for a transaction whose category no longer exists', async () => {
    await renderWithTheme(<TransactionList transactions={[tx({ categoryId: 999 })]} />);
    expect(screen.getByText('Lunch')).toBeTruthy();
    expect(screen.getByText('•')).toBeTruthy(); // fallback badge
  });

  it('passes taps on to onTransactionPress, except on read-only rows', async () => {
    const onTransactionPress = jest.fn();
    const mine = tx({ id: 1, note: 'Mine' });
    const theirs = tx({ id: 2, note: 'Theirs', isReadOnly: 1, ownerKey: 'bob' });
    await renderWithTheme(<TransactionList transactions={[mine, theirs]} onTransactionPress={onTransactionPress} />);
    await fireEvent.press(screen.getByText('Mine'));
    expect(onTransactionPress).toHaveBeenCalledWith(mine);
    onTransactionPress.mockClear();
    await fireEvent.press(screen.getByText('Theirs'));
    expect(onTransactionPress).not.toHaveBeenCalled();
  });

  it('shows the time of day on every row when asked', async () => {
    await renderWithTheme(<TransactionList transactions={[tx()]} dateDisplayMode="time" />);
    expect(screen.getByText('09:30 AM')).toBeTruthy();
  });

  it('tolerates transactions without an id', async () => {
    await renderWithTheme(<TransactionList transactions={[tx({ id: undefined, note: 'No id' })]} />);
    expect(screen.getByText('No id')).toBeTruthy();
  });
});
