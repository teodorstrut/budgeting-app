import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword, deleteUser, EmailAuthProvider, getIdToken, getReactNativePersistence, initializeAuth,
  reauthenticateWithCredential, reload, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut,
  type Auth, type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore/lite';
import { createFirestoreActions } from './firestoreActions';
import { createFirestoreTransport } from './firestoreTransport';
import type { HouseholdActions } from './householdActions';
import type { ProjectSettings } from './projectSettings';
import { sessionStorage } from './sessionStorage';
import { SignInError, toSignInFailure } from './signInError';
import type { SyncTransport } from './syncTransport';

export interface SignedInPerson {
  uid: string;
  email: string;
  emailVerified: boolean;
}

/** One household's Firebase project: who is signed in there, and its database. Failures are SignInErrors. */
export interface HouseholdConnection {
  /** Null: nobody is signed in on this phone. Known without the internet. */
  person(): SignedInPerson | null;
  /** Creates the account, signs in and sends the email to confirm the address. */
  signUp(email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  sendConfirmationEmail(): Promise<void>;
  /**
   * After the click on the link in that email. It also renews the sign-in: with the old one, the security
   * rules would go on treating the address as not confirmed.
   */
  isEmailConfirmed(): Promise<boolean>;
  sendPasswordReset(email: string): Promise<void>;
  /** Firebase deletes an account only shortly after the password was entered. */
  confirmPassword(password: string): Promise<void>;
  deleteAccount(): Promise<void>;
  /** The database, for the person who is signed in. Without one, SignInError `signed-out`. */
  cloud(): SyncTransport & HouseholdActions;
}

const attempt = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw toSignInFailure(error);
  }
};

const create = (app: FirebaseApp, auth: Auth): HouseholdConnection => {
  const user = (): User => {
    if (!auth.currentUser) throw new SignInError('signed-out', 'nobody is signed in');
    return auth.currentUser;
  };
  return {
    person: () => {
      const me = auth.currentUser;
      return me && { uid: me.uid, email: me.email as string, emailVerified: me.emailVerified };
    },
    signUp: (email, password) =>
      attempt(async () => {
        const created = await createUserWithEmailAndPassword(auth, email, password);
        // The account exists now. If only the email fails, "Send the email again" is one tap away.
        await sendEmailVerification(created.user).catch(() => {});
      }),
    signIn: (email, password) => attempt(async () => void (await signInWithEmailAndPassword(auth, email, password))),
    signOut: () => attempt(() => signOut(auth)),
    sendConfirmationEmail: () => attempt(async () => sendEmailVerification(user())),
    isEmailConfirmed: () =>
      attempt(async () => {
        await reload(user());
        if (!user().emailVerified) return false;
        await getIdToken(user(), true);
        return true;
      }),
    sendPasswordReset: (email) => attempt(() => sendPasswordResetEmail(auth, email)),
    confirmPassword: (password) =>
      attempt(async () => {
        await reauthenticateWithCredential(user(), EmailAuthProvider.credential(user().email as string, password));
      }),
    deleteAccount: () => attempt(async () => deleteUser(user())),
    cloud: () => {
      const { uid, email } = user();
      const db = getFirestore(app);
      return { ...createFirestoreTransport(db, uid), ...createFirestoreActions(db, { uid, email: email as string }) };
    },
  };
};

let open: { key: string; app: FirebaseApp; connection: Promise<HouseholdConnection> } | null = null;

/**
 * Opens the household's project, and knows afterwards who is signed in. Calling it again for the same project
 * gives the same connection. This file loads Firebase, so a screen must only reach it with `import()`.
 */
export const connect = async (project: ProjectSettings): Promise<HouseholdConnection> => {
  const key = JSON.stringify([project.projectId, project.apiKey, project.appId]);
  if (open?.key === key) return open.connection;
  const previous = open?.app;
  const app = initializeApp({ ...project, authDomain: `${project.projectId}.firebaseapp.com` }, `household-${key}`);
  const connection = (async () => {
    if (previous) await deleteApp(previous);
    const auth = initializeAuth(app, { persistence: getReactNativePersistence(sessionStorage) });
    await auth.authStateReady();
    return create(app, auth);
  })();
  open = { key, app, connection };
  return connection;
};
