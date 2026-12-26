import { webcrypto } from 'node:crypto';

/** For jest.mock('expo-crypto', ...): the phone's random generator, replaced with Node's. */
export const expoCryptoMock = () => ({
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => webcrypto.getRandomValues(bytes),
});

/**
 * For jest.mock('@noble/hashes/scrypt.js', ...) in tests of screens: the same calculation in one go instead of
 * in slices. In slices it goes on between two steps of a test, and React then warns about every change.
 */
export const scryptInOneGo = () => {
  const real = jest.requireActual<typeof import('@noble/hashes/scrypt.js')>('@noble/hashes/scrypt.js');
  return { ...real, scryptAsync: async (...args: Parameters<typeof real.scrypt>) => real.scrypt(...args) };
};
