import { SETTING_KEYS } from '../../constants/settings';
import { settingsService } from '../settingsService';
import { householdChanges } from './changes';

/**
 * A long action that has started and is not over yet. Every part of it can be repeated, so after a broken
 * connection or a closed app it is simply run again (docs/v2/tech/phase-4-membership.md 3.6 and 5).
 */
export type UnfinishedAction =
  | { action: 'reset'; /** The number of the key that is being replaced. */ fromVersion: number }
  | { action: 'end' }
  | { action: 'delete-account' }
  | { action: 'delete-transactions'; uid: string };

export const unfinishedAction = {
  get: (): UnfinishedAction | null => {
    const stored = settingsService.getSetting(SETTING_KEYS.HOUSEHOLD_UNFINISHED);
    return stored && JSON.parse(stored);
  },
  set: (action: UnfinishedAction): void => {
    settingsService.setSetting(SETTING_KEYS.HOUSEHOLD_UNFINISHED, JSON.stringify(action));
    householdChanges.notify();
  },
  clear: (): void => {
    settingsService.deleteSetting(SETTING_KEYS.HOUSEHOLD_UNFINISHED);
    householdChanges.notify();
  },
};
