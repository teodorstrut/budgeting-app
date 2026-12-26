import db from '@/database/connection';
import { settingsService } from '@/services/settingsService';
import { SETTING_KEYS } from '@/constants/settings';
import { freshDb } from '@/tests/support/db';
import { setSetting } from '@/tests/support/factories';

describe('settingsService', () => {
  beforeEach(() => {
    freshDb({ seed: false });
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
});
