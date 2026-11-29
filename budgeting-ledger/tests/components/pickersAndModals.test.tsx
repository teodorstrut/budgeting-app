/**
 * CategoryPickerModal, CategoryTransactionsModal, MonthStartDayPicker and CustomDayPickerModal.
 */
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { CategoryPickerModal } from '@/components/ui/CategoryPickerModal';
import { CategoryTransactionsModal } from '@/components/ui/CategoryTransactionsModal';
import { CustomDayPickerModal, MonthStartDayPicker } from '@/components/ui/MonthStartDayPicker';
import { themes } from '@/theme/themes';
import { freshDb } from '../support/db';
import { makeCategory, makeTransaction } from '../support/factories';
import { renderWithTheme } from '../support/render';
import { freezeTime, useEnglishLocale } from '../support/time';

beforeEach(() => {
  freshDb({ seed: false });
});

describe('CategoryPickerModal', () => {
  const categories = [
    { id: 1, emoji: '🍎', name: 'Groceries', type: 'expense' as const },
    { id: 2, emoji: undefined, name: 'Misc', type: 'expense' as const },
  ];
  const baseProps = { visible: true, onClose: jest.fn(), onSelectCategory: jest.fn(), categories };

  beforeEach(() => {
    baseProps.onClose.mockClear();
    baseProps.onSelectCategory.mockClear();
  });

  it('shows the default title and every category, with its emoji when it has one', async () => {
    await renderWithTheme(<CategoryPickerModal {...baseProps} />);
    expect(screen.getByText('Choose Category')).toBeTruthy();
    expect(screen.getByText('🍎 Groceries')).toBeTruthy();
    expect(screen.getByText('Misc')).toBeTruthy();
  });

  it('shows a custom title', async () => {
    await renderWithTheme(<CategoryPickerModal {...baseProps} title="Filter by category" />);
    expect(screen.getByText('Filter by category')).toBeTruthy();
  });

  it('reports the chosen category', async () => {
    await renderWithTheme(<CategoryPickerModal {...baseProps} />);
    await fireEvent.press(screen.getByText('Misc'));
    expect(baseProps.onSelectCategory).toHaveBeenCalledWith(categories[1]);
  });

  it('closes from the close button', async () => {
    await renderWithTheme(<CategoryPickerModal {...baseProps} />);
    await fireEvent.press(screen.getByTestId('picker-close'));
    expect(baseProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a message instead of the list when there are no categories, default or custom', async () => {
    const { rerender } = await renderWithTheme(<CategoryPickerModal {...baseProps} categories={[]} />);
    expect(screen.getByText('No categories available.')).toBeTruthy();
    await rerender(<CategoryPickerModal {...baseProps} categories={[]} emptyMessage="Nothing to pick" />);
    expect(screen.getByText('Nothing to pick')).toBeTruthy();
  });

  it('highlights the selected category, in the given colour when there is one', async () => {
    const { rerender } = await renderWithTheme(<CategoryPickerModal {...baseProps} selectedCategoryId={1} />);
    expect(screen.getByText('🍎 Groceries')).toHaveStyle({ color: themes.dark.colors.onPrimary });
    expect(screen.getByText('Misc')).not.toHaveStyle({ color: themes.dark.colors.onPrimary });
    await rerender(<CategoryPickerModal {...baseProps} selectedCategoryId={1} selectedColor="#ff0000" />);
    expect(JSON.stringify(screen.toJSON())).toContain('"backgroundColor":"#ff0000"');
  });

  it('has no "All Categories" chip unless asked', async () => {
    await renderWithTheme(<CategoryPickerModal {...baseProps} />);
    expect(screen.queryByText('All Categories')).toBeNull();
  });

  it('"All Categories" chip reports the choice and then closes; it is the selected one when no category is', async () => {
    const onSelectAll = jest.fn();
    await renderWithTheme(<CategoryPickerModal {...baseProps} showAllOption onSelectAll={onSelectAll} selectedCategoryId={null} />);
    expect(screen.getByText('All Categories')).toHaveStyle({ color: themes.dark.colors.onPrimary });
    await fireEvent.press(screen.getByText('All Categories'));
    expect(onSelectAll).toHaveBeenCalledTimes(1);
    expect(baseProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('"All Categories" is not highlighted while a category is selected, and works without an onSelectAll', async () => {
    await renderWithTheme(<CategoryPickerModal {...baseProps} showAllOption selectedCategoryId={2} />);
    expect(screen.getByText('All Categories')).not.toHaveStyle({ color: themes.dark.colors.onPrimary });
    await fireEvent.press(screen.getByText('All Categories'));
    expect(baseProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a Manage Categories shortcut only when a handler is given', async () => {
    const { rerender } = await renderWithTheme(<CategoryPickerModal {...baseProps} />);
    expect(screen.queryByText('+ Manage Categories')).toBeNull();
    const onManageCategories = jest.fn();
    await rerender(<CategoryPickerModal {...baseProps} onManageCategories={onManageCategories} />);
    await fireEvent.press(screen.getByText('+ Manage Categories'));
    expect(onManageCategories).toHaveBeenCalledTimes(1);
  });
});

describe('CategoryTransactionsModal', () => {
  beforeEach(() => {
    useEnglishLocale();
    freezeTime(2026, 3, 20, 12);
  });

  const renderModal = (props: Partial<React.ComponentProps<typeof CategoryTransactionsModal>> = {}) => {
    const onClose = jest.fn();
    const category = makeCategory({ emoji: '🍎', name: 'Groceries' });
    return {
      onClose,
      category,
      element: (
        <CategoryTransactionsModal
          visible
          onClose={onClose}
          categoryId={category}
          categoryName="Groceries"
          emoji="🍎"
          periodStart="2026-03-01"
          periodEnd="2026-03-31"
          {...props}
        />
      ),
    };
  };

  it("lists this period's transactions of the category with a count and a total", async () => {
    const { category, element } = renderModal();
    makeTransaction({ categoryId: category, amount: 10, note: 'Apples', date: '2026-03-05' });
    makeTransaction({ categoryId: category, amount: 5.5, note: 'Pears', date: '2026-03-31T23:00:00' });
    makeTransaction({ categoryId: category, amount: 99, note: 'Last month', date: '2026-02-28' });
    makeTransaction({ categoryId: makeCategory(), amount: 77, note: 'Other category', date: '2026-03-06' });
    await renderWithTheme(element);
    expect(screen.getByText('🍎 Groceries')).toBeTruthy();
    expect(screen.getByText('2 transactions · -$15.50')).toBeTruthy();
    expect(screen.getByText('Apples')).toBeTruthy();
    expect(screen.getByText('Pears')).toBeTruthy();
    expect(screen.queryByText('Last month')).toBeNull();
    expect(screen.queryByText('Other category')).toBeNull();
  });

  it('says "1 transaction" in the singular', async () => {
    const { category, element } = renderModal();
    makeTransaction({ categoryId: category, amount: 4, date: '2026-03-05' });
    await renderWithTheme(element);
    expect(screen.getByText('1 transaction · -$4.00')).toBeTruthy();
  });

  it('shows a message when the period has no transactions', async () => {
    const { element } = renderModal();
    await renderWithTheme(element);
    expect(screen.getByText('0 transactions · -$0.00')).toBeTruthy();
    expect(screen.getByText('No transactions in this period.')).toBeTruthy();
  });

  it('shows income totals with a plus sign when the type is income', async () => {
    const { category, element } = renderModal({ type: 'income', categoryName: 'Salary', emoji: '' });
    makeTransaction({ categoryId: category, type: 'income', amount: 2000, date: '2026-03-01' });
    await renderWithTheme(element);
    expect(screen.getAllByText('Salary').length).toBeGreaterThan(0); // the title has no emoji prefix (the row repeats the name)
    expect(screen.getByText('1 transaction · +$2000.00')).toBeTruthy();
  });

  it('loads nothing while closed, and reloads each time it opens', async () => {
    const { category, element } = renderModal({ visible: false });
    makeTransaction({ categoryId: category, amount: 10, note: 'Before', date: '2026-03-05' });
    const { rerender } = await renderWithTheme(element);
    expect(screen.queryByText('Before')).toBeNull();
    makeTransaction({ categoryId: category, amount: 20, note: 'While closed', date: '2026-03-06' });
    await rerender(React.cloneElement(element, { visible: true }));
    expect(screen.getByText('Before')).toBeTruthy();
    expect(screen.getByText('While closed')).toBeTruthy();
  });

  it('closes from the close button', async () => {
    const { element, onClose } = renderModal();
    await renderWithTheme(element);
    await fireEvent.press(screen.getByTestId('modal-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('MonthStartDayPicker', () => {
  const theme = themes.dark;
  const renderPicker = (value: number) => {
    const onChange = jest.fn();
    const onOpenCustomPicker = jest.fn();
    return {
      onChange,
      onOpenCustomPicker,
      done: renderWithTheme(<MonthStartDayPicker value={value} onChange={onChange} theme={theme} onOpenCustomPicker={onOpenCustomPicker} />),
    };
  };

  it('offers the 1st, 15th and 25th and a Custom button, and highlights the current preset', async () => {
    const { done } = renderPicker(15);
    await done;
    expect(screen.getByText('Monthly Cycle')).toBeTruthy();
    expect(screen.getByText('15th')).toHaveStyle({ color: theme.colors.onPrimary });
    expect(screen.getByText('1st')).toHaveStyle({ color: theme.colors.onSurfaceVariant });
    expect(screen.getByText('Custom')).toHaveStyle({ color: theme.colors.onSurfaceVariant });
  });

  it('reports a preset', async () => {
    const { done, onChange } = renderPicker(1);
    await done;
    await fireEvent.press(screen.getByText('25th'));
    expect(onChange).toHaveBeenCalledWith(25);
  });

  it('opens the custom picker', async () => {
    const { done, onOpenCustomPicker } = renderPicker(1);
    await done;
    await fireEvent.press(screen.getByText('Custom'));
    expect(onOpenCustomPicker).toHaveBeenCalledTimes(1);
  });

  it.each([
    [2, '2nd'], [3, '3rd'], [4, '4th'], [10, '10th'], [11, '11th'], [12, '12th'], [13, '13th'],
    [20, '20th'], [21, '21st'], [22, '22nd'], [23, '23rd'], [24, '24th'], [28, '28th'],
  ])('a custom day %i is shown as %s on the highlighted button, in place of "Custom"', async (day, label) => {
    const { done } = renderPicker(day);
    await done;
    expect(screen.getByText(label)).toHaveStyle({ color: theme.colors.onPrimary });
    expect(screen.queryByText('Custom')).toBeNull();
  });
});

describe('CustomDayPickerModal', () => {
  const theme = themes.dark;

  it('lists the days 1 to 28 and reports the one pressed', async () => {
    const onSelect = jest.fn();
    await renderWithTheme(<CustomDayPickerModal visible currentDay={10} onSelect={onSelect} onClose={jest.fn()} theme={theme} />);
    expect(screen.getByText('Select Day')).toBeTruthy();
    expect(screen.queryByText('29')).toBeNull();
    await fireEvent.press(screen.getByText('7'));
    expect(onSelect).toHaveBeenCalledWith(7);
  });

  it('highlights the current day only', async () => {
    await renderWithTheme(<CustomDayPickerModal visible currentDay={5} onSelect={jest.fn()} onClose={jest.fn()} theme={theme} />);
    expect(screen.getByText('5')).toHaveStyle({ color: theme.colors.onPrimary, fontWeight: '700' });
    expect(screen.getByText('6')).toHaveStyle({ color: theme.colors.onSurfaceVariant, fontWeight: '500' });
  });

  it('closes from Done', async () => {
    const onClose = jest.fn();
    await renderWithTheme(<CustomDayPickerModal visible currentDay={1} onSelect={jest.fn()} onClose={onClose} theme={theme} />);
    await fireEvent.press(screen.getByText('Done'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
