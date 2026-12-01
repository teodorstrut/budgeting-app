import { Alert } from 'react-native';
import { getCategoryAccentBg, getCategoryAccentColor } from '@/utils/categoryColors';
import { confirmDialog } from '@/utils/confirmDialog';
import { isValidTransactionType } from '@/utils/validators';
import { buildSetClause } from '@/database/repositories/queryHelpers';

describe('isValidTransactionType', () => {
  it('accepts exactly income and expense', () => {
    expect(isValidTransactionType('income')).toBe(true);
    expect(isValidTransactionType('expense')).toBe(true);
  });

  it.each(['', 'Income', 'EXPENSE', 'transfer', ' income'])('rejects %p', (value) => {
    expect(isValidTransactionType(value)).toBe(false);
  });
});

describe('category colours', () => {
  it('cycle through four accents and wrap around', () => {
    const accents = [0, 1, 2, 3].map(getCategoryAccentColor);
    expect(new Set(accents).size).toBe(4);
    expect(getCategoryAccentColor(4)).toBe(accents[0]);
    expect(getCategoryAccentColor(9)).toBe(accents[1]);
  });

  it('give each accent a matching translucent background', () => {
    for (let i = 0; i < 8; i++) {
      expect(getCategoryAccentBg(i)).toBe(`${getCategoryAccentColor(i)}28`);
    }
  });
});

describe('confirmDialog', () => {
  it('shows Cancel and a destructive confirm button, "Delete" by default', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    confirmDialog('Title', 'Message', jest.fn());
    expect(alert).toHaveBeenCalledWith('Title', 'Message', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: expect.any(Function) },
    ]);
  });

  it('uses a custom confirm label and runs the callback only when confirmed', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onConfirm = jest.fn();
    confirmDialog('Reset', 'Sure?', onConfirm, 'Reset now');
    const buttons = alert.mock.calls[0][2]!;
    expect(buttons[1].text).toBe('Reset now');
    expect(onConfirm).not.toHaveBeenCalled();
    buttons[1].onPress!();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('buildSetClause', () => {
  it('builds a parameterised SET clause in key order', () => {
    expect(buildSetClause({ name: 'A', amount: 5 })).toEqual({ clause: 'name = ?, amount = ?', values: ['A', 5] });
  });

  it('skips undefined fields but keeps null, 0, false and empty string', () => {
    expect(buildSetClause({ a: undefined, b: null, c: 0, d: false, e: '' })).toEqual({
      clause: 'b = ?, c = ?, d = ?, e = ?',
      values: [null, 0, false, ''],
    });
  });

  it('returns an empty clause for an empty patch', () => {
    expect(buildSetClause({})).toEqual({ clause: '', values: [] });
    expect(buildSetClause({ a: undefined })).toEqual({ clause: '', values: [] });
  });
});
