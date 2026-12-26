import { householdRepository, type Household } from '../../database/repositories/householdRepository';
import { householdChanges } from './changes';
import { askToJoin } from './joinFlow';
import { lookAtHousehold } from './lookFlow';
import { currentProject, openConnection, signedInPerson, stopSharing } from './session';
import { setupProgress, type SetupProgress } from './setupProgress';
import { SignInError } from './signInError';

/** This phone needs the household key: from the six words, or from the owner. */
const askForTheKey = async (name: string | null, isOwner: boolean): Promise<void> => {
  const { ownerPublicKey, myEmail } = householdRepository.get() as Household;
  const progress: SetupProgress = {
    as: 'member', step: 'words', project: currentProject(),
    ownerPublicKey: ownerPublicKey ?? undefined, name: name ?? undefined, email: myEmail ?? undefined,
  };
  if (isOwner) setupProgress.start(progress);
  else await askToJoin(progress);
};

/**
 * Signs in on a phone that already knows its household: after the sign-in ran out, or after a backup was
 * restored. In the second case the phone also needs the key.
 */
export const signInAgain = async (email: string, password: string): Promise<void> => {
  const row = householdRepository.get() as Household;
  const connection = await openConnection();
  await connection.signIn(email, password);
  const { uid } = signedInPerson(connection);
  // What is linked on this phone belongs to one account. With another one it would be shared twice.
  if (row.myUid && row.myUid !== uid) {
    await connection.signOut();
    throw new SignInError('other-account', 'this phone belongs to another account');
  }
  householdRepository.update({ myEmail: email, lastError: null });
  householdChanges.notify();
  if (row.status === 'connected') return void (await lookAtHousehold());

  const cloud = connection.cloud();
  if ((await cloud.getHouseholdStatus()).endedAt) return stopSharing('ended');
  const mine = await cloud.getMyMembership();
  // Only members may read the names. Everybody else asks to join under their email.
  const members = mine?.status === 'active' ? await cloud.getMembers() : [];
  await askForTheKey(members.find((member) => member.uid === uid)?.displayName ?? null, mine?.role === 'owner');
};

/** The key on this phone is missing or wrong. */
export const getTheKey = async (): Promise<void> => {
  const { myName, myRole } = householdRepository.get() as Household;
  await askForTheKey(myName, myRole === 'owner');
};
