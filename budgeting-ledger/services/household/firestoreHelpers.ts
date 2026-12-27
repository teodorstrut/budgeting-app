import { doc, getDoc, setLogLevel, Timestamp, type DocumentData, type Firestore } from 'firebase/firestore/lite';
import { TransportError } from './syncTransport';

// Firebase would write every refused request, with the project's key and ids, to the log of the phone.
setLogLevel('silent');

/** All nine digits after the second. `Timestamp.toDate()` would cut them to three. */
export const toText = ({ seconds, nanoseconds }: Timestamp): string =>
  `${new Date(seconds * 1000).toISOString().slice(0, 19)}.${String(nanoseconds).padStart(9, '0')}Z`;

export const fromText = (time: string): Timestamp =>
  new Timestamp(Date.parse(`${time.slice(0, 19)}Z`) / 1000, Number(time.slice(20, 29)));

export const optionalText = (time: Timestamp | undefined): string | null => (time ? toText(time) : null);

const toTransportError = (error: unknown): Error => {
  if (error instanceof TransportError || error instanceof RangeError) return error;
  const { code, message } = error as { code?: string; message: string };
  // The sign-in is renewed on the way, and that can fail as well.
  if (code === 'auth/network-request-failed') return new TransportError('offline', message);
  if (code === 'permission-denied' || code === 'unauthenticated' || code?.startsWith('auth/')) return new TransportError('refused', message);
  // Without a connection Firestore lite says "unknown", with the text of the failed request (Phase 2).
  const noConnection = code === 'unavailable' || /fetch failed|failed to fetch|network request failed/i.test(message);
  return new TransportError(noConnection ? 'offline' : 'failed', message);
};

/** Runs `work` and turns every failure of Firebase into a TransportError. */
export const attempt = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw toTransportError(error);
  }
};

/** One document that has to be there. */
export const readOne = async (db: Firestore, ...path: [string, string]): Promise<DocumentData> => {
  const data = (await getDoc(doc(db, ...path))).data();
  if (!data) throw new TransportError('failed', `${path.join('/')} is missing`);
  return data;
};
