import { resetAndReseed } from '../database/schema';
import { SETTING_KEYS } from '../constants/settings';
import { householdChanges } from './household/changes';
import { householdSecrets } from './household/secrets';
import { settingsService } from './settingsService';

export const resetService = {
  /**
   * "Reset all data": this phone's data, its link to a household, the household key and the sign-in.
   * Nothing in the household's cloud changes, and the person stays a member (docs/v2/PLAN.md 2.9).
   * The database goes first: without its key a phone would still show the household, but could not use it.
   */
  resetAllData: async (): Promise<void> => {
    resetAndReseed();
    const { HOUSEHOLD_SETUP, HOUSEHOLD_UNFINISHED, HOUSEHOLD_NEWS } = SETTING_KEYS;
    [HOUSEHOLD_SETUP, HOUSEHOLD_UNFINISHED, HOUSEHOLD_NEWS].forEach(settingsService.deleteSetting);
    householdChanges.setRequests(0);
    await householdSecrets.clear();
  },
};
