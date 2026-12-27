import { householdMemberRepository, type HouseholdMember } from '../../database/repositories/householdMemberRepository';
import { householdRepository, type Household, type HouseholdRole } from '../../database/repositories/householdRepository';
import { inTransaction } from '../../database/transaction';
import { SETTING_KEYS } from '../../constants/settings';
import { settingsService } from '../settingsService';
import { householdChanges } from './changes';
import { connect, type HouseholdConnection, type SignedInPerson } from './connection';
import type { ProjectSettings } from './projectSettings';
import { householdSecrets } from './secrets';
import { setupProgress } from './setupProgress';
import { SignInError } from './signInError';
import type { CloudHousehold } from './syncTransport';

/** The project that is being set up or joined, or else the one of this phone's household. */
export const currentProject = (): ProjectSettings => {
  const found = setupProgress.get()?.project ?? householdRepository.get();
  if (!found) throw new SignInError('project', 'no project on this phone');
  return { projectId: found.projectId, apiKey: found.apiKey, appId: found.appId };
};

export const openConnection = async (): Promise<HouseholdConnection> => connect(currentProject());

export const signedInPerson = (connection: HouseholdConnection): SignedInPerson => {
  const person = connection.person();
  if (!person) throw new SignInError('signed-out', 'nobody is signed in');
  return person;
};

interface JoinedHousehold {
  household: CloudHousehold;
  members: HouseholdMember[];
  person: SignedInPerson;
}

/** From now on this phone is in the household. Links from an earlier one, or from before a key reset
 * (it changes the owner's public key), go. Those of a restored backup stay. */
export const saveHousehold = ({ household, members, person }: JoinedHousehold): void => {
  const project = currentProject();
  const me = members.find((member) => member.uid === person.uid);
  inTransaction(() => {
    const before = householdRepository.get();
    if (before && (before.projectId !== project.projectId || before.ownerPublicKey !== household.ownerPublicKey)) householdRepository.forget();
    householdRepository.save({
      ...project,
      ownerUid: household.ownerUid,
      ownerPublicKey: household.ownerPublicKey,
      myUid: person.uid,
      myEmail: person.email,
      myName: me?.displayName ?? null,
      myRole: (me?.role ?? 'member') as HouseholdRole,
      keyVersion: household.keyVersion,
      status: 'connected',
    });
    householdMemberRepository.replaceAll(members);
  });
  householdChanges.notify();
};

/**
 * Sharing ends on this phone: the person's own data stays as it is, now private, and everything of the
 * household goes (docs/v2/PLAN.md 2.7). What is left says which household it was and why it ended, and the
 * sign-in stays, so that the person can still delete their account.
 */
export const stopSharing = async (
  status: 'removed' | 'disconnected' | 'ended',
  { reason = null, unasked = false }: { reason?: 'key-reset' | null; unasked?: boolean } = {}
): Promise<void> => {
  const { projectId, apiKey, appId, myUid, myEmail, myName, myRole } = householdRepository.get() as Household;
  inTransaction(() => {
    householdRepository.forget();
    householdRepository.save({ projectId, apiKey, appId, myUid, myEmail, myName, myRole, status, lastError: reason });
    if (unasked) settingsService.setSetting(SETTING_KEYS.HOUSEHOLD_NEWS, status);
  });
  householdChanges.setRequests(0);
  for (const secret of ['key', 'words', 'joiningKey'] as const) await householdSecrets.delete(secret);
};

/** Nothing about a household stays on this phone, the sign-in included. Nothing in the cloud changes. */
export const forgetHousehold = async (): Promise<void> => {
  // Without the internet, or if the project is gone, there is nothing to sign out from.
  await openConnection().then((connection) => connection.signOut()).catch(() => {});
  inTransaction(() => {
    householdRepository.forget();
    const { HOUSEHOLD_SETUP, HOUSEHOLD_UNFINISHED, HOUSEHOLD_NEWS } = SETTING_KEYS;
    [HOUSEHOLD_SETUP, HOUSEHOLD_UNFINISHED, HOUSEHOLD_NEWS].forEach(settingsService.deleteSetting);
  });
  householdChanges.setRequests(0);
  await householdSecrets.clear();
};
