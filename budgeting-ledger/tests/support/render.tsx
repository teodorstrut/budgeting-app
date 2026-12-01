/**
 * Render helpers: every component in the app reads the theme, so tests render inside the real
 * ThemeProvider. The provider reads the stored theme from the test database (call freshDb() first,
 * or it falls back to the system scheme).
 */
import React from 'react';
import { render, type RenderOptions } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { setSetting } from './factories';

export interface ThemedRenderOptions extends RenderOptions {
  /** Stored colour scheme the provider starts with. Default 'dark'. */
  scheme?: 'light' | 'dark';
}

export const renderWithTheme = async (ui: React.ReactElement, options: ThemedRenderOptions = {}) => {
  const { scheme = 'dark', ...rest } = options;
  setSetting('theme', scheme);
  return render(ui, { wrapper: ({ children }) => <ThemeProvider>{children}</ThemeProvider>, ...rest });
};
