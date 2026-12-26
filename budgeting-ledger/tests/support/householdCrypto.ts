import { webcrypto } from 'node:crypto';

/** For jest.mock('expo-crypto', ...): the phone's random generator, replaced with Node's. */
export const expoCryptoMock = () => ({
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => webcrypto.getRandomValues(bytes),
});
