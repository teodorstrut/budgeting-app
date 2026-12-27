import type { SignInFailure } from './signInError';
import type { TransportFailure } from './syncTransport';

export interface Problem {
  title: string;
  text: string;
  detail?: string;
}

const PROBLEMS: Record<SignInFailure | TransportFailure, Problem> = {
  offline: { title: "You're offline", text: 'This needs the internet. Try again when you are back online.' },
  'wrong-password': { title: 'Wrong email or password', text: 'Try again, or reset your password.' },
  'email-taken': { title: 'This email already has an account', text: 'Use "I already have an account" and sign in with it.' },
  'bad-email': { title: 'This is not an email address', text: 'Check it and try again.' },
  'weak-password': { title: 'The password is too short', text: 'Use at least 8 characters.' },
  'too-many-tries': { title: 'Too many tries', text: 'Wait a few minutes, then try again.' },
  'signed-out': { title: "You're signed out", text: 'Sign in again to go on.' },
  project: { title: "The Firebase project doesn't allow this", text: 'Email sign-in may be off, or the project was deleted.' },
  'no-invite': { title: 'You need the invite', text: 'The project settings alone are only enough for the owner. Ask the owner for the invite link.' },
  'other-account': { title: 'This is another account', text: 'This phone knows its household under a different account. Sign in with that one.' },
  refused: { title: 'The household refused this', text: 'Something may have changed in the meantime. Go back and look again.' },
  failed: { title: "That didn't work", text: 'Try again in a moment.' },
};

/** What to tell the person. The original text helps only when nobody knows the reason. */
export const problemMessage = (error: unknown): Problem => {
  const { reason, message } = error as { reason?: SignInFailure | TransportFailure; message: string };
  const known = reason && PROBLEMS[reason];
  return known && reason !== 'failed' ? known : { ...PROBLEMS.failed, detail: `Details: ${message}` };
};

export const MIN_PASSWORD = 8;

/** Checked before the internet is needed. Null: go ahead. */
export const accountProblem = ({ name, email, password }: { name?: string; email: string; password: string }): Problem | null => {
  if (name !== undefined && !name) return { title: 'Your name is missing', text: 'The others see it next to your transactions.' };
  if (!/^\S+@\S+\.\S+$/.test(email)) return PROBLEMS['bad-email'];
  return password.length < MIN_PASSWORD ? PROBLEMS['weak-password'] : null;
};
