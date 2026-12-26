/**
 * ThemeProvider: reads the stored scheme, falls back to the system scheme, persists changes.
 * docs/GOTCHAS.md "Theme": the fallback is dark for anything that is not exactly light, and the stored
 * value is read synchronously from the database when the provider mounts.
 */
import React from 'react';
import { Appearance, Text } from 'react-native';
import { act, render, renderHook } from '@testing-library/react-native';
import { ThemeProvider, useTheme } from '@/providers/ThemeProvider';
import { themes } from '@/theme/themes';
import db from '@/database/connection';
import { freshDb, closeDb } from '../support/db';
import { setSetting } from '../support/factories';

const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider>{children}</ThemeProvider>;
const storedTheme = () => (db.getFirstSync('SELECT value FROM settings WHERE key = ?', ['theme']) as { value: string } | null)?.value;

describe('ThemeProvider', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  it('starts with the stored scheme', async () => {
    setSetting('theme', 'light');
    const { result } = await renderHook(() => useTheme(), { wrapper });
    expect(result.current.colorScheme).toBe('light');
    expect(result.current.theme).toBe(themes.light);
  });

  it('reads a stored dark scheme even when the system says light', async () => {
    jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('light');
    setSetting('theme', 'dark');
    const { result } = await renderHook(() => useTheme(), { wrapper });
    expect(result.current.colorScheme).toBe('dark');
  });

  it.each([
    ['light', 'light'],
    ['dark', 'dark'],
    [null, 'dark'], // no preference at all: dark
    [undefined, 'dark'],
  ] as const)('with nothing stored, follows the system scheme %p as %s', async (system, expected) => {
    jest.spyOn(Appearance, 'getColorScheme').mockReturnValue(system as any);
    const { result } = await renderHook(() => useTheme(), { wrapper });
    expect(result.current.colorScheme).toBe(expected);
  });

  it('ignores a stored value that is neither light nor dark and follows the system (GOTCHAS)', async () => {
    jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('light');
    setSetting('theme', 'Light'); // wrong case: not exactly "light"
    const { result } = await renderHook(() => useTheme(), { wrapper });
    expect(result.current.colorScheme).toBe('light'); // from the system, not from the stored text
    setSetting('theme', 'purple');
    const second = await renderHook(() => useTheme(), { wrapper });
    expect(second.result.current.colorScheme).toBe('light');
  });

  it('reloads what is stored now, and stores nothing by doing so', async () => {
    jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('light');
    setSetting('theme', 'dark');
    const { result } = await renderHook(() => useTheme(), { wrapper });
    db.runSync("DELETE FROM settings WHERE key = 'theme'");
    await act(async () => result.current.reloadColorScheme());
    expect(result.current.colorScheme).toBe('light'); // the system's
    expect(storedTheme()).toBeUndefined();
    setSetting('theme', 'dark');
    await act(async () => result.current.reloadColorScheme());
    expect(result.current.colorScheme).toBe('dark');
  });

  it('falls back to the system scheme when the database is not ready (GOTCHAS)', async () => {
    jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('light');
    closeDb(); // reading now throws "No test database"
    const { result } = await renderHook(() => useTheme(), { wrapper });
    expect(result.current.colorScheme).toBe('light');
  });

  it('setColorScheme switches the theme and saves the choice', async () => {
    setSetting('theme', 'dark');
    const { result } = await renderHook(() => useTheme(), { wrapper });
    await act(async () => result.current.setColorScheme('light'));
    expect(result.current.colorScheme).toBe('light');
    expect(result.current.theme).toBe(themes.light);
    expect(storedTheme()).toBe('light');

    await act(async () => result.current.setColorScheme('dark'));
    expect(storedTheme()).toBe('dark');
  });

  it('keeps the new theme on screen even when saving fails, and warns', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = await renderHook(() => useTheme(), { wrapper });
    closeDb(); // saving now throws
    await act(async () => result.current.setColorScheme('light'));
    expect(result.current.colorScheme).toBe('light');
    expect(warn).toHaveBeenCalledWith('Failed to persist theme preference:', expect.any(Error));
  });

  it('a restart picks up what was saved', async () => {
    const first = await renderHook(() => useTheme(), { wrapper });
    await act(async () => first.result.current.setColorScheme('light'));
    await first.unmount();
    const second = await renderHook(() => useTheme(), { wrapper });
    expect(second.result.current.colorScheme).toBe('light');
  });

  it('useTheme outside the provider throws a clear error', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {}); // React logs the error it is about to throw
    const Probe = () => {
      useTheme();
      return <Text>never</Text>;
    };
    await expect(render(<Probe />)).rejects.toThrow('useTheme must be used within a ThemeProvider');
  });
});
