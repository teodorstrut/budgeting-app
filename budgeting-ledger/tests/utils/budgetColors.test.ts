import { getBudgetRatioColor } from '@/utils/budgetColors';

describe('getBudgetRatioColor', () => {
  const primary = '#primary';
  const secondary = '#secondary';

  it('returns primary below 80 percent', () => {
    expect(getBudgetRatioColor(0, primary, secondary)).toBe(primary);
    expect(getBudgetRatioColor(0.79, primary, secondary)).toBe(primary);
  });

  it('returns secondary from 80 percent up to just under 100 percent', () => {
    expect(getBudgetRatioColor(0.8, primary, secondary)).toBe(secondary);
    expect(getBudgetRatioColor(0.99, primary, secondary)).toBe(secondary);
  });

  it('returns red at 100 percent and above', () => {
    expect(getBudgetRatioColor(1, primary, secondary)).toBe('#ef4444');
    expect(getBudgetRatioColor(2.5, primary, secondary)).toBe('#ef4444');
  });
});
