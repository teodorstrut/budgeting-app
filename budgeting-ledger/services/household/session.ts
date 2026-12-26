import { householdMemberRepository, type HouseholdMember } from '../../database/repositories/householdMemberRepository';
import { householdRepository, type HouseholdRole } from '../../database/repositories/householdRepository';
import { inTransaction } from '../../database/transaction';
import { householdChanges } from './changes';
import { connect, type HouseholdConnection, type SignedInPerson } from './connection';
import type { ProjectSettings } from './projectSettings';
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
