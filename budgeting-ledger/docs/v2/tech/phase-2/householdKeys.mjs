// Candidate for step 2.4, shared by Node and the trial app. No secret ever leaves the phone except encrypted.
import { x25519 } from '@noble/curves/ed25519.js'; import { gcm } from '@noble/ciphers/aes.js'; import { hkdf } from '@noble/hashes/hkdf.js'; import { scrypt, scryptAsync } from '@noble/hashes/scrypt.js'; import { sha256 } from '@noble/hashes/sha2.js'; import { bytesToHex as hex, utf8ToBytes as utf } from '@noble/hashes/utils.js';
export const SLOW = { N: 2 ** 14, r: 8, p: 1, dkLen: 32 };
export const tidy = (words) => words.normalize('NFKC').trim().toLowerCase().split(/[\s,.]+/).filter(Boolean).join(' ');
// Fields are written as a JSON list, so moving a character from one field to the next always changes the input.
const input = (...f) => utf(JSON.stringify(f));
const split = (master) => { const part = (l) => hkdf(sha256, master, undefined, utf('budgeting-ledger/v1/' + l), 32); const ownerSecret = part('owner-key-pair'); return { householdKey: part('household-key'), ownerSecret, ownerPublic: x25519.getPublicKey(ownerSecret) }; };
const salt = (projectId) => input('budgeting-ledger/v1/words', projectId);
export const fromWords = (words, projectId, slow = SLOW) => split(scrypt(utf(tidy(words)), salt(projectId), slow));
export const fromWordsAsync = async (words, projectId, slow = SLOW, more = {}) => split(await scryptAsync(utf(tidy(words)), salt(projectId), { ...slow, ...more }));
export const checkCode = (projectId, uid, ownerPublic, memberPublic, slow = SLOW) => { const h = scrypt(input(uid, hex(ownerPublic), hex(memberPublic)), input('budgeting-ledger/v1/check-code', projectId), slow);
  return (BigInt('0x' + hex(h.subarray(0, 16))) % 10n ** 12n).toString().padStart(12, '0').replace(/(....)(?=.)/g, '$1 '); };
export const lock = (key, nonce, place, text) => gcm(key, nonce, utf(place)).encrypt(utf(text));
export const unlock = (key, nonce, place, data) => new TextDecoder().decode(gcm(key, nonce, utf(place)).decrypt(data));
