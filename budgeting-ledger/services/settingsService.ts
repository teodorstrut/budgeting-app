import db from '../database/connection';
import { SETTING_KEYS } from '../constants/settings';

export const settingsService = {
  getSetting: (key: string, defaultValue?: string): string | null => {
    const result = db.getFirstSync('SELECT value FROM settings WHERE key = ?', [key]);
    if (!result) {
      return defaultValue ?? null;
    }
    return (result as any).value;
  },

  setSetting: (key: string, value: string): void => {
    db.runSync(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value]
    );
  },

  deleteSetting: (key: string): void => {
    db.runSync('DELETE FROM settings WHERE key = ?', [key]);
  },

  getNumberSetting: (key: string, defaultValue: number = 0): number => {
    const value = settingsService.getSetting(key);
    if (value == null) return defaultValue;
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? defaultValue : parsed;
  },

  setNumberSetting: (key: string, value: number): void => {
    settingsService.setSetting(key, value.toString());
  },

  getBooleanSetting: (key: string, defaultValue: boolean = false): boolean => {
    return settingsService.getSetting(key, defaultValue ? '1' : '0') === '1';
  },

  setBooleanSetting: (key: string, value: boolean): void => {
    settingsService.setSetting(key, value ? '1' : '0');
  },

  getMonthStartDay: (): number => {
    return settingsService.getNumberSetting(SETTING_KEYS.MONTH_START_DAY, 1);
  },

  setMonthStartDay: (day: number): void => {
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      throw new Error('Month start day must be a whole number between 1 and 28');
    }
    settingsService.setNumberSetting(SETTING_KEYS.MONTH_START_DAY, day);
  },
};
