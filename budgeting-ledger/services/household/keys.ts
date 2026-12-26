import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { decryptText, encryptText, randomBytes } from './encryption';
import { WORD_LIST } from './wordList';

/**
 * The keys of a household. Reasons and calculations: docs/v2/tech/phase-2-spike.md, section 3.2.
 *
 * Every key is text (lower-case hex), so it can go into secure storage and into the cloud as it is.
 * Nothing here may change once a household exists: the same words must give the same keys for ever.
 */
const LABEL = 'budgeting-ledger/v1/';
const SLOW = { N: 2 ** 14, r: 8, p: 1, dkLen: 32 };
const WORD_COUNT = 6;

export interface KeyPair {
  secretKey: string;
  publicKey: string;
}

export interface OwnerKeys {
  householdKey: string;
  /** The invite carries the public half, so a new member can tell that the key came from the owner. */
  owner: KeyPair;
}

/** Written as a JSON list, so moving a character from one field to the next always changes the input. */
const fields = (...parts: string[]): Uint8Array => utf8ToBytes(JSON.stringify(parts));

const derive = (secret: Uint8Array, label: string): Uint8Array =>
  hkdf(sha256, secret, undefined, utf8ToBytes(LABEL + label), 32);

const keyPair = (secret: Uint8Array): KeyPair => ({
  secretKey: bytesToHex(secret),
  publicKey: bytesToHex(x25519.getPublicKey(secret)),
});

/** Six new words. Only the phone's random generator chooses them, never a person. */
export const makeWords = (): string => {
  // 16 random bits, and those above the last full round are thrown away: every word is equally likely.
  const limit = 65536 - (65536 % WORD_LIST.length);
  const words: string[] = [];
  while (words.length < WORD_COUNT) {
    const [high, low] = randomBytes(2);
    const number = high * 256 + low;
    if (number < limit) words.push(WORD_LIST[number % WORD_LIST.length]);
  }
  return words.join(' ');
};

/** The same words however they were typed: capitals, extra spaces, line breaks, commas and full stops. */
const tidyWords = (words: string): string =>
  words.normalize('NFKC').trim().toLowerCase().split(/[\s,.]+/).filter(Boolean).join(' ');

/** Slow on purpose (seconds on a phone), in slices, so the screen keeps working. Progress goes from 0 to 1. */
export const keysFromWords = async (
  words: string,
  projectId: string,
  onProgress?: (done: number) => void
): Promise<OwnerKeys> => {
  const master = await scryptAsync(utf8ToBytes(tidyWords(words)), fields(`${LABEL}words`, projectId), { ...SLOW, onProgress });
  return { householdKey: bytesToHex(derive(master, 'household-key')), owner: keyPair(derive(master, 'owner-key-pair')) };
};

/** A new key pair for a phone that asks to join. */
export const makeKeyPair = (): KeyPair => keyPair(randomBytes(32));

/**
 * The twelve digits both phones show before the owner approves somebody. They differ if anything was
 * swapped on the way. Slow on purpose as well.
 */
export const checkCode = async (
  projectId: string,
  uid: string,
  ownerPublicKey: string,
  memberPublicKey: string
): Promise<string> => {
  const hash = await scryptAsync(
    fields(uid, ownerPublicKey.toLowerCase(), memberPublicKey.toLowerCase()),
    fields(`${LABEL}check-code`, projectId),
    SLOW
  );
  const digits = (BigInt(`0x${bytesToHex(hash.subarray(0, 16))}`) % BigInt(1e12)).toString().padStart(12, '0');
  return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`;
};

/** Both sides get the same key: the owner from their secret half, the member from theirs. */
const sharedKey = (mySecretKey: string, theirPublicKey: string): Uint8Array =>
  derive(x25519.getSharedSecret(hexToBytes(mySecretKey), hexToBytes(theirPublicKey)), 'key-for-member');

const memberPlace = (uid: string): string => `members/${uid}`;

/** The owner's phone: the household key, readable only by the phone that made `memberPublicKey`. */
export const encryptHouseholdKey = (
  householdKey: string,
  uid: string,
  ownerSecretKey: string,
  memberPublicKey: string
): string => encryptText(sharedKey(ownerSecretKey, memberPublicKey), memberPlace(uid), householdKey);

/** The new member's phone. Throws if the key did not come from the owner named in the invite. */
export const decryptHouseholdKey = (
  encryptedKey: string,
  uid: string,
  memberSecretKey: string,
  ownerPublicKey: string
): string => decryptText(sharedKey(memberSecretKey, ownerPublicKey), memberPlace(uid), encryptedKey);

const CHECK_PLACE = 'household/settings';
const CHECK_TEXT = 'ok';

/** Stored with the household, so that every phone can tell whether its key is the right one. */
export const makeKeyCheck = (householdKey: string): string =>
  encryptText(hexToBytes(householdKey), CHECK_PLACE, CHECK_TEXT);

export const isRightKey = (householdKey: string, keyCheck: string): boolean => {
  try {
    return decryptText(hexToBytes(householdKey), CHECK_PLACE, keyCheck) === CHECK_TEXT;
  } catch {
    return false;
  }
};
