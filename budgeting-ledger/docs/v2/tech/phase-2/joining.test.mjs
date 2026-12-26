// THROWAWAY: owner and member as two separate clients against the local emulators.
import test from 'node:test'; import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, sendEmailVerification, signInWithEmailAndPassword, signOut, deleteUser } from 'firebase/auth';
import { initializeFirestore, doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore/lite';
import { x25519 } from '@noble/curves/ed25519.js'; import { gcm } from '@noble/ciphers/aes.js';
import { hkdf } from '@noble/hashes/hkdf.js'; import { sha256 } from '@noble/hashes/sha2.js'; import { randomBytes } from '@noble/hashes/utils.js';
const P = 'demo-household', enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u) => Buffer.from(u).toString('base64'), un = (s) => new Uint8Array(Buffer.from(s, 'base64'));
const settings = { apiKey: 'typed-in-by-the-owner', projectId: P, authDomain: P + '.firebaseapp.com' }; // arrives at runtime
const client = (name) => { const app = initializeApp(settings, name); const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  return { auth, db: initializeFirestore(app, { host: '127.0.0.1:8080', ssl: false }) }; };
const seal = (key, text) => { const n = randomBytes(12); return b64(Buffer.concat([n, gcm(key, n).encrypt(enc.encode(text))])); };
const open = (key, s) => { const b = un(s); return dec.decode(gcm(key, b.subarray(0, 12)).decrypt(b.subarray(12))); };
const shared = (mySecret, theirPublic) => hkdf(sha256, x25519.getSharedSecret(mySecret, theirPublic), undefined, enc.encode('household-key-v1'), 32);
const denied = (p) => assert.rejects(p, (e) => e.code === 'permission-denied');

test('owner creates, member joins, key travels, data is readable only with the key', async () => {
  const owner = client('owner'), member = client('member'), stranger = client('stranger');
  const pw = 'made-up-' + b64(randomBytes(6)), at = Date.now();
  const o = (await createUserWithEmailAndPassword(owner.auth, `owner${at}@example.com`, pw)).user;
  const oKeys = x25519.keygen(), householdKey = randomBytes(32);
  await setDoc(doc(owner.db, 'household/settings'), { ownerUid: o.uid, ownerPublicKey: b64(oKeys.publicKey), keyCheck: seal(householdKey, 'ok') });
  await setDoc(doc(owner.db, 'members', o.uid), { role: 'owner', status: 'active' });

  const m = (await createUserWithEmailAndPassword(member.auth, `member${at}@example.com`, pw)).user;
  const mKeys = x25519.keygen(), req = { displayName: 'Alice', publicKey: b64(mKeys.publicKey) };
  await denied(setDoc(doc(member.db, 'join_requests', m.uid), req));            // email not verified yet
  await sendEmailVerification(m);
  const { oobCodes } = await (await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${P}/oobCodes`)).json();
  await fetch(oobCodes.findLast((c) => c.email === m.email).oobLink);          // "clicks" the link
  await denied(setDoc(doc(member.db, 'join_requests', m.uid), req));            // old token still says unverified
  await m.reload(); await m.getIdToken(true);
  await setDoc(doc(member.db, 'join_requests', m.uid), req);
  await denied(getDoc(doc(member.db, 'household/settings')));                     // not approved yet

  const asked = (await getDoc(doc(owner.db, 'join_requests', m.uid))).data();
  await setDoc(doc(owner.db, 'members', m.uid), { role: 'member', status: 'active', encryptedKey: seal(shared(oKeys.secretKey, un(asked.publicKey)), b64(householdKey)) });
  await setDoc(doc(owner.db, 'entries', o.uid, 'transactions', 't1'), { encryptedData: seal(householdKey, '{"amount":12.5}'), deleted: false });

  const mine = (await getDoc(doc(member.db, 'members', m.uid))).data();
  const got = un(open(shared(mKeys.secretKey, oKeys.publicKey /* from the invite */), mine.encryptedKey));
  assert.deepEqual(got, householdKey);
  assert.equal(open(got, (await getDoc(doc(member.db, 'household/settings'))).data().keyCheck), 'ok');
  const tx = (await getDocs(collection(member.db, 'entries', o.uid, 'transactions'))).docs[0].data();
  assert.equal(open(got, tx.encryptedData), '{"amount":12.5}');
  assert.throws(() => open(randomBytes(32), tx.encryptedData));                       // wrong key is noticed
  const swapped = seal(shared(x25519.keygen().secretKey, mKeys.publicKey), b64(randomBytes(32)));
  assert.throws(() => open(shared(mKeys.secretKey, oKeys.publicKey), swapped)); // a key from someone else is refused
  await denied(setDoc(doc(member.db, 'entries', o.uid, 'transactions', 't2'), { encryptedData: 'x' }));      // not my entries
  await denied(setDoc(doc(member.db, 'members', m.uid), { role: 'owner', status: 'active' })); // no self-promotion

  await createUserWithEmailAndPassword(stranger.auth, `stranger${at}@example.com`, pw);
  await denied(getDocs(collection(stranger.db, 'entries', o.uid, 'transactions')));
  await setDoc(doc(owner.db, 'members', m.uid), { role: 'member', status: 'removed' });
  await denied(getDocs(collection(member.db, 'entries', o.uid, 'transactions')));         // removed means locked out
  await signOut(member.auth); const again = await signInWithEmailAndPassword(member.auth, m.email, pw);
  await deleteUser(again.user);
  await assert.rejects(signInWithEmailAndPassword(member.auth, m.email, pw));
  // Finding to fix in the real rules: can a second person take over the household document?
  await assert.rejects(setDoc(doc(stranger.db, 'household/settings'), { ownerUid: stranger.auth.currentUser.uid }));
});
