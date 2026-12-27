/**
 * What every SyncTransport must do. Run against the one in memory (memoryTransport.test.ts, in `npm test`)
 * and against the real one on the Firestore emulator (`npm run test:firestore`).
 */
import { MAX_BATCH, type CloudMember, type CloudTransaction, type SyncTransport } from '@/services/household/syncTransport';
import type { HouseholdActions } from '@/services/household/householdActions';
import type { CloudSeed } from '../../support/memoryTransport';

export interface TestCloud {
  /** An empty cloud with just this household. */
  setUp: (seed: CloudSeed) => Promise<void>;
  as: (uid: string | null) => SyncTransport & HouseholdActions;
}

const TIME = '2026-12-01T10:00:00.123456000Z';
export const person = (uid: string, change: Partial<CloudMember> = {}): CloudMember => ({
  uid, email: `${uid}@example.com`, displayName: uid, role: 'member', status: 'active', updatedAt: TIME,
  deletionsClearedBefore: null, transactionsDeletedAt: null, ...change,
});

export const SEED = {
  household: { ownerUid: 'olga', ownerPublicKey: 'ab'.repeat(32), monthStartDay: 15, keyVersion: 3, keyCheck: '1.check' },
  status: { keyVersion: 3, endedAt: null },
  members: [
    person('ann', { deletionsClearedBefore: '2026-11-01T00:00:00.000001000Z' }),
    person('bob'),
    person('gone', { status: 'deleted', email: null, displayName: null }),
    person('left', { status: 'left', transactionsDeletedAt: TIME }),
    person('olga', { role: 'owner' }),
    person('out', { status: 'removed' }),
  ],
  categories: [
    { remoteId: 'c1', encryptedData: '1.food', updatedAt: TIME },
    { remoteId: 'c2', encryptedData: '1.car', updatedAt: '2026-12-01T10:00:00.123457000Z' },
  ],
};

const byId = <T extends { remoteId: string }>(list: T[]) => [...list].sort((a, b) => (a.remoteId < b.remoteId ? -1 : 1));
const change = (remoteId: string, encryptedData: string | null = `1.${remoteId}`) => ({ remoteId, encryptedData });

/** Reads everything of one person the way the sync will: page by page, with the bookmark. */
const readAll = async (transport: SyncTransport, memberUid: string, limit: number): Promise<CloudTransaction[]> => {
  const all: CloudTransaction[] = [];
  for (;;) {
    const last = all.at(-1);
    const page = await transport.getTransactions(memberUid, last ? { serverTime: last.serverTime, lastRemoteId: last.remoteId } : null, limit);
    expect(page.length).toBeLessThanOrEqual(limit);
    all.push(...page);
    if (page.length < limit) return all;
  }
};

export const testTransport = (cloud: TestCloud) => {
  beforeEach(() => cloud.setUp(SEED));
  const refused = (work: Promise<unknown>) => expect(work).rejects.toMatchObject({ reason: 'refused' });

  describe('reading the household', () => {
    it('gives a member everything, times with all their digits', async () => {
      const ann = cloud.as('ann');
      expect(await ann.getHousehold()).toEqual(SEED.household);
      expect(await ann.getHouseholdStatus()).toEqual(SEED.status);
      expect((await ann.getMembers()).sort((a, b) => (a.uid < b.uid ? -1 : 1))).toEqual(SEED.members);
      expect(byId(await ann.getCategories())).toEqual(SEED.categories);
    });

    it('says when the household has ended', async () => {
      await cloud.setUp({ ...SEED, status: { keyVersion: 3, endedAt: TIME } });
      expect(await cloud.as('ann').getHouseholdStatus()).toEqual({ keyVersion: 3, endedAt: TIME });
    });

    it.each(['out', 'left', 'gone'])('tells %s only the status', async (uid) => {
      const former = cloud.as(uid);
      expect(await former.getHouseholdStatus()).toEqual(SEED.status);
      await refused(former.getHousehold());
      await refused(former.getMembers());
      await refused(former.getCategories());
      await refused(former.getTransactions('ann', null, 10));
      await refused(former.sendTransactions([change('t1')]));
    });

    it.each(['stranger', null])('tells %s nothing', async (uid) => {
      const nobody = cloud.as(uid);
      // Somebody who waits for approval may know whether the household still exists.
      if (uid) expect(await nobody.getHouseholdStatus()).toEqual(SEED.status);
      else await refused(nobody.getHouseholdStatus());
      await refused(nobody.getHousehold());
      await refused(nobody.getTransactions('ann', null, 10));
      await refused(nobody.sendTransactions([change('t1')]));
    });
  });

  describe('transactions', () => {
    it('sent by one arrive at the other, under the sender only', async () => {
      await cloud.as('ann').sendTransactions([change('t1'), change('t2')]);
      const got = await cloud.as('bob').getTransactions('ann', null, 10);
      expect(got).toEqual([
        { ...change('t1'), serverTime: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z$/) },
        { ...change('t2'), serverTime: got[0].serverTime },
      ]);
      expect(await cloud.as('ann').getTransactions('bob', null, 10)).toEqual([]);
    });

    it('come once more after an edit, at the end, and a withdrawn one without its content', async () => {
      const [ann, bob] = [cloud.as('ann'), cloud.as('bob')];
      await ann.sendTransactions([change('t1'), change('t2'), change('t3')]);
      const first = await bob.getTransactions('ann', null, 10);
      const cursor = { serverTime: first[2].serverTime, lastRemoteId: 't3' };
      expect(await bob.getTransactions('ann', cursor, 10)).toEqual([]);

      await ann.sendTransactions([change('t2', '1.edited')]);
      await ann.sendTransactions([change('t1', null)]);
      const next = await bob.getTransactions('ann', cursor, 10);
      expect(next.map(({ remoteId, encryptedData }) => [remoteId, encryptedData])).toEqual([['t2', '1.edited'], ['t1', null]]);
      expect(next[1].serverTime > next[0].serverTime).toBe(true);
      expect((await bob.getTransactions('ann', null, 10)).map((t) => t.remoteId)).toEqual(['t3', 't2', 't1']);

      await ann.sendTransactions([change('t1', '1.back')]);
      expect((await readAll(bob, 'ann', 2)).at(-1)).toMatchObject({ remoteId: 't1', encryptedData: '1.back' });
    });

    it.each(['out', 'left', 'gone'])('of their own, %s can still read', async (uid) => {
      const list = [{ ...change('t1'), serverTime: TIME }];
      await cloud.setUp({ ...SEED, transactions: { [uid]: list } });
      expect(await cloud.as(uid).getTransactions(uid, null, 10)).toEqual(list);
    });

    it('sent twice are there once', async () => {
      const ann = cloud.as('ann');
      await ann.sendTransactions([change('t1')]);
      await ann.sendTransactions([change('t1')]);
      expect(await ann.getTransactions('ann', null, 10)).toHaveLength(1);
    });

    it.each([1, 3, 7])('with the same server time are all read, none twice, %d at a time', async (limit) => {
      const ids = ['B', 'a', 'Z', 'b1', 'b', '0', '9x', '_', '-'];
      await cloud.as('ann').sendTransactions(ids.map((id) => change(id)));
      await cloud.as('ann').sendTransactions([change('later')]);
      const all = await readAll(cloud.as('bob'), 'ann', limit);
      expect(all.map((t) => t.remoteId).sort()).toEqual([...ids, 'later'].sort());
      expect(all.at(-1)!.remoteId).toBe('later');
    });

    it('less than a thousandth of a second apart are told apart', async () => {
      const list = ['b', 'a', 'c'].map((id, i) => ({ ...change(id), serverTime: `2026-12-02T10:00:00.12345${i}000Z` }));
      await cloud.setUp({ ...SEED, transactions: { ann: list } });
      expect(await readAll(cloud.as('bob'), 'ann', 1)).toEqual(list);
      expect(await cloud.as('bob').getTransactions('ann', { serverTime: list[1].serverTime, lastRemoteId: 'a' }, 10)).toEqual([list[2]]);
    });

    it('go up to 500 in one step, and no further', async () => {
      const many = Array.from({ length: MAX_BATCH + 1 }, (_, i) => change(`t${String(i).padStart(3, '0')}`));
      await expect((async () => cloud.as('ann').sendTransactions(many))()).rejects.toThrow(RangeError);
      expect(await cloud.as('bob').getTransactions('ann', null, 10)).toEqual([]);
      await cloud.as('ann').sendTransactions(many.slice(0, MAX_BATCH));
      expect(await cloud.as('bob').getTransactions('ann', null, MAX_BATCH)).toHaveLength(MAX_BATCH);
      for (const limit of [0, MAX_BATCH + 1]) {
        await expect((async () => cloud.as('bob').getTransactions('ann', null, limit))()).rejects.toThrow(RangeError);
      }
    });

    it('sending none does nothing', async () => {
      await cloud.as('ann').sendTransactions([]);
      expect(await cloud.as('ann').getTransactions('ann', null, 10)).toEqual([]);
    });

    it('are all refused if one is too long or empty', async () => {
      const ann = cloud.as('ann');
      await ann.sendTransactions([change('longest', 'x'.repeat(8000))]);
      await refused(ann.sendTransactions([change('t1'), change('t2', 'x'.repeat(8001))]));
      await refused(ann.sendTransactions([change('t1'), change('t2', '')]));
      expect((await ann.getTransactions('ann', null, 10)).map((t) => t.remoteId)).toEqual(['longest']);
    });
  });
};
