/**
 * A stand-in for expo-router, so screens can be rendered on their own.
 *
 * In a screen test file:
 *   jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
 *   jest.mock('expo-router/react-navigation', () => require('@/tests/support/focus').navigationMock);
 *   import { router, setSearchParams, setPathname, resetRouter } from '../support/router';
 *   beforeEach(() => resetRouter());
 *
 * `router.push`, `router.replace` and `router.back` are jest.fn()s: assert on them to check where a
 * screen navigates. `setSearchParams({ editId: '3' })` is what `useLocalSearchParams()` returns;
 * `setPathname('/history')` is what `usePathname()` returns (the NavBar highlights that tab).
 */
import React from 'react';

export const router = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  navigate: jest.fn(),
  setParams: jest.fn(),
  canGoBack: jest.fn(() => true),
  canDismiss: jest.fn(() => true),
  dismissAll: jest.fn(),
};

let searchParams: Record<string, string | string[] | undefined> = {};
let pathname = '/';

export const setSearchParams = (params: Record<string, string | string[] | undefined>): void => {
  searchParams = params;
};
export const setPathname = (value: string): void => {
  pathname = value;
};
export const resetRouter = (): void => {
  Object.values(router).forEach((fn) => (fn as jest.Mock).mockClear());
  searchParams = {};
  pathname = '/';
};

export const expoRouterMock = {
  useRouter: () => router,
  useLocalSearchParams: () => searchParams,
  useGlobalSearchParams: () => searchParams,
  usePathname: () => pathname,
  // a Stack renders nothing of its own in tests
  Stack: Object.assign(() => null, { Screen: () => null }),
  Link: ({ children }: { children?: React.ReactNode }) => children ?? null,
};
