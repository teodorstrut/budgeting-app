import { SETTING_KEYS } from '../../constants/settings';
import { settingsService } from '../settingsService';
import { householdChanges } from './changes';

/** Somebody else ended the sharing on this phone, and the person has not seen it yet. */
export const hasUnseenNews = (): boolean => settingsService.getSetting(SETTING_KEYS.HOUSEHOLD_NEWS) !== null;

export const markNewsAsSeen = (): void => {
  if (!hasUnseenNews()) return;
  settingsService.deleteSetting(SETTING_KEYS.HOUSEHOLD_NEWS);
  householdChanges.notify();
};
