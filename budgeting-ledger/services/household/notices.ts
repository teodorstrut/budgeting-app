import type { HouseholdOnPhone } from '../../hooks/useHousehold';

export interface HouseholdNotice {
  title: string;
  text: string;
  button: string;
}

const KEY_RESET: HouseholdNotice = {
  title: 'The household key was reset', text: 'Join again with a new invite, and the owner approves you. Your own transactions stay on this phone.', button: 'Join again',
};
const NEWS: Record<string, HouseholdNotice> = {
  removed: { title: 'You were removed from the household', text: 'Sharing has stopped on this phone.', button: 'See what changed' },
  ended: { title: 'The household has ended', text: 'The owner ended it. Your own transactions stay on this phone.', button: 'See what changed' },
};
const TROUBLE: Record<string, HouseholdNotice> = {
  'signed-out': { title: "You're signed out of your household", text: 'Sign in to go on sharing. Your budget on this phone is not affected.', button: 'Sign in' },
  key: { title: 'This phone needs the household key', text: "The key saved here doesn't open the shared data.", button: 'Get the key' },
  'not-found': { title: "The household can't be found", text: 'Its cloud project may have been deleted. Your own transactions stay on this phone.', button: 'See more' },
};
const UNFINISHED: HouseholdNotice = { title: 'Something in your household is not finished', text: 'It stopped halfway. Finish it when you have internet.', button: 'Finish' };
const RESTORED: HouseholdNotice = { title: 'Your backup knows your household', text: 'Sign in to share from this phone again.', button: 'Sign in' };

/** The one message about the household that needs the person, for the main screens. Null: everything is in order. */
export const householdNotice = ({ household, setup, unfinished, requests, news }: HouseholdOnPhone): HouseholdNotice | null => {
  if (unfinished) return UNFINISHED;
  if (!household || setup) return null;
  if (news) return household.lastError === 'key-reset' ? KEY_RESET : NEWS[household.status];
  if (household.status === 'restored') return RESTORED;
  if (household.status !== 'connected') return null;
  if (household.lastError) return TROUBLE[household.lastError] ?? null;
  if (requests === 0) return null;
  return {
    title: requests === 1 ? 'Somebody wants to join your household' : `${requests} people want to join your household`,
    text: 'They wait until you answer.',
    button: 'Answer',
  };
};
