import { gcm } from '@noble/ciphers/aes.js';
import * as ExpoCrypto from 'expo-crypto';
import { decryptText, encryptText, NewerFormatError, randomBytes } from '@/services/household/encryption';

jest.mock('expo-crypto', () => require('../../support/householdCrypto').expoCryptoMock());

const key = new Uint8Array(32).map((_, i) => i);
const TEXT = '{"note":"café 🍎 \\u0000"}';

it('opens what it encrypted, any text', () => {
  for (const text of ['', TEXT, 'x'.repeat(100_000)]) expect(decryptText(key, 'a/b', encryptText(key, 'a/b', text))).toBe(text);
});

it('uses a new random number each time, from the phone’s generator', () => {
  const random = jest.spyOn(ExpoCrypto, 'getRandomValues');
  const texts = Array.from({ length: 200 }, () => encryptText(key, 'p', TEXT));
  expect(new Set(texts.map((t) => atob(t.slice(2)).slice(0, 12))).size).toBe(200);
  expect(random).toHaveBeenCalledTimes(200);
  expect(randomBytes(5)).toHaveLength(5);
});

it('refuses a wrong key and a wrong place', () => {
  const text = encryptText(key, 'entries/ann/transactions/t1', TEXT);
  expect(() => decryptText(key.map((b) => b ^ 1), 'entries/ann/transactions/t1', text)).toThrow();
  expect(() => decryptText(key, 'entries/ann/transactions/t2', text)).toThrow();
  expect(() => decryptText(key, 'entries/bob/transactions/t1', text)).toThrow();
});

it('refuses a text with any single byte changed', () => {
  const bytes = Array.from(atob(encryptText(key, 'p', 'hello').slice(2)));
  bytes.forEach((_, i) => {
    const changed = bytes.map((c, j) => (i === j ? String.fromCharCode(c.charCodeAt(0) ^ 1) : c)).join('');
    expect(() => decryptText(key, 'p', `1.${btoa(changed)}`)).toThrow();
  });
});

it.each(['', '1', '1.', '1.AAAA', '1.not base64!', 'x.AAAA', '0.AAAA', '.AAAA', '-1.AAAA'])('refuses %j as damaged', (text) => {
  let error: unknown;
  try {
    decryptText(key, 'p', text);
  } catch (e) {
    error = e;
  }
  expect(error).toBeDefined();
  expect(error).not.toBeInstanceOf(NewerFormatError);
});

it('tells a newer format apart, whatever it looks like', () => {
  for (const text of ['2.', '2.AAAA', '17.something else\nentirely']) expect(() => decryptText(key, 'p', text)).toThrow(NewerFormatError);
});

it('is plain AES-GCM: a text made elsewhere opens', () => {
  const nonce = new Uint8Array(12).fill(7);
  const sealed = gcm(key, nonce, new TextEncoder().encode('p')).encrypt(new TextEncoder().encode('hi'));
  expect(decryptText(key, 'p', `1.${btoa(String.fromCharCode(...nonce, ...sealed))}`)).toBe('hi');
});
