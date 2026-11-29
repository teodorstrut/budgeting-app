import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router/react-navigation';
import { settingsService } from '../services/settingsService';
import { monthUtils } from '../utils/monthUtils';
import { formatMonthLabel } from '../utils/formatting';

const anchorFromPeriodStart = (startStr: string): Date => {
  const [y, m] = startStr.split('-').map(Number);
  return new Date(y, m - 1, 1);
};

// A date that lies inside the period which BEGINS in the anchor month: the start day itself.
// (The 15th would be inside the previous period whenever the start day is after the 15th.)
const dateInMonth = (anchorMonth: Date, monthStartDay: number): string => {
  const y = anchorMonth.getFullYear();
  const m = String(anchorMonth.getMonth() + 1).padStart(2, '0');
  const d = String(monthStartDay).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export interface UseMonthAnchorResult {
  anchorMonth: Date;
  monthStartDay: number;
  periodStart: string;
  periodEnd: string;
  monthLabel: string;
  moveMonth: (direction: -1 | 1) => void;
  focusTick: number;
}

/**
 * Navigable billing-period state: tracks an anchor month the user can step
 * forward/back through, re-aligning to the current period on every screen
 * focus unless the user has manually navigated away. For screens that only
 * need the current period with no prev/next navigation, see
 * `useCurrentMonthPeriod`.
 */
export function useMonthAnchor(): UseMonthAnchorResult {
  const hasManuallyNavigated = useRef(false);
  const [monthStartDay, setMonthStartDay] = useState(() => settingsService.getMonthStartDay());
  const [anchorMonth, setAnchorMonth] = useState<Date>(() =>
    anchorFromPeriodStart(monthUtils.getCurrentMonthStart(settingsService.getMonthStartDay()))
  );
  const [focusTick, setFocusTick] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const day = settingsService.getMonthStartDay();
      setMonthStartDay(day);
      if (!hasManuallyNavigated.current) {
        setAnchorMonth(anchorFromPeriodStart(monthUtils.getCurrentMonthStart(day)));
      }
      setFocusTick((current) => current + 1);
    }, [])
  );

  const { periodStart, periodEnd, monthLabel } = useMemo(() => {
    const [start, end] = monthUtils.getMonthPeriodForDate(monthStartDay, dateInMonth(anchorMonth, monthStartDay));
    return { periodStart: start, periodEnd: end, monthLabel: formatMonthLabel(start) };
  }, [anchorMonth, monthStartDay]);

  const moveMonth = (direction: -1 | 1) => {
    hasManuallyNavigated.current = true;
    setAnchorMonth((current) => new Date(current.getFullYear(), current.getMonth() + direction, 1));
  };

  return { anchorMonth, monthStartDay, periodStart, periodEnd, monthLabel, moveMonth, focusTick };
}
