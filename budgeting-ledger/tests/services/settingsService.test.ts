import db from '@/database/connection';
import { settingsService } from '@/services/settingsService';
import { SECURE_KEYS, SETTING_KEYS } from '@/constants/settings';
import { freshDb } from '@/tests/support/db';
import { setSetting } from '@/tests/support/factories';

// Secure storage and the random generator are native; replace them with plain in-memory versions.
const mockSecureStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStore.delete(key);
  }),
}));
let mockUuidCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `uuid-${++mockUuidCounter}`),
}));

describe('settingsService', () => {
  beforeEach(() => {
    freshDb({ seed: false });
    mockSecureStore.clear();
    mockUuidCounter = 0;
  });

  describe('plain settings', () => {
    it('getSetting returns null, or the default, when the key is missing', () => {
      expect(settingsService.getSetting('missing')).toBeNull();
      expect(settingsService.getSetting('missing', 'fallback')).toBe('fallback');
    });

    it('setSetting stores a value and overwrites it on the second call (one row per key)', () => {
      settingsService.setSetting('k', 'a');
      settingsService.setSetting('k', 'b');
      expect(settingsService.getSetting('k')).toBe('b');
      expect(db.getFirstSync('SELECT COUNT(*) AS c FROM settings')).toEqual({ c: 1 });
    });

    it('prefers the stored value over the default, even when it is an empty string', () => {
      setSetting('k', '');
      expect(settingsService.getSetting('k', 'fallback')).toBe('');
    });
  });

  describe('numbers', () => {
    it('round-trips an integer', () => {
      settingsService.setNumberSetting('n', 42);
      expect(settingsService.getNumberSetting('n')).toBe(42);
    });

    it('returns the default (0 unless given) when missing', () => {
      expect(settingsService.getNumberSetting('n')).toBe(0);
      expect(settingsService.getNumberSetting('n', 7)).toBe(7);
    });

    it('returns the default when the stored text is not a number', () => {
      setSetting('n', 'abc');
      expect(settingsService.getNumberSetting('n', 9)).toBe(9);
    });

    it('reads only the integer part', () => {
      setSetting('n', '12.9');
      expect(settingsService.getNumberSetting('n')).toBe(12);
    });
  });

  describe('booleans', () => {
    it('round-trips true and false', () => {
      settingsService.setBooleanSetting('b', true);
      expect(settingsService.getBooleanSetting('b')).toBe(true);
      settingsService.setBooleanSetting('b', false);
      expect(settingsService.getBooleanSetting('b', true)).toBe(false);
    });

    it('uses the default (false unless given) when missing', () => {
      expect(settingsService.getBooleanSetting('b')).toBe(false);
      expect(settingsService.getBooleanSetting('b', true)).toBe(true);
    });

    it('treats any stored value other than "1" as false', () => {
      setSetting('b', 'true');
      expect(settingsService.getBooleanSetting('b', true)).toBe(false);
    });
  });

  describe('month start day', () => {
    it('defaults to 1', () => {
      expect(settingsService.getMonthStartDay()).toBe(1);
    });

    it.each([1, 15, 28])('accepts %i and reads it back', (day) => {
      settingsService.setMonthStartDay(day);
      expect(settingsService.getMonthStartDay()).toBe(day);
    });

    it.each([0, 29, -1, 31, 100, NaN, Infinity, -Infinity, 15.5, 0.5, 28.1])(
      'rejects %p and leaves the stored value alone (GOTCHAS: whole days 1 to 28 only)',
      (day) => {
        settingsService.setMonthStartDay(15);
        expect(() => settingsService.setMonthStartDay(day)).toThrow('Month start day must be a whole number between 1 and 28');
        expect(settingsService.getMonthStartDay()).toBe(15);
      }
    );

    it('stores under the "monthStartDay" key', () => {
      settingsService.setMonthStartDay(20);
      expect(settingsService.getSetting(SETTING_KEYS.MONTH_START_DAY)).toBe('20');
    });
  });

  describe('Google sync settings (plain database settings)', () => {
    it('sync enabled defaults to false and can be switched', () => {
      expect(settingsService.getGoogleSyncEnabled()).toBe(false);
      settingsService.setGoogleSyncEnabled(true);
      expect(settingsService.getGoogleSyncEnabled()).toBe(true);
    });

    it('auto sync defaults to true and can be switched', () => {
      expect(settingsService.getGoogleAutoSyncEnabled()).toBe(true);
      settingsService.setGoogleAutoSyncEnabled(false);
      expect(settingsService.getGoogleAutoSyncEnabled()).toBe(false);
    });

    it('spreadsheet name, last error, last local day and last run time round-trip', () => {
      expect(settingsService.getGoogleSpreadsheetName()).toBeNull();
      settingsService.setGoogleSpreadsheetName('Budget');
      expect(settingsService.getGoogleSpreadsheetName()).toBe('Budget');

      expect(settingsService.getGoogleLastError()).toBeNull();
      settingsService.setGoogleLastError('boom');
      expect(settingsService.getGoogleLastError()).toBe('boom');

      expect(settingsService.getGoogleAutoSyncLastLocalDay()).toBeNull();
      settingsService.setGoogleAutoSyncLastLocalDay('2026-03-15');
      expect(settingsService.getGoogleAutoSyncLastLocalDay()).toBe('2026-03-15');

      expect(settingsService.getGoogleAutoSyncLastRunAt()).toBeNull();
      settingsService.setGoogleAutoSyncLastRunAt('2026-03-15T02:00:00.000Z');
      expect(settingsService.getGoogleAutoSyncLastRunAt()).toBe('2026-03-15T02:00:00.000Z');
    });

    it('clearGoogleLastError stores an empty string, not null (current behaviour)', () => {
      settingsService.setGoogleLastError('boom');
      settingsService.clearGoogleLastError();
      expect(settingsService.getGoogleLastError()).toBe('');
    });
  });

  describe('Google account profile (secure storage)', () => {
    it('stores email and name in secure storage, not in the database', async () => {
      await settingsService.setGoogleAccountEmail('a@b.c');
      await settingsService.setGoogleAccountName('Ann');
      expect(await settingsService.getGoogleAccountEmail()).toBe('a@b.c');
      expect(await settingsService.getGoogleAccountName()).toBe('Ann');
      expect(mockSecureStore.get(SECURE_KEYS.GOOGLE_ACCOUNT_EMAIL)).toBe('a@b.c');
      expect(db.getFirstSync('SELECT COUNT(*) AS c FROM settings')).toEqual({ c: 0 });
    });

    it('returns null when nothing is stored', async () => {
      expect(await settingsService.getGoogleAccountEmail()).toBeNull();
      expect(await settingsService.getGoogleAccountName()).toBeNull();
    });

    it('clearGoogleAccountProfile removes both', async () => {
      await settingsService.setGoogleAccountEmail('a@b.c');
      await settingsService.setGoogleAccountName('Ann');
      await settingsService.clearGoogleAccountProfile();
      expect(await settingsService.getGoogleAccountEmail()).toBeNull();
      expect(await settingsService.getGoogleAccountName()).toBeNull();
    });
  });

  describe('sync owner key', () => {
    it('is null until generated', () => {
      expect(settingsService.getSyncOwnerKey()).toBeNull();
    });

    it('is generated once, stored, and then reused', () => {
      const first = settingsService.ensureSyncOwnerKey();
      const second = settingsService.ensureSyncOwnerKey();
      expect(first).toBe('uuid-1');
      expect(second).toBe(first);
      expect(settingsService.getSyncOwnerKey()).toBe(first);
    });

    it('is a new key after the data is cleared (GOTCHAS: no recovery path)', () => {
      const first = settingsService.ensureSyncOwnerKey();
      db.execSync('DELETE FROM settings');
      expect(settingsService.ensureSyncOwnerKey()).not.toBe(first);
    });
  });
});
