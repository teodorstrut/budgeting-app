import * as ExpoCrypto from 'expo-crypto';
import { decryptText } from '@/services/household/encryption';
import {
  checkCode, decryptHouseholdKey, encryptHouseholdKey, isRightKey, keysFromWords, makeKeyCheck, makeKeyPair, makeWords,
} from '@/services/household/keys';
import { WORD_LIST } from '@/services/household/wordList';
import { createHash } from 'node:crypto';

jest.mock('expo-crypto', () => require('../../support/householdCrypto').expoCryptoMock());

const WORDS = 'tiger lamp orbit melon canyon river';

/**
 * Made with the Phase 2 file (docs/v2/tech/phase-2/householdKeys.mjs). If one of these changes, people can
 * no longer open their household with their six words. Never "fix" the expected values.
 */
const PHASE_2 = {
  householdKey: '1544becf0995210af9cd094695eaabf7f96a61846c85eab33408559e57763883',
  owner: {
    secretKey: 'dc8ad5e795ea14bed4a02708654357d665744e0a859642bd08a5267ab2e23005',
    publicKey: 'accb1ae6c5e8d03f1e4110a3881707942305155e518bf288735a0c947d9ddf27',
  },
  memberPublicKey: `${'0'.repeat(62)}09`,
  code: '1900 5265 7754',
  encrypted: 'AAECAwQFBgcICQoLBCaE/v+bdTlSS33Sea+IYYXxJwc/GiUdUrJ/WT1bEy4rdbydaE8iBjerNhalzaLDuomc',
};

describe('the same results as in Phase 2', () => {
  it('keys, check code and encrypted text', async () => {
    const { householdKey, owner } = PHASE_2;
    expect(await keysFromWords(WORDS, 'p1')).toEqual({ householdKey, owner });
    expect(await checkCode('p1', 'u1', owner.publicKey, PHASE_2.memberPublicKey)).toBe(PHASE_2.code);
    const key = Uint8Array.from(Buffer.from(householdKey, 'hex'));
    expect(decryptText(key, 'entries/ann/transactions/t1', `1.${PHASE_2.encrypted}`)).toBe('{"amount":12.5,"note":"café 🍎"}');
  });
});

describe('six words', () => {
  it('the list is the published one', () => {
    expect(WORD_LIST).toHaveLength(7776);
    expect(new Set(WORD_LIST).size).toBe(7776);
    expect([WORD_LIST[0], WORD_LIST[7775]]).toEqual(['abacus', 'zoom']);
    expect(createHash('sha256').update(WORD_LIST.join('\n')).digest('hex')).toBe('abae49761b88f3f1ba31ef944bea1f61b795a3cd7e1cfb7d276ed45bf77967ba');
  });

  it('come from the list and differ each time', () => {
    const made = Array.from({ length: 50 }, makeWords);
    expect(new Set(made).size).toBe(50);
    made.forEach((words) => {
      expect(words.split(' ')).toHaveLength(6);
      words.split(' ').forEach((word) => expect(WORD_LIST).toContain(word));
    });
  });

  it('every word is equally likely: numbers above the last full round are thrown away', () => {
    const numbers = [62208, 65535, 0, 7775, 7776, 62207, 1, 2];
    jest.spyOn(ExpoCrypto, 'getRandomValues').mockImplementation(((bytes: Uint8Array) => {
      const number = numbers.shift()!;
      bytes.set([number >> 8, number & 255]);
      return bytes;
    }) as typeof ExpoCrypto.getRandomValues);
    expect(makeWords()).toBe(['abacus', 'zoom', 'abacus', 'zoom', WORD_LIST[1], WORD_LIST[2]].join(' '));
    expect(numbers).toEqual([]);
  });

  it('give the same keys however they are typed, and other keys if anything differs', async () => {
    const keys = await keysFromWords(WORDS, 'p1');
    for (const typed of ['  Tiger LAMP orbit\nmelon  canyon river ', 'tiger, lamp, orbit, melon, canyon, river.']) {
      expect(await keysFromWords(typed, 'p1')).toEqual(keys);
    }
    const others = await Promise.all([
      keysFromWords(WORDS, 'p2'),
      keysFromWords('lamp tiger orbit melon canyon river', 'p1'),
      keysFromWords(`${WORDS}s`, 'p1'),
      keysFromWords('tigerlamp orbit melon canyon river', 'p1'),
    ]);
    const all = [keys, ...others].flatMap((k) => [k.householdKey, k.owner.secretKey]);
    expect(new Set(all).size).toBe(all.length);
  });

  it('reports progress for the screen', async () => {
    const progress: number[] = [];
    await keysFromWords(WORDS, 'p1', (done) => progress.push(done));
    expect(progress.length).toBeGreaterThan(10);
    expect(progress.at(-1)).toBe(1);
  });
});

describe('the check code', () => {
  it('is twelve digits, the same on both phones, and changes with every part', async () => {
    const [o, m, x] = [makeKeyPair(), makeKeyPair(), makeKeyPair()].map((pair) => pair.publicKey);
    const code = await checkCode('p', 'u', o, m);
    expect(code).toMatch(/^\d{4} \d{4} \d{4}$/);
    expect(await checkCode('p', 'u', o.toUpperCase(), m.toUpperCase())).toBe(code);
    const others = await Promise.all([
      checkCode('q', 'u', o, m), checkCode('p', 'v', o, m), checkCode('p', 'u', x, m), checkCode('p', 'u', o, x), checkCode('p', 'u', m, o),
    ]);
    expect(new Set([code, ...others]).size).toBe(6);
  });
});

describe('the household key on its way to a new member', () => {
  const owner = makeKeyPair;
  it('opens only on the phone that asked, and only if the owner sent it', () => {
    const [ownerKeys, member, thief] = [owner(), makeKeyPair(), makeKeyPair()];
    const key = PHASE_2.householdKey;
    const sent = encryptHouseholdKey(key, 'ann', ownerKeys.secretKey, member.publicKey);
    expect(decryptHouseholdKey(sent, 'ann', member.secretKey, ownerKeys.publicKey)).toBe(key);
    expect(() => decryptHouseholdKey(sent, 'ann', thief.secretKey, ownerKeys.publicKey)).toThrow();
    expect(() => decryptHouseholdKey(sent, 'bob', member.secretKey, ownerKeys.publicKey)).toThrow();
    const forged = encryptHouseholdKey(key, 'ann', thief.secretKey, member.publicKey);
    expect(() => decryptHouseholdKey(forged, 'ann', member.secretKey, ownerKeys.publicKey)).toThrow();
  });

  it('fits the limits of the security rules', () => {
    const [a, b] = [makeKeyPair(), makeKeyPair()];
    expect(a.publicKey.length).toBeLessThanOrEqual(64);
    expect(encryptHouseholdKey(PHASE_2.householdKey, 'x'.repeat(128), a.secretKey, b.publicKey).length).toBeLessThanOrEqual(200);
    expect(makeKeyCheck(PHASE_2.householdKey).length).toBeLessThanOrEqual(200);
  });

  it.each(['', 'zz'.repeat(32), 'ab', '0'.repeat(64)])('refuses the public key %j', (bad) => {
    expect(() => encryptHouseholdKey(PHASE_2.householdKey, 'ann', owner().secretKey, bad)).toThrow();
  });
});

it('the key check tells the right key from a wrong one, and from damage', () => {
  const check = makeKeyCheck(PHASE_2.householdKey);
  expect(isRightKey(PHASE_2.householdKey, check)).toBe(true);
  expect(isRightKey(makeKeyPair().secretKey, check)).toBe(false);
  expect(isRightKey(PHASE_2.householdKey, 'damaged')).toBe(false);
  expect(isRightKey('not a key', check)).toBe(false);
});
