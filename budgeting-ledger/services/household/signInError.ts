/**
 * `wrong-password`: also when there is no such account, Firebase does not say which. `signed-out`: the sign-in
 * is no longer valid, for example because the password was changed on another phone. `project`: the settings
 * are wrong or email sign-in is off. `no-invite`: a member needs the invite, not only the project settings.
 * `other-account`: this phone's household belongs to somebody else's account.
 */
export type SignInFailure =
  | 'offline' | 'wrong-password' | 'email-taken' | 'bad-email' | 'weak-password' | 'too-many-tries' | 'signed-out' | 'project'
  | 'no-invite' | 'other-account' | 'failed';

export class SignInError extends Error {
  constructor(
    readonly reason: SignInFailure,
    message: string
  ) {
    super(message);
  }
}

const REASONS: Record<string, SignInFailure> = {
  'auth/network-request-failed': 'offline',
  'auth/invalid-credential': 'wrong-password',
  'auth/wrong-password': 'wrong-password',
  'auth/user-not-found': 'wrong-password',
  'auth/email-already-in-use': 'email-taken',
  'auth/invalid-email': 'bad-email',
  'auth/missing-email': 'bad-email',
  'auth/weak-password': 'weak-password',
  'auth/password-does-not-meet-requirements': 'weak-password',
  'auth/too-many-requests': 'too-many-tries',
  'auth/user-token-expired': 'signed-out',
  'auth/invalid-user-token': 'signed-out',
  'auth/user-disabled': 'signed-out',
  'auth/requires-recent-login': 'signed-out',
  'auth/operation-not-allowed': 'project',
  'auth/configuration-not-found': 'project',
  'auth/api-key-not-valid': 'project',
  'auth/invalid-api-key': 'project',
};

export const toSignInFailure = (error: unknown): SignInError => {
  if (error instanceof SignInError) return error;
  const { code = '', message } = error as { code?: string; message: string };
  // The code for a wrong key is a whole sentence: "auth/api-key-not-valid.-please-pass-a-valid-api-key."
  const known = REASONS[code.split('.')[0]];
  return new SignInError(known ?? 'failed', message);
};
