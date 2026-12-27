import { SETTING_KEYS } from '../../constants/settings';
import { settingsService } from '../settingsService';
import { householdChanges } from './changes';
import type { ProjectSettings } from './projectSettings';

/**
 * Where somebody is on the way into a household. Owner: before, connect, account, verify, key, invite.
 * Member: account, verify, waiting. `words`: the owner on a new phone, who has to type the six words.
 */
export type SetupStep = 'before' | 'connect' | 'account' | 'verify' | 'key' | 'invite' | 'waiting' | 'words';

/** Kept until the household works on this phone, so the person can stop at any time. Never the password. */
export interface SetupProgress {
  as: 'owner' | 'member';
  step: SetupStep;
  project?: ProjectSettings;
  /** From the invite. */
  ownerPublicKey?: string;
  name?: string;
  email?: string;
  /** The twelve digits, while waiting. */
  checkCode?: string;
}

const write = (progress: SetupProgress): void => {
  settingsService.setSetting(SETTING_KEYS.HOUSEHOLD_SETUP, JSON.stringify(progress));
  householdChanges.notify();
};

export const setupProgress = {
  get: (): SetupProgress | null => {
    const stored = settingsService.getSetting(SETTING_KEYS.HOUSEHOLD_SETUP);
    return stored && JSON.parse(stored);
  },
  /** Replaces what was there. */
  start: write,
  /** Does nothing if nothing was started. */
  update: (patch: Partial<SetupProgress>): void => {
    const progress = setupProgress.get();
    if (progress) write({ ...progress, ...patch });
  },
  clear: (): void => {
    settingsService.deleteSetting(SETTING_KEYS.HOUSEHOLD_SETUP);
    householdChanges.notify();
  },
};
