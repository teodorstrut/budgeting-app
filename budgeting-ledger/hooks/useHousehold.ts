import { useSyncExternalStore } from 'react';
import { householdRepository, type Household } from '../database/repositories/householdRepository';
import { householdChanges } from '../services/household/changes';
import { setupProgress, type SetupProgress } from '../services/household/setupProgress';

export interface HouseholdOnPhone {
  /** Null: this phone is in no household. */
  household: Household | null;
  /** Null: nothing was started, or it is finished. */
  setup: SetupProgress | null;
}

let readAt = -1;
let last: HouseholdOnPhone;

// React asks often and wants the same object until something changed.
const read = (): HouseholdOnPhone => {
  if (readAt !== householdChanges.version()) {
    last = { household: householdRepository.get(), setup: setupProgress.get() };
    readAt = householdChanges.version();
  }
  return last;
};

/** What this phone knows about its household. The screen draws again when that changes. */
export const useHousehold = (): HouseholdOnPhone => useSyncExternalStore(householdChanges.subscribe, read, read);
