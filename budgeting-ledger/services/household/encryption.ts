import { gcm } from '@noble/ciphers/aes.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import * as ExpoCrypto from 'expo-crypto';

/**
 * Encrypting text for the household cloud: AES-GCM, with a new random number each time. The place (the path
 * of the document) is part of the check, so a text copied to another document does not open.
 *
 * Encrypted text: "<format number>.<base64 of the random number and the encrypted bytes>".
 */
const FORMAT = 1;
const NONCE_BYTES = 12;

/** The text was written by a newer version of the app. Everything else that does not open is damage. */
export class NewerFormatError extends Error {}

export const randomBytes = (count: number): Uint8Array => ExpoCrypto.getRandomValues(new Uint8Array(count));

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

export const encryptText = (key: Uint8Array, place: string, text: string): string => {
  const nonce = randomBytes(NONCE_BYTES);
  const encrypted = gcm(key, nonce, utf8ToBytes(place)).encrypt(utf8ToBytes(text));
  const all = new Uint8Array(NONCE_BYTES + encrypted.length);
  all.set(nonce);
  all.set(encrypted, NONCE_BYTES);
  return `${FORMAT}.${toBase64(all)}`;
};

/** Throws NewerFormatError, or another error if the key or place is wrong or the text is damaged. */
export const decryptText = (key: Uint8Array, place: string, text: string): string => {
  const [, format, data] = /^(\d{1,9})\.([\s\S]*)$/.exec(text) ?? [];
  if (Number(format) > FORMAT) throw new NewerFormatError(`encrypted format ${format}`);
  if (Number(format) !== FORMAT) throw new Error('This is not an encrypted text.');
  const all = fromBase64(data);
  const opened = gcm(key, all.subarray(0, NONCE_BYTES), utf8ToBytes(place)).decrypt(all.subarray(NONCE_BYTES));
  return new TextDecoder().decode(opened);
};
