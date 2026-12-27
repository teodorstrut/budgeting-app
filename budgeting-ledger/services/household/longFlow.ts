import { householdMemberRepository } from '../../database/repositories/householdMemberRepository';
import { isRightKey, keysFromWords, makeKeyCheck, makeWords } from './keys';
import { householdRepository } from '../../database/repositories/householdRepository';
import { householdSecrets } from './secrets';
import { currentProject, forgetHousehold, openConnection, saveHousehold, signedInPerson, stopSharing } from './session';
import { setupProgress } from './setupProgress';
import { unfinishedAction } from './unfinished';

/**
 * The actions that take several steps in the cloud. Each notes on the phone that it has started, and every step
 * can be repeated, so calling it again finishes it. The order matters: docs/v2/tech/phase-4-membership.md 5.
 */

/**
 * A new key: everybody is removed and everything shared is deleted. Afterwards the owner is at the step of the
 * setup that shows the new words, and then at the invite, because the old one does not fit any more.
 */
export const resetKey = async (): Promise<void> => {
  const connection = await openConnection();
  const person = signedInPerson(connection);
  const cloud = connection.cloud();
  const project = currentProject();
  // Asked first: without the internet the old words have to stay.
  const { keyVersion, keyCheck } = await cloud.getHousehold();
  const started = unfinishedAction.get();
  const fromVersion = started?.action === 'reset' ? started.fromVersion : keyVersion;
  unfinishedAction.set({ action: 'reset', fromVersion });

  // Once the cloud has the new number, the words on this phone are the new ones.
  const isInCloud = keyVersion > fromVersion;
  if (!isInCloud) await householdSecrets.set('words', makeWords());
  const words = (await householdSecrets.get('words')) as string;
  const { householdKey, owner } = await keysFromWords(words, project.projectId);
  if (isInCloud && !isRightKey(householdKey, keyCheck)) {
    // Another phone of the owner has reset it since, so this reset is void. The household screen asks for the words.
    unfinishedAction.clear();
    return;
  }
  if (!isInCloud) {
    await cloud.startKeyReset({ keyVersion: fromVersion + 1, keyCheck: makeKeyCheck(householdKey), ownerPublicKey: owner.publicKey });
  }
  await cloud.removeEverythingShared();

  const [household, members] = [await cloud.getHousehold(), await cloud.getMembers()];
  await householdSecrets.set('key', householdKey);
  saveHousehold({ household, members, person });
  const name = members.find((member) => member.uid === person.uid)?.displayName ?? undefined;
  setupProgress.start({ as: 'owner', step: 'key', project, name, email: person.email });
  unfinishedAction.clear();
};

export const endHousehold = async (): Promise<void> => {
  const cloud = (await openConnection()).cloud();
  const { endedAt } = await cloud.getHouseholdStatus();
  unfinishedAction.set({ action: 'end' });
  if (!endedAt) await cloud.markAsEnded();
  await cloud.removeEverythingShared();
  await stopSharing('ended');
  unfinishedAction.clear();
};

/**
 * The sign-in goes last, because nothing else can be deleted without it. Somebody whose sign-in ran out does not
 * need to join anything first: the password is asked for anyway.
 */
export const deleteAccount = async (password: string): Promise<void> => {
  const connection = await openConnection();
  const email = householdRepository.get()?.myEmail ?? setupProgress.get()?.email;
  if (connection.person() || !email) await connection.confirmPassword(password);
  else await connection.signIn(email, password);
  unfinishedAction.set({ action: 'delete-account' });
  await connection.cloud().deleteMyData();
  await connection.deleteAccount();
  await forgetHousehold();
};

export const deleteTransactionsOf = async (uid: string): Promise<void> => {
  const cloud = (await openConnection()).cloud();
  unfinishedAction.set({ action: 'delete-transactions', uid });
  await cloud.deleteTransactionsOf(uid);
  householdMemberRepository.replaceAll(await cloud.getMembers());
  unfinishedAction.clear();
};
