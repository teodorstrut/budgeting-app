/**
 * A controllable stand-in for expo-router's `useFocusEffect`, so tests can say
 * "the screen just came into focus" without a navigator.
 *
 * In a test file:
 *   jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);
 *   ...
 *   await focusScreen();   // runs every mounted focus effect again, like returning to the screen
 *
 * The effect runs once when the component mounts (the screen is focused first), and again on
 * every focusScreen() call. It never runs on re-render, only on those two events.
 */
import React from 'react';
import { act } from '@testing-library/react-native';

type FocusCallback = () => void | (() => void);

const mounted = new Set<{ current: FocusCallback }>();

export const navigationMock = {
  useFocusEffect: (callback: FocusCallback) => {
    const ref = React.useRef<FocusCallback>(callback);
    ref.current = callback; // always the latest closure
    React.useEffect(() => {
      mounted.add(ref);
      const cleanup = ref.current();
      return () => {
        mounted.delete(ref);
        if (typeof cleanup === 'function') cleanup();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
  },
};

/** Runs the focus effect of every mounted screen again. */
export const focusScreen = async (): Promise<void> => {
  await act(async () => {
    mounted.forEach((ref) => {
      ref.current();
    });
  });
};
