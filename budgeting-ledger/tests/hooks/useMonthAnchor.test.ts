/**
 * useMonthAnchor and useCurrentMonthPeriod: the billing period shown on a screen follows the month
 * start day, realigns to the current period every time the screen comes into focus, and (for
 * useMonthAnchor) stays where the user navigated to. docs/MANUAL_TESTING.md, docs/GOTCHAS.md "Date math".
 */
import { act, renderHook } from '@testing-library/react-native';
import { useMonthAnchor } from '@/hooks/useMonthAnchor';
import { useCurrentMonthPeriod } from '@/hooks/useCurrentMonthPeriod';
import { settingsService } from '@/services/settingsService';
import { freshDb } from '../support/db';
import { focusScreen } from '../support/focus';
import { freezeTime, useEnglishLocale } from '../support/time';

jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);

describe('useMonthAnchor', () => {
  beforeEach(() => {
    freshDb({ seed: false });
    useEnglishLocale();
  });

  it('starts on the current period for month start day 1', async () => {
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useMonthAnchor());
    expect(result.current).toMatchObject({
      monthStartDay: 1,
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      monthLabel: 'March 2026',
    });
  });

  it('starts on the current period for month start day 15, before and after the 15th', async () => {
    settingsService.setMonthStartDay(15);
    freezeTime(2026, 3, 20);
    const after = await renderHook(() => useMonthAnchor());
    expect(after.result.current).toMatchObject({ periodStart: '2026-03-15', periodEnd: '2026-04-14', monthLabel: 'March 2026' });

    freezeTime(2026, 3, 10);
    const before = await renderHook(() => useMonthAnchor());
    expect(before.result.current).toMatchObject({ periodStart: '2026-02-15', periodEnd: '2026-03-14', monthLabel: 'February 2026' });
  });

  it('steps forward and back by whole periods, across the year boundary', async () => {
    settingsService.setMonthStartDay(15);
    freezeTime(2026, 1, 20);
    const { result } = await renderHook(() => useMonthAnchor());
    expect(result.current.periodStart).toBe('2026-01-15');

    await act(async () => result.current.moveMonth(-1));
    expect(result.current).toMatchObject({ periodStart: '2025-12-15', periodEnd: '2026-01-14', monthLabel: 'December 2025' });

    await act(async () => result.current.moveMonth(1));
    await act(async () => result.current.moveMonth(1));
    expect(result.current).toMatchObject({ periodStart: '2026-02-15', periodEnd: '2026-03-14' });
  });

  it('does not snap back to the current period on focus after the user navigated', async () => {
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useMonthAnchor());
    await act(async () => result.current.moveMonth(-1));
    expect(result.current.periodStart).toBe('2026-02-01');

    await focusScreen();
    expect(result.current.periodStart).toBe('2026-02-01');
  });

  it('realigns to the current period on focus when the user has not navigated', async () => {
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useMonthAnchor());
    expect(result.current.periodStart).toBe('2026-03-01');

    freezeTime(2026, 4, 2); // the app stays open across the month change
    await focusScreen();
    expect(result.current.periodStart).toBe('2026-04-01');
  });

  it('picks up a changed month start day on focus, even after navigating', async () => {
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useMonthAnchor());
    await act(async () => result.current.moveMonth(-1)); // February
    settingsService.setMonthStartDay(15);
    await focusScreen();
    expect(result.current).toMatchObject({ monthStartDay: 15, periodStart: '2026-02-15', periodEnd: '2026-03-14' });
  });

  it('counts focus events in focusTick, starting at 1 for the first focus', async () => {
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useMonthAnchor());
    expect(result.current.focusTick).toBe(1);
    await focusScreen();
    await focusScreen();
    expect(result.current.focusTick).toBe(3);
  });

  it.each([
    // [start day, today, expected period start, expected end, label]
    [16, [2026, 3, 20], '2026-03-16', '2026-04-15', 'March 2026'],
    [25, [2026, 3, 20], '2026-02-25', '2026-03-24', 'February 2026'], // before the 25th: still the period that began on 25 Feb
    [25, [2026, 3, 25], '2026-03-25', '2026-04-24', 'March 2026'],
    [28, [2026, 1, 10], '2025-12-28', '2026-01-27', 'December 2025'],
    [28, [2026, 3, 30], '2026-03-28', '2026-04-27', 'March 2026'],
  ] as const)('with start day %i on %j it opens on the period that contains today', async (day, today, start, end, label) => {
    settingsService.setMonthStartDay(day);
    freezeTime(...(today as [number, number, number]), 12);
    const { result } = await renderHook(() => useMonthAnchor());
    expect(result.current).toMatchObject({ periodStart: start, periodEnd: end, monthLabel: label });
  });

  it('with a start day after the 15th, stepping back and forward moves by whole periods', async () => {
    settingsService.setMonthStartDay(25);
    freezeTime(2026, 3, 20, 12);
    const { result } = await renderHook(() => useMonthAnchor());
    await act(async () => result.current.moveMonth(-1));
    expect(result.current).toMatchObject({ periodStart: '2026-01-25', periodEnd: '2026-02-24' });
    await act(async () => result.current.moveMonth(1));
    await act(async () => result.current.moveMonth(1));
    expect(result.current).toMatchObject({ periodStart: '2026-03-25', periodEnd: '2026-04-24' });
  });

  it('exposes the anchor as the first day of the displayed calendar month', async () => {
    settingsService.setMonthStartDay(15);
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useMonthAnchor());
    expect(result.current.anchorMonth).toEqual(new Date(2026, 2, 1));
  });
});

describe('useCurrentMonthPeriod', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  it('gives the current period for the month start day', async () => {
    settingsService.setMonthStartDay(15);
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useCurrentMonthPeriod());
    expect(result.current).toEqual({ monthStartDay: 15, periodStart: '2026-03-15', periodEnd: '2026-04-14', focusTick: 1 });
  });

  it('refreshes on every focus: new day, new month start day', async () => {
    freezeTime(2026, 3, 20);
    const { result } = await renderHook(() => useCurrentMonthPeriod());
    expect(result.current).toMatchObject({ periodStart: '2026-03-01', periodEnd: '2026-03-31' });

    freezeTime(2026, 4, 1);
    settingsService.setMonthStartDay(28);
    await focusScreen();
    expect(result.current).toEqual({ monthStartDay: 28, periodStart: '2026-03-28', periodEnd: '2026-04-27', focusTick: 2 });
  });
});
