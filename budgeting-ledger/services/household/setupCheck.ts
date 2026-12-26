import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAuth, inMemoryPersistence, signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc, getFirestore } from 'firebase/firestore/lite';
import { attempt } from './firestoreHelpers';
import type { ProjectSettings } from './projectSettings';
import { toSignInFailure } from './signInError';
import { TransportError } from './syncTransport';

/**
 * What a household's Firebase project still needs (docs/v2/PLAN.md 2.12). `unknown` means that something
 * before it has to be fixed first.
 */
export interface ProjectCheck {
  /** The key. A wrong project id looks like a missing database. */
  project: 'ok' | 'wrong-key';
  signIn: 'ok' | 'off' | 'unknown';
  database: 'ok' | 'missing' | 'unknown';
  /** `open`: anybody can read and write, as in Firebase's test mode. */
  rules: 'ok' | 'missing' | 'open' | 'unknown';
}

export const isReady = (check: ProjectCheck): boolean => Object.values(check).every((answer) => answer === 'ok');

/** Old and new rules answer in turns for some minutes after publishing, so one good answer proves nothing. */
const GOOD_ANSWERS = 3;
const PAUSE_MS = 700;

const checkSignIn = async (app: FirebaseApp): Promise<Pick<ProjectCheck, 'project' | 'signIn'>> => {
  try {
    // An account that cannot exist. "Wrong email or password" is the right answer.
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    await signInWithEmailAndPassword(auth, 'setup-check@example.com', 'not-a-real-account');
  } catch (error) {
    const failure = toSignInFailure(error);
    if (failure.reason === 'offline') throw new TransportError('offline', failure.message);
    if (failure.reason === 'project') {
      return /api.key/i.test((error as { code: string }).code) ? { project: 'wrong-key', signIn: 'unknown' } : { project: 'ok', signIn: 'off' };
    }
    if (failure.reason !== 'wrong-password' && failure.reason !== 'too-many-tries') throw new TransportError('failed', failure.message);
  }
  return { project: 'ok', signIn: 'ok' };
};

type DatabaseAnswer = Pick<ProjectCheck, 'database' | 'rules'>;

const askDatabase = async (app: FirebaseApp): Promise<DatabaseAnswer> => {
  const db = getFirestore(app);
  /** "refused", or the reason that the text of the refusal gives. */
  const read = async (name: string): Promise<'read' | 'refused' | 'no-database'> => {
    try {
      await attempt(() => getDoc(doc(db, 'setup', name)));
      return 'read';
    } catch (error) {
      const { reason, message } = error as TransportError;
      if (reason === 'offline') throw error;
      if (reason === 'refused' && !/on the service/i.test(message)) return 'refused';
      return 'no-database';
    }
  };
  // Our rules let anybody read the first name and nobody the second.
  const [marker, other] = [await read('rules-v1'), await read('must-fail')];
  if (other === 'read') return { database: 'ok', rules: 'open' };
  if (marker === 'read') return { database: 'ok', rules: 'ok' };
  return marker === 'no-database' ? { database: 'missing', rules: 'unknown' } : { database: 'ok', rules: 'missing' };
};

/**
 * Looks at the project once. Right after publishing, the rules can still be reported as missing, so the
 * screen repeats this. Throws a TransportError, `offline` without a connection.
 */
export const checkProject = async (project: ProjectSettings): Promise<ProjectCheck> => {
  // Its own connection, so that it never touches the sign-in of the household.
  const app = initializeApp(project, `setup-check-${Date.now()}-${Math.random()}`);
  try {
    const signIn = await checkSignIn(app);
    if (signIn.project !== 'ok') return { ...signIn, database: 'unknown', rules: 'unknown' };
    let answer = await askDatabase(app);
    for (let good = 1; answer.rules === 'ok' && good < GOOD_ANSWERS; good++) {
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      answer = await askDatabase(app);
    }
    return { ...signIn, ...answer };
  } finally {
    await deleteApp(app);
  }
};
