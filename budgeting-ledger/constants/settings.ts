// Setting keys used across the app
export const SETTING_KEYS = {
  MONTH_START_DAY: 'monthStartDay',
  THEME: 'theme',
  /** An unfinished setup or request to join (services/household/setupProgress.ts). */
  HOUSEHOLD_SETUP: 'householdSetup',
  /** A long household action that stopped halfway (services/household/unfinished.ts). */
  HOUSEHOLD_UNFINISHED: 'householdUnfinished',
  /** Somebody else ended the sharing on this phone, and the person has not seen it yet. */
  HOUSEHOLD_NEWS: 'householdNews',
} as const;
