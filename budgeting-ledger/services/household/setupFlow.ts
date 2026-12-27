import { settingsService } from '../settingsService';
import type { HouseholdConnection } from './connection';
import type { HouseholdActions } from './householdActions';
import { askToJoin } from './joinFlow';
import { isRightKey, keysFromWords, makeKeyCheck, makeWords } from './keys';
import { householdSecrets } from './secrets';
import { currentProject, openConnection, saveHousehold, signedInPerson } from './session';
import { setupProgress } from './setupProgress';
import type { SyncTransport } from './syncTransport';

export interface Account {
  name: string;
  email: string;
  password: string;
}

/** Signed in with a confirmed address: on to the step that this person needs. */
const goOn = async (connection: HouseholdConnection): Promise<void> => {
  const mine = await connection.cloud().getMyMembership();
  // The owner of a household that exists already, on a new phone or after deleting the app.
  if (mine?.role === 'owner' && mine.status === 'active') setupProgress.update({ step: 'words' });
  else if (setupProgress.get()?.as === 'owner') setupProgress.update({ step: 'key' });
  else await askToJoin();
};

export const createAccount = async ({ name, email, password }: Account): Promise<void> => {
  const connection = await openConnection();
  setupProgress.update({ name, email });
  await connection.signUp(email, password);
  setupProgress.update({ step: 'verify' });
};

/** With an account that exists: from an earlier try, or of somebody who joins again. */
export const signIn = async ({ name, email, password }: Account): Promise<void> => {
  const connection = await openConnection();
  setupProgress.update({ name, email });
  await connection.signIn(email, password);
  if (signedInPerson(connection).emailVerified) await goOn(connection);
  else setupProgress.update({ step: 'verify' });
};

/** After the click on the link in the email. False: not clicked yet. */
export const confirmEmail = async (): Promise<boolean> => {
  const connection = await openConnection();
  if (!(await connection.isEmailConfirmed())) return false;
  await goOn(connection);
  return true;
};

export const sendEmailAgain = async (): Promise<void> => (await openConnection()).sendConfirmationEmail();

export const sendPasswordReset = async (email: string): Promise<void> => (await openConnection()).sendPasswordReset(email);

/** Whether the cloud knows this key already. The answer to creating or resetting may have been lost on the way. */
export const isKeyInCloud = async (cloud: SyncTransport & HouseholdActions, householdKey: string): Promise<boolean> => {
  try {
    return isRightKey(householdKey, (await cloud.getHousehold()).keyCheck);
  } catch (error) {
    // Refused: there is no household yet, or it is somebody else's.
    if ((error as { reason?: string }).reason === 'refused') return false;
    throw error;
  }
};

/**
 * Creates the household and gives the six words to show. Every part can be repeated: the words are on the phone
 * before the cloud hears of them, so a second call finds the same ones.
 */
export const createHousehold = async (): Promise<string> => {
  const connection = await openConnection();
  const person = signedInPerson(connection);
  const cloud = connection.cloud();
  const words = (await householdSecrets.get('words')) ?? makeWords();
  await householdSecrets.set('words', words);
  const { householdKey, owner } = await keysFromWords(words, currentProject().projectId);
  if (!(await isKeyInCloud(cloud, householdKey))) {
    await cloud.createHousehold({
      displayName: setupProgress.get()?.name ?? '',
      monthStartDay: settingsService.getMonthStartDay(),
      keyCheck: makeKeyCheck(householdKey),
      ownerPublicKey: owner.publicKey,
    });
  }
  const [household, members] = [await cloud.getHousehold(), await cloud.getMembers()];
  await householdSecrets.set('key', householdKey);
  saveHousehold({ household, members, person });
  return words;
};

/** Forgets the project on this phone. Nothing in Firebase changes. */
export const startOver = async (): Promise<void> => {
  // Without the internet, or with wrong settings, there is nothing to sign out from.
  await openConnection().then((connection) => connection.signOut()).catch(() => {});
  await householdSecrets.clear();
  setupProgress.clear();
};
