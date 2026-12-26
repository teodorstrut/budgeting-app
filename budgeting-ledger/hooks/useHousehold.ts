import { useSyncExternalStore } from 'react';
import { householdRepository, type Household } from '../database/repositories/householdRepository';
import { householdMemberRepository, type HouseholdMember } from '../database/repositories/householdMemberRepository';
import { householdChanges } from '../services/household/changes';
import { setupProgress, type SetupProgress } from '../services/household/setupProgress';
import { unfinishedAction, type UnfinishedAction } from '../services/household/unfinished';

export interface HouseholdOnPhone {
  /** Null: this phone is in no household. */
  household: Household | null;
  /** Null: nothing was started, or it is finished. */
  setup: SetupProgress | null;
  /** Everybody, also people who left. */
  members: HouseholdMember[];
  unfinished: UnfinishedAction | null;
  /** People waiting for the owner's answer. */
  requests: number;
}

let readAt = -1;
let last: HouseholdOnPhone;

// React asks often and wants the same object until something changed.
const read = (): HouseholdOnPhone => {
  if (readAt !== householdChanges.version()) {
    last = {
      household: householdRepository.get(),
      setup: setupProgress.get(),
      members: householdMemberRepository.getAll(),
      unfinished: unfinishedAction.get(),
      requests: householdChanges.requests(),
    };
    readAt = householdChanges.version();
  }
  return last;
};

/** What this phone knows about its household. The screen draws again when that changes. */
export const useHousehold = (): HouseholdOnPhone => useSyncExternalStore(householdChanges.subscribe, read, read);
