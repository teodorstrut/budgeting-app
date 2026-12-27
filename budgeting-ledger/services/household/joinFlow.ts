import { checkCode, decryptHouseholdKey, isRightKey, keysFromWords, makeKeyPair, type KeyPair } from './keys';
import { householdSecrets } from './secrets';
import { currentProject, openConnection, saveHousehold, signedInPerson } from './session';
import { setupProgress, type SetupProgress } from './setupProgress';
import { SignInError } from './signInError';

/**
 * Asks the owner for the key of the household, with a new key pair for this phone. The progress changes only
 * once the cloud has the request, so a problem leaves the person on the screen that can show it.
 */
export const askToJoin = async (progress = setupProgress.get() as SetupProgress): Promise<void> => {
  const connection = await openConnection();
  const { uid, email } = signedInPerson(connection);
  const { ownerPublicKey, name } = progress;
  // Only the owner can go on with the project settings alone.
  if (!ownerPublicKey) throw new SignInError('no-invite', 'the owner key is missing');
  const pair = makeKeyPair();
  await householdSecrets.set('joiningKey', JSON.stringify(pair));
  await connection.cloud().askToJoin({ displayName: name ?? email, publicKey: pair.publicKey });
  const code = await checkCode(currentProject().projectId, uid, ownerPublicKey, pair.publicKey);
  setupProgress.start({ ...progress, step: 'waiting', email, checkCode: code });
};

/** `lost`: approved, but this phone cannot open the key it got, for example after an old invite. */
export type Approval = 'waiting' | 'joined' | 'declined' | 'ended' | 'lost';

export const checkApproval = async (): Promise<Approval> => {
  const connection = await openConnection();
  const person = signedInPerson(connection);
  const cloud = connection.cloud();
  if ((await cloud.getHouseholdStatus()).endedAt) return 'ended';
  if (await cloud.getMyRequest()) return 'waiting';
  const mine = await cloud.getMyMembership();
  if (mine?.status !== 'active') return 'declined';

  const household = await cloud.getHousehold();
  let householdKey: string;
  try {
    const pair = JSON.parse((await householdSecrets.get('joiningKey')) as string) as KeyPair;
    householdKey = decryptHouseholdKey(mine.encryptedKey as string, person.uid, pair.secretKey, setupProgress.get()!.ownerPublicKey as string);
  } catch {
    return 'lost';
  }
  if (!isRightKey(householdKey, household.keyCheck)) return 'lost';
  const members = await cloud.getMembers();
  await householdSecrets.set('key', householdKey);
  saveHousehold({ household, members, person });
  await householdSecrets.delete('joiningKey');
  setupProgress.clear();
  return 'joined';
};

/** The owner on a new phone. False: these are not the words of this household. */
export const unlockWithWords = async (words: string): Promise<boolean> => {
  const connection = await openConnection();
  const person = signedInPerson(connection);
  const cloud = connection.cloud();
  const household = await cloud.getHousehold();
  const { householdKey } = await keysFromWords(words, currentProject().projectId);
  if (!isRightKey(householdKey, household.keyCheck)) return false;
  const members = await cloud.getMembers();
  await householdSecrets.set('words', words);
  await householdSecrets.set('key', householdKey);
  saveHousehold({ household, members, person });
  setupProgress.clear();
  return true;
};

/** Back to the account step. The request stays, and signing in again replaces it. */
export const signOutWhileWaiting = async (): Promise<void> => {
  await (await openConnection()).signOut();
  setupProgress.update({ step: 'account', checkCode: undefined });
};
