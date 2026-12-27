/** What the setup check makes of Firebase's answers. The answers are those of a real project (docs/v2/tech/phase-2-spike.md 3.4). */
import { deleteApp } from 'firebase/app';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { getDoc } from 'firebase/firestore/lite';
import { checkProject, isReady } from '@/services/household/setupCheck';

jest.mock('firebase/app', () => ({ initializeApp: jest.fn(() => 'app'), deleteApp: jest.fn(async () => {}) }));
jest.mock('firebase/auth', () => ({ initializeAuth: jest.fn(), signInWithEmailAndPassword: jest.fn() }));
jest.mock('firebase/firestore/lite', () => ({
  setLogLevel: jest.fn(), getFirestore: jest.fn(), Timestamp: class {}, getDoc: jest.fn(),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
}));

const PROJECT = { projectId: 'my-budget', apiKey: 'key', appId: '1:1:web:a' };
const failure = (code: string, message = 'text') => Object.assign(new Error(message), { code });
const REFUSED = failure('permission-denied', 'Missing or insufficient permissions.');
const NO_DATABASE = failure('permission-denied', 'Permission denied on the service.');

/** What reading the two names gives: a failure, or null for "can be read". */
let answers: (name: string) => Error | null;
beforeEach(() => {
  jest.mocked(signInWithEmailAndPassword).mockReset().mockRejectedValue(failure('auth/invalid-credential'));
  jest.mocked(getDoc).mockReset().mockImplementation((async (path: string) => {
    const error = answers(path);
    if (error) throw error;
    return {};
  }) as never);
  answers = (path) => (path === 'setup/rules-v1' ? null : REFUSED);
  jest.useFakeTimers({ advanceTimers: 100 });
});

it('a finished project is ready, after several good answers in a row', async () => {
  const check = await checkProject(PROJECT);
  expect(check).toEqual({ project: 'ok', signIn: 'ok', database: 'ok', rules: 'ok' });
  expect(isReady(check)).toBe(true);
  expect(getDoc).toHaveBeenCalledTimes(6);
  expect(deleteApp).toHaveBeenCalledWith('app');
});

it('one old answer among the good ones means "not yet"', async () => {
  let asked = 0;
  answers = (path) => (path === 'setup/rules-v1' && ++asked !== 2 ? null : REFUSED);
  expect(await checkProject(PROJECT)).toMatchObject({ rules: 'missing' });
});

it.each([
  ['auth/api-key-not-valid.-please-pass-a-valid-api-key.', { project: 'wrong-key', signIn: 'unknown', database: 'unknown', rules: 'unknown' }],
  ['auth/configuration-not-found', { project: 'ok', signIn: 'off', database: 'ok', rules: 'ok' }],
  ['auth/operation-not-allowed', { project: 'ok', signIn: 'off', database: 'ok', rules: 'ok' }],
  ['auth/too-many-requests', { project: 'ok', signIn: 'ok', database: 'ok', rules: 'ok' }],
])('sign-in answers %s', async (code, expected) => {
  jest.mocked(signInWithEmailAndPassword).mockRejectedValue(failure(code));
  expect(await checkProject(PROJECT)).toEqual(expected);
});

it.each<[string, Error | null, Error | null, object]>([
  ['no database, or a wrong project id', NO_DATABASE, NO_DATABASE, { database: 'missing', rules: 'unknown' }],
  ['rules not published', REFUSED, REFUSED, { database: 'ok', rules: 'missing' }],
  ['open to everybody', null, null, { database: 'ok', rules: 'open' }],
])('%s', async (_, marker, other, expected) => {
  answers = (path) => (path === 'setup/rules-v1' ? marker : other);
  const check = await checkProject(PROJECT);
  expect(check).toMatchObject({ project: 'ok', signIn: 'ok', ...expected });
  expect(isReady(check)).toBe(false);
});

it('without the internet it says so instead of blaming the project', async () => {
  jest.mocked(signInWithEmailAndPassword).mockRejectedValue(failure('auth/network-request-failed'));
  await expect(checkProject(PROJECT)).rejects.toMatchObject({ reason: 'offline' });
  jest.mocked(signInWithEmailAndPassword).mockRejectedValue(failure('auth/invalid-credential'));
  answers = () => failure('unknown', 'fetch failed');
  await expect(checkProject(PROJECT)).rejects.toMatchObject({ reason: 'offline' });
  expect(deleteApp).toHaveBeenCalled();
});

it('an answer nobody knows is not taken for a good one', async () => {
  jest.mocked(signInWithEmailAndPassword).mockRejectedValue(failure('auth/internal-error'));
  await expect(checkProject(PROJECT)).rejects.toMatchObject({ reason: 'failed' });
});
