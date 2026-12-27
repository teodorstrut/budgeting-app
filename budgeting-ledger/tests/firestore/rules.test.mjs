// Run with `npm run test:firestore`. Every allowed and refused case of the household rules. Local Firestore emulator only, made-up people.
import fs from 'node:fs'; import test, { before, beforeEach, after, afterEach, describe } from 'node:test';
import { initializeTestEnvironment, assertSucceeds as ok, assertFails as no } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, writeBatch, serverTimestamp as now, deleteField as gone, Timestamp, query, where, setLogLevel } from 'firebase/firestore';
setLogLevel('silent');
if (process.env.BAIL) afterEach((c) => { if (c.passed === false || c.error) { console.log('KILLED BY ' + c.name); process.exit(1); } });
let env; const mail = (u) => `${u}@example.com`;
const as = (u, verified = true) => env.authenticatedContext(u, { email: mail(u), email_verified: verified }).firestore();
const nobody = () => env.unauthenticatedContext().firestore();
const ago = (days) => Timestamp.fromMillis(Date.now() - days * 864e5);
const HH = { ownerUid: 'owner', monthStartDay: 1, keyVersion: 1, keyCheck: 'check', ownerPublicKey: 'pub' };
const person = (u, role, status, more = {}) => ({ email: mail(u), displayName: u, role, status, updatedAt: ago(1), ...(role === 'owner' || status !== 'active' ? {} : { encryptedKey: 'sealed' }), ...more });
const ask = (u, more = {}) => ({ email: mail(u), displayName: u, publicKey: 'pk-' + u, createdAt: now(), ...more });
const approve = (u, more = {}) => ({ email: mail(u), displayName: u, role: 'member', status: 'active', encryptedKey: 'new-sealed', updatedAt: now(), ...more });
const tx = (more = {}) => ({ encryptedData: 'encrypted', deleted: false, updatedAt: now(), ...more });
const seed = (f) => env.withSecurityRulesDisabled(async (c) => { const b = writeBatch(c.firestore()); f((p, d) => b.set(doc(c.firestore(), p), d)); await b.commit(); });
const endIt = () => seed((put) => put('household/status', { keyVersion: 1, endedAt: ago(0) }));
const asked = (...us) => seed((put) => us.forEach((u) => put('join_requests/' + u, { ...ask(u), createdAt: ago(0) })));

before(async () => { env = await initializeTestEnvironment({ projectId: process.env.RULES_PROJECT || 'demo-rules', firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(process.env.RULES_FILE || new URL('../../firebase/firestore.rules', import.meta.url), 'utf8') } }); });
after(() => env?.cleanup());
const household = () => seed((put) => {
  put('household/settings', { ...HH, updatedAt: ago(1) }); put('household/status', { keyVersion: 1 });
  put('members/owner', person('owner', 'owner', 'active')); put('members/manager', person('manager', 'manager', 'active')); put('members/ann', person('ann', 'member', 'active')); put('members/bob', person('bob', 'member', 'active'));
  put('members/left', person('left', 'member', 'left')); put('members/removed', person('removed', 'manager', 'removed')); put('members/deleted', { role: 'member', status: 'deleted', updatedAt: ago(1) });
  put('categories/c1', { encryptedData: 'x', updatedAt: ago(1) });
  for (const u of ['owner', 'manager', 'ann', 'bob', 'left', 'removed', 'deleted']) put(`entries/${u}/transactions/t1`, { encryptedData: 'x', deleted: false, updatedAt: ago(200) });
  put('entries/ann/transactions/oldMark', { encryptedData: '', deleted: true, updatedAt: ago(91) }); put('entries/ann/transactions/newMark', { encryptedData: '', deleted: true, updatedAt: ago(80) });
});
const each = (list, name, f) => { for (const x of list) test(`${name}: ${typeof x === 'string' ? x : x[0]}`, () => f(...[].concat(x))); };
const create = (u, { h = {}, m = {}, s = {}, skip } = {}) => { const d = as(u), b = writeBatch(d);
  if (skip !== 'household') b.set(doc(d, 'household/settings'), { ...HH, ownerUid: u, updatedAt: now(), ...h });
  if (skip !== 'member') b.set(doc(d, 'members/' + u), { email: mail(u), displayName: u, role: 'owner', status: 'active', updatedAt: now(), ...m });
  if (skip !== 'status') b.set(doc(d, 'household/status'), { keyVersion: 1, ...s }); return b.commit(); };

describe('empty project', () => {
  beforeEach(() => env.clearFirestore());
  test('setup check: the marker can be read by anyone, nothing else can', async () => {
    await ok(getDoc(doc(nobody(), 'setup/rules-v1'))); await no(getDoc(doc(nobody(), 'setup/rules-v2'))); await no(getDoc(doc(as('ann'), 'anything/x'))); await no(setDoc(doc(as('ann'), 'setup/rules-v1'), { a: 1 })); await no(setDoc(doc(as('ann'), 'anything/x'), { a: 1 })); });
  test('first person creates the household', () => ok(create('first')));
  each(['household', 'member', 'status'], 'creation needs all three documents, missing', (skip) => no(create('first', { skip })));
  each([['someone else as owner', { h: { ownerUid: 'other' } }], ['key number not 1', { h: { keyVersion: 2 }, s: { keyVersion: 2 } }], ['key numbers differ', { s: { keyVersion: 2 } }], ['only the household number differs', { h: { keyVersion: 2 } }], ['day 0', { h: { monthStartDay: 0 } }], ['day 29', { h: { monthStartDay: 29 } }], ['day as text', { h: { monthStartDay: '1' } }], ['day 1.5', { h: { monthStartDay: 1.5 } }], ['no key check', { h: { keyCheck: '' } }], ['huge key check', { h: { keyCheck: 'x'.repeat(201) } }], ['no public key', { h: { ownerPublicKey: '' } }], ['old time', { h: { updatedAt: ago(1) } }], ['extra household field', { h: { x: 1 } }], ['extra status field', { s: { endedAt: now() } }],
    ['creator as member', { m: { role: 'member' } }], ['creator not active', { m: { status: 'left' } }], ['foreign email', { m: { email: 'x@example.com' } }], ['empty name', { m: { displayName: '' } }], ['long name', { m: { displayName: 'x'.repeat(61) } }], ['member old time', { m: { updatedAt: ago(1) } }], ['extra member field', { m: { encryptedKey: 'x' } }]], 'creation refused', (_, o) => no(create('first', o)));
  test('creation refused: not signed in', async () => { const d = nobody(), b = writeBatch(d); b.set(doc(d, 'household/settings'), { ...HH, updatedAt: now() }); b.set(doc(d, 'household/status'), { keyVersion: 1 }); await no(b.commit()); });
  test('nobody becomes an active owner before the household exists', async () => { const own = { email: mail('sneak'), displayName: 'sneak', status: 'active', updatedAt: now() }; await no(setDoc(doc(as('sneak'), 'members/sneak'), { ...own, role: 'owner' })); await no(setDoc(doc(as('sneak'), 'members/sneak'), { ...own, role: 'member' })); await ok(create('first')); await no(setDoc(doc(as('sneak'), 'members/sneak'), { ...own, role: 'owner' })); });
  test('creation refused: a second member entry along with it', async () => { const d = as('first'), b = writeBatch(d); b.set(doc(d, 'household/settings'), { ...HH, ownerUid: 'first', updatedAt: now() }); b.set(doc(d, 'household/status'), { keyVersion: 1 }); for (const u of ['first', 'friend']) b.set(doc(d, 'members/' + u), { email: mail('first'), displayName: u, role: 'owner', status: 'active', updatedAt: now() }); await no(b.commit()); });
  test('creation refused: a status document on its own', () => no(setDoc(doc(as('first'), 'household/status'), { keyVersion: 1 })));
});

describe('household exists', () => {
  beforeEach(async () => { await env.clearFirestore(); await household(); });
  const actives = ['owner', 'manager', 'ann'], outside = ['left', 'removed', 'deleted', 'stranger'];

  // reading
  each(actives, 'active reads everything', async (u) => { const d = as(u); await ok(getDoc(doc(d, 'household/settings'))); await ok(getDoc(doc(d, 'household/status'))); await ok(getDocs(collection(d, 'members'))); await ok(getDoc(doc(d, 'members/bob'))); await ok(getDocs(collection(d, 'categories'))); await ok(getDocs(query(collection(d, 'entries/bob/transactions'), where('updatedAt', '>', ago(1))))); });
  each(outside, 'outsider reads no household data except their own transactions', async (u) => { const d = as(u); await no(getDoc(doc(d, 'household/settings'))); await no(getDocs(collection(d, 'members'))); await no(getDoc(doc(d, 'members/bob'))); await no(getDocs(collection(d, 'categories'))); await no(getDocs(collection(d, 'entries/bob/transactions'))); await ok(getDocs(collection(d, `entries/${u}/transactions`))); });
  test('not signed in reads nothing', async () => { const d = nobody(); for (const p of ['household/settings', 'household/status', 'members/ann', 'categories/c1', 'entries/ann/transactions/t1', 'join_requests/ann']) await no(getDoc(doc(d, p))); });
  each(['left', 'removed', 'deleted'], 'former member reads own entry and the status', async (u) => { await ok(getDoc(doc(as(u), 'members/' + u))); await ok(getDoc(doc(as(u), 'household/status'))); });
  test('a stranger can read the status, and sees that they are no member', async () => { await ok(getDoc(doc(as('stranger'), 'household/status'))); await ok(getDoc(doc(as('stranger'), 'members/stranger'))); });

  // household document
  each(['owner', 'manager'], 'month start day changed by', (u) => ok(updateDoc(doc(as(u), 'household/settings'), { monthStartDay: 15, updatedAt: now() })));
  each(['ann', ...outside], 'month start day refused for', (u) => no(updateDoc(doc(as(u), 'household/settings'), { monthStartDay: 15, updatedAt: now() })));
  test('month start day: wrong values refused', async () => { for (const v of [0, 29, '5']) await no(updateDoc(doc(as('owner'), 'household/settings'), { monthStartDay: v, updatedAt: now() })); await no(updateDoc(doc(as('owner'), 'household/settings'), { monthStartDay: 5 })); });
  each(['owner', 'manager', 'stranger'], 'household cannot be taken over by', async (u) => { await no(updateDoc(doc(as(u), 'household/settings'), { ownerUid: 'manager', updatedAt: now() })); if (u !== 'owner') await no(create(u)); });
  test('household documents cannot be deleted', async () => { for (const p of ['household/settings', 'household/status', 'members/ann', 'members/owner', 'members/left']) await no(deleteDoc(doc(as('owner'), p))); });
  const reset = (u, h = {}, s = {}, only) => { const d = as(u), b = writeBatch(d); if (only !== 'status') b.update(doc(d, 'household/settings'), { keyVersion: 2, keyCheck: 'check2', ownerPublicKey: 'pub2', updatedAt: now(), ...h }); if (only !== 'household') b.update(doc(d, 'household/status'), { keyVersion: 2, ...s }); return b.commit(); };
  test('owner resets the key', () => ok(reset('owner')));
  each(['manager', 'ann', 'removed', 'stranger'], 'key reset refused for', (u) => no(reset(u)));
  each([['skips a number', { keyVersion: 3 }, { keyVersion: 3 }], ['numbers differ', {}, { keyVersion: 3 }], ['same public key', { ownerPublicKey: 'pub' }], ['same check', { keyCheck: 'check' }], ['also the day', { monthStartDay: 3 }], ['old time', { updatedAt: ago(1) }], ['household only', {}, {}, 'household'], ['status only', {}, {}, 'status'], ['together with the end', {}, { endedAt: now() }]], 'key reset refused', (_, h, s, only) => no(reset('owner', h, s, only)));
  test('only the owner ends the household, once, with the real time', async () => { const e = (u, t = now()) => updateDoc(doc(as(u), 'household/status'), { endedAt: t }); await no(e('manager')); await no(e('ann')); await no(e('removed')); await no(e('owner', ago(3))); await ok(e('owner')); await no(e('owner')); await no(updateDoc(doc(as('owner'), 'household/status'), { endedAt: gone() })); });

  // asking to join
  const ask1 = (u, more, verified) => setDoc(doc(as(u, verified), 'join_requests/' + u), ask(u, more));
  each(['stranger', 'left', 'removed', 'ann'], 'can ask', async (u) => { await ok(ask1(u)); await ok(ask1(u, { publicKey: 'second phone' })); await ok(getDoc(doc(as(u), 'join_requests/' + u))); await ok(deleteDoc(doc(as(u), 'join_requests/' + u))); });
  test('asking needs a verified email', () => no(ask1('stranger', {}, false)));
  each([['foreign email', { email: 'x@example.com' }], ['empty name', { displayName: '' }], ['long name', { displayName: 'x'.repeat(61) }], ['no public key', { publicKey: '' }], ['huge public key', { publicKey: 'x'.repeat(65) }], ['old time', { createdAt: ago(1) }], ['extra field', { role: 'owner' }]], 'asking refused', (_, more) => no(ask1('stranger', more)));
  test('nobody asks for, reads or deletes the request of someone else', async () => { await asked('stranger'); for (const u of ['manager', 'ann', 'other']) { await no(setDoc(doc(as(u), 'join_requests/stranger'), ask('stranger'))); await no(setDoc(doc(as(u), 'join_requests/stranger'), ask('stranger', { email: mail(u) }))); await no(getDoc(doc(as(u), 'join_requests/stranger'))); await no(getDocs(collection(as(u), 'join_requests'))); await no(deleteDoc(doc(as(u), 'join_requests/stranger'))); } });
  test('the owner sees and declines requests', async () => { await asked('stranger'); await ok(getDocs(collection(as('owner'), 'join_requests'))); await ok(getDoc(doc(as('owner'), 'join_requests/stranger'))); await no(updateDoc(doc(as('owner'), 'join_requests/stranger'), { publicKey: 'swapped' })); await ok(deleteDoc(doc(as('owner'), 'join_requests/stranger'))); });
  test('no asking after the end', async () => { await endIt(); await no(ask1('stranger')); });

  // approving
  const appr = (by, u, more) => { const d = as(by), b = writeBatch(d); b.set(doc(d, 'members/' + u), approve(u, more)); b.delete(doc(d, 'join_requests/' + u)); return b.commit(); };
  each(['member', 'manager'], 'owner approves a new person as', async (role) => { await asked('stranger'); await ok(appr('owner', 'stranger', { role })); await ok(getDocs(collection(as('stranger'), 'entries/ann/transactions'))); });
  each(['left', 'removed', 'ann'], 'owner approves again', async (u) => { await asked(u); await ok(appr('owner', u)); });
  each(['stranger', 'left', 'removed', 'ann'], 'approval refused without a request', (u) => no(setDoc(doc(as('owner'), 'members/' + u), approve(u))));
  each(['manager', 'ann', 'stranger'], 'approval refused for', async (by) => { await asked('stranger', 'left'); await no(setDoc(doc(as(by), 'members/stranger'), approve('stranger'))); await no(setDoc(doc(as(by), 'members/left'), approve('left'))); });
  for (const u of ['stranger', 'left']) each([['as a second owner', { role: 'owner' }], ['with an unknown role', { role: 'boss' }], ['without being active', { status: 'left' }], ['without a key', { encryptedKey: '' }], ['huge key', { encryptedKey: 'x'.repeat(201) }], ['another name', { displayName: 'Other' }], ['another email', { email: 'x@example.com' }], ['old time', { updatedAt: ago(1) }], ['extra field', { x: 1 }], ['clean-up note', { deletionsClearedBefore: ago(1) }]], `approval of ${u} refused`, async (_, more) => { await asked(u); await no(setDoc(doc(as('owner'), 'members/' + u), approve(u, more))); });
  test('a deleted account cannot be approved', async () => { await asked('deleted'); await no(appr('owner', 'deleted')); });
  each(['stranger', 'left'], 'no approval after the end', async (u) => { await asked(u); await endIt(); await no(appr('owner', u)); });
  test('the owner cannot approve themselves into another role', async () => { await asked('owner'); await no(appr('owner', 'owner')); });

  // roles and removal
  const upd = (by, u, d) => updateDoc(doc(as(by), 'members/' + u), { updatedAt: now(), ...d });
  test('owner gives and takes manager rights', async () => { await ok(upd('owner', 'ann', { role: 'manager' })); await ok(upd('owner', 'manager', { role: 'member' })); await no(updateDoc(doc(as('manager'), 'categories/c1'), { encryptedData: 'y', updatedAt: now() })); });
  test('manager rights refused', async () => { for (const by of ['manager', 'ann', 'removed', 'stranger']) { await no(upd(by, 'ann', { role: 'manager' })); if (by !== 'stranger') await no(upd(by, by, { role: 'owner' })); } await no(upd('owner', 'ann', { role: 'owner' })); await no(upd('owner', 'left', { role: 'manager' })); await no(upd('owner', 'owner', { role: 'member' })); await no(upd('owner', 'ann', { role: 'manager', updatedAt: ago(1) })); await no(upd('owner', 'ann', { role: 'manager', displayName: 'New' })); });
  const out = { status: 'removed', encryptedKey: gone() };
  test('owner removes a member and a manager, who are locked out at once', async () => { await ok(upd('owner', 'ann', out)); await ok(upd('owner', 'manager', out)); await no(getDocs(collection(as('ann'), 'entries/bob/transactions'))); await no(setDoc(doc(as('ann'), 'entries/ann/transactions/n'), tx())); await no(updateDoc(doc(as('manager'), 'categories/c1'), { encryptedData: 'y', updatedAt: now() })); });
  test('removal refused', async () => { for (const by of ['manager', 'bob', 'stranger']) await no(upd(by, 'ann', out)); await no(upd('owner', 'owner', { status: 'removed' })); await no(upd('owner', 'ann', { status: 'removed' })); await no(upd('owner', 'left', { status: 'removed' })); await no(upd('owner', 'ann', { ...out, status: 'left' })); await no(upd('owner', 'ann', { ...out, displayName: 'New' })); await no(upd('owner', 'ann', { ...out, updatedAt: ago(1) })); });

  // own entry
  test('people change their own name and clean-up note', async () => { for (const u of actives) await ok(upd(u, u, { displayName: 'New name' })); await ok(upd('ann', 'ann', { deletionsClearedBefore: ago(90) })); });
  test('name and note refused', async () => { await no(upd('ann', 'bob', { displayName: 'x' })); await no(upd('owner', 'ann', { displayName: 'x' })); await no(upd('owner', 'ann', { deletionsClearedBefore: ago(90) })); await no(upd('ann', 'ann', { displayName: '' })); await no(upd('ann', 'ann', { displayName: 'x'.repeat(61) })); await no(upd('ann', 'ann', { deletionsClearedBefore: ago(-1) })); await no(upd('ann', 'ann', { deletionsClearedBefore: 'yesterday' })); await no(upd('ann', 'ann', { displayName: 'x', updatedAt: ago(1) })); await no(upd('ann', 'ann', { encryptedKey: 'mine' })); await no(upd('ann', 'ann', { email: 'x@example.com' })); await no(upd('ann', 'ann', { displayName: 'x', transactionsDeletedAt: now() })); await no(upd('removed', 'removed', { displayName: 'x' })); });
  const leave = { status: 'left', encryptedKey: gone() };
  test('people leave by themselves', async () => { await ok(upd('ann', 'ann', leave)); await ok(upd('manager', 'manager', leave)); });
  test('leaving refused', async () => { await no(upd('owner', 'owner', { status: 'left' })); await no(upd('bob', 'ann', leave)); await no(upd('ann', 'ann', { status: 'left' })); await no(upd('ann', 'ann', { ...leave, updatedAt: ago(1) })); await no(upd('ann', 'ann', { ...leave, displayName: 'x' })); await no(upd('removed', 'removed', { status: 'left' })); await no(upd('ann', 'ann', { ...leave, status: 'removed' })); });
  each(['left', 'removed', 'deleted'], 'nobody makes themselves active again', async (u) => { await no(upd(u, u, { status: 'active' })); await asked(u); await no(setDoc(doc(as(u), 'members/' + u), approve(u))); });
  test('the owner can leave after the end', async () => { await endIt(); await ok(upd('owner', 'owner', { status: 'left' })); const d = as('owner'); await no(updateDoc(doc(d, 'categories/c1'), { encryptedData: 'y', updatedAt: now() })); await no(getDocs(collection(d, 'join_requests'))); });

  // deleting an account
  const wipe = { status: 'deleted', email: gone(), displayName: gone(), encryptedKey: gone(), deletionsClearedBefore: gone() };
  each(['ann', 'manager', 'left', 'removed'], 'deletes the account and the shared transactions', async (u) => { await no(deleteDoc(doc(as(u), `entries/${u}/transactions/t1`))); await ok(upd(u, u, wipe)); await ok(deleteDoc(doc(as(u), `entries/${u}/transactions/t1`))); await no(deleteDoc(doc(as(u), 'entries/bob/transactions/t1'))); });
  test('account deletion refused', async () => { await no(upd('owner', 'owner', wipe)); await no(upd('bob', 'ann', wipe)); await no(upd('owner', 'ann', wipe)); await no(upd('ann', 'ann', { status: 'deleted' })); for (const f of ['email', 'displayName', 'encryptedKey']) { const { [f]: _, ...rest } = wipe; await no(upd('ann', 'ann', rest)); } await no(upd('ann', 'ann', { ...wipe, role: 'manager' })); await no(upd('ann', 'ann', { ...wipe, updatedAt: ago(1) })); await no(upd('ann', 'ann', { ...wipe, status: 'left' })); });
  test('the owner deletes their account after the end', async () => { await endIt(); await ok(upd('owner', 'owner', wipe)); await ok(deleteDoc(doc(as('owner'), 'entries/owner/transactions/t1'))); });

  // a former member's transactions
  each(['left', 'removed', 'deleted'], 'owner deletes the transactions of', async (u) => { await ok(deleteDoc(doc(as('owner'), `entries/${u}/transactions/t1`))); await ok(upd('owner', u, { transactionsDeletedAt: now() })); });
  test('that is refused for active people, and for anyone but the owner', async () => { await no(deleteDoc(doc(as('owner'), 'entries/ann/transactions/t1'))); await no(upd('owner', 'ann', { transactionsDeletedAt: now() })); for (const u of ['manager', 'ann', 'removed', 'stranger']) { await no(deleteDoc(doc(as(u), 'entries/left/transactions/t1'))); await no(upd(u, 'left', { transactionsDeletedAt: now() })); } await no(upd('owner', 'left', { transactionsDeletedAt: ago(1) })); await no(upd('owner', 'left', { transactionsDeletedAt: now(), updatedAt: ago(1) })); await no(upd('owner', 'left', { transactionsDeletedAt: now(), displayName: 'x' })); });

  test('nobody else clears out what a deleted account left behind', async () => { for (const u of ['manager', 'ann', 'left', 'removed', 'stranger']) await no(deleteDoc(doc(as(u), 'entries/deleted/transactions/t1'))); });

  // categories
  each(['owner', 'manager'], 'manages categories', async (u) => { const d = as(u); await ok(setDoc(doc(d, 'categories/c2'), { encryptedData: 'x', updatedAt: now() })); await ok(updateDoc(doc(d, 'categories/c1'), { encryptedData: 'y', updatedAt: now() })); await ok(deleteDoc(doc(d, 'categories/c1'))); });
  each(['ann', ...outside], 'categories refused for', async (u) => { const d = as(u); await no(setDoc(doc(d, 'categories/c2'), { encryptedData: 'x', updatedAt: now() })); await no(updateDoc(doc(d, 'categories/c1'), { encryptedData: 'y', updatedAt: now() })); await no(deleteDoc(doc(d, 'categories/c1'))); });
  each([['empty', { encryptedData: '' }], ['huge', { encryptedData: 'x'.repeat(4001) }], ['old time', { updatedAt: ago(1) }], ['readable name', { name: 'Groceries' }]], 'category refused', (_, m) => no(setDoc(doc(as('owner'), 'categories/c2'), { encryptedData: 'x', updatedAt: now(), ...m })));

  // transactions
  each(actives, 'writes, changes and withdraws own transactions', async (u) => { const d = doc(as(u), `entries/${u}/transactions/n`); await ok(setDoc(d, tx())); await ok(setDoc(d, tx({ encryptedData: 'changed' }))); await ok(setDoc(d, tx({ encryptedData: '', deleted: true }))); await ok(setDoc(d, tx())); });
  each(['owner', 'manager', 'ann', ...outside], 'cannot write for someone else', async (u) => { const d = as(u); await no(setDoc(doc(d, 'entries/bob/transactions/n'), tx())); await no(setDoc(doc(d, 'entries/bob/transactions/t1'), tx({ encryptedData: '', deleted: true }))); await no(deleteDoc(doc(d, 'entries/bob/transactions/t1'))); });
  each(outside, 'outsider cannot write under the own id', (u) => no(setDoc(doc(as(u), `entries/${u}/transactions/n`), tx())));
  each([['empty', { encryptedData: '' }], ['huge', { encryptedData: 'x'.repeat(8001) }], ['a list instead of text', { encryptedData: ['x'] }], ['old time', { updatedAt: ago(1) }], ['withdrawn but still with content', { deleted: true }], ['unclear mark', { deleted: 'yes' }], ['readable amount', { amount: 5 }]], 'transaction refused', (_, m) => no(setDoc(doc(as('ann'), 'entries/ann/transactions/n'), tx(m))));
  test('only old deletion marks can be cleared out', async () => { const d = as('ann'); await no(deleteDoc(doc(as('bob'), 'entries/ann/transactions/oldMark'))); await no(deleteDoc(doc(as('manager'), 'entries/ann/transactions/oldMark'))); await ok(deleteDoc(doc(d, 'entries/ann/transactions/oldMark'))); await no(deleteDoc(doc(d, 'entries/ann/transactions/newMark'))); await no(deleteDoc(doc(d, 'entries/ann/transactions/t1'))); });
  test('the owner clears the own transactions for a key reset', () => ok(deleteDoc(doc(as('owner'), 'entries/owner/transactions/t1'))));

  test('whole key reset, with ten members', async () => { const many = [...Array(10)].map((_, i) => 'm' + i); await seed((put) => many.forEach((u) => put('members/' + u, person(u, 'member', 'active')))); await ok(reset('owner')); const d = as('owner'), b = writeBatch(d); many.forEach((u) => b.update(doc(d, 'members/' + u), { ...out, updatedAt: now() })); await ok(b.commit()); await asked('m3'); await ok(appr('owner', 'm3')); await no(getDoc(doc(as('m4'), 'household/settings'))); await ok(getDoc(doc(as('m4'), 'household/status'))); });
});
