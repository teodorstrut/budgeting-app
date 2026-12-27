/**
 * What HouseholdActions must do. Like transportContract.ts, run against the version in memory (`npm test`)
 * and against the real one on the Firestore emulator (`npm run test:firestore`).
 */
import type { JoinRequest } from '@/services/household/householdActions';
import { MAX_BATCH, type CloudTransaction } from '@/services/household/syncTransport';
import { person, SEED, type TestCloud } from './transportContract';

const NEW = { displayName: 'Olga', monthStartDay: 10, keyCheck: '1.check', ownerPublicKey: 'ab'.repeat(32) };
const shared = (count: number, withdrawn = 0): CloudTransaction[] =>
  Array.from({ length: count }, (_, i) => ({
    remoteId: `t${i}`, encryptedData: i < withdrawn ? null : '1.x', serverTime: `2026-12-02T10:00:00.${String(i).padStart(6, '0')}000Z`,
  }));

export const testActions = (cloud: TestCloud) => {
  const refused = (work: Promise<unknown>) => expect(work).rejects.toMatchObject({ reason: 'refused' });
  const olga = () => cloud.as('olga');
  const memberOf = async (uid: string) => (await olga().getMembers()).find((m) => m.uid === uid);
  const asks = async (uid: string, publicKey = 'cd'.repeat(32)): Promise<JoinRequest> => {
    await cloud.as(uid).askToJoin({ displayName: uid, publicKey });
    return (await olga().getJoinRequests()).find((r) => r.uid === uid)!;
  };

  describe('creating a household', () => {
    beforeEach(() => cloud.setUp({ members: [], categories: [] }));

    it('makes the first person the owner, once', async () => {
      await olga().createHousehold(NEW);
      const { displayName, ...rest } = NEW;
      expect(await olga().getHousehold()).toEqual({ ownerUid: 'olga', keyVersion: 1, ...rest });
      expect(await olga().getHouseholdStatus()).toEqual({ keyVersion: 1, endedAt: null });
      expect(await olga().getMembers()).toEqual([person('olga', { role: 'owner', displayName, updatedAt: expect.any(String) })]);
      expect(await olga().getMyMembership()).toEqual({ role: 'owner', status: 'active', encryptedKey: null });
      // The answer may have been lost, so the same again is fine. Another key would lock everybody out.
      await olga().createHousehold(NEW);
      expect(await olga().getMembers()).toHaveLength(1);
      await refused(olga().createHousehold({ ...NEW, keyCheck: '1.other' }));
      await refused(olga().createHousehold({ ...NEW, ownerPublicKey: 'other' }));
      expect(await olga().getHousehold()).toMatchObject({ keyVersion: 1, ...rest });
      await refused(cloud.as('ann').createHousehold(NEW));
    });

    it('is refused without a name, and to somebody who is not signed in', async () => {
      await refused(olga().createHousehold({ ...NEW, displayName: '' }));
      await refused(cloud.as(null).createHousehold(NEW));
      expect(await olga().getMyMembership()).toBeNull();
    });
  });

  describe('in a household', () => {
    beforeEach(() => cloud.setUp(SEED));

    it('somebody asks, is approved and gets the key', async () => {
      const zoe = cloud.as('zoe');
      expect(await zoe.getMyMembership()).toBeNull();
      expect(await zoe.getMyRequest()).toBeNull();
      const request = await asks('zoe');
      expect(request).toEqual({
        uid: 'zoe', email: 'zoe@example.com', displayName: 'zoe', publicKey: 'cd'.repeat(32),
        createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z$/),
      });
      expect(await zoe.getMyRequest()).toEqual(request);
      await refused(zoe.getMembers());

      await olga().approve(request, 'member', '1.key');
      expect(await zoe.getMyMembership()).toEqual({ role: 'member', status: 'active', encryptedKey: '1.key' });
      expect(await zoe.getMyRequest()).toBeNull();
      expect(await olga().getJoinRequests()).toEqual([]);
      expect(await memberOf('zoe')).toEqual(person('zoe', { updatedAt: expect.any(String) }));
      expect(await zoe.getCategories()).toHaveLength(2);
    });

    it('requests come oldest first, and asking again replaces the first one', async () => {
      await asks('zoe');
      await asks('yan');
      await asks('zoe', 'ef'.repeat(32));
      expect((await olga().getJoinRequests()).map((r) => [r.uid, r.publicKey.slice(0, 2)])).toEqual([['yan', 'cd'], ['zoe', 'ef']]);
    });

    it('a request can be taken back or declined', async () => {
      await asks('zoe');
      await cloud.as('zoe').withdrawMyRequest();
      expect(await olga().getJoinRequests()).toEqual([]);
      await asks('zoe');
      await olga().decline('zoe');
      expect(await cloud.as('zoe').getMyRequest()).toBeNull();
      expect(await cloud.as('zoe').getMyMembership()).toBeNull();
    });

    it('nobody is approved without a request, or under another name', async () => {
      const request = await asks('zoe');
      await refused(olga().approve({ ...request, displayName: 'Ann' }, 'member', '1.key'));
      await olga().decline('zoe');
      await refused(olga().approve(request, 'member', '1.key'));
      expect(await memberOf('zoe')).toBeUndefined();
    });

    it('a new phone gets the key again and the person stays what they are', async () => {
      await olga().setRole('ann', 'manager');
      await olga().approve(await asks('ann'), 'manager', '1.new phone');
      expect(await cloud.as('ann').getMyMembership()).toEqual({ role: 'manager', status: 'active', encryptedKey: '1.new phone' });
      // The note about old withdrawal marks is still there.
      expect((await memberOf('ann'))!.deletionsClearedBefore).toBe(SEED.members[0].deletionsClearedBefore);
    });

    it.each(['left', 'out'])('%s can come back', async (uid) => {
      const before = await memberOf(uid);
      await olga().approve(await asks(uid), 'member', '1.key');
      expect(await memberOf(uid)).toEqual({ ...before, status: 'active', updatedAt: expect.any(String) });
      expect(await cloud.as(uid).getCategories()).toHaveLength(2);
    });

    it('somebody who deleted their account cannot be approved', async () => {
      await refused(olga().approve(await asks('gone'), 'member', '1.key'));
    });

    it('the owner gives and takes manager rights', async () => {
      await olga().setRole('ann', 'manager');
      expect((await memberOf('ann'))!.role).toBe('manager');
      await olga().setRole('ann', 'member');
      expect((await memberOf('ann'))!.role).toBe('member');
      await refused(olga().setRole('olga', 'member'));
      await refused(olga().setRole('left', 'manager'));
    });

    it('somebody who was removed is out at once, without a key or an open request', async () => {
      await olga().approve(await asks('ann'), 'member', '1.key');
      await asks('ann');
      await olga().remove('ann');
      expect(await cloud.as('ann').getMyMembership()).toEqual({ role: 'member', status: 'removed', encryptedKey: null });
      expect(await olga().getJoinRequests()).toEqual([]);
      await refused(cloud.as('ann').getCategories());
      await refused(olga().remove('ann'));
      await refused(olga().remove('olga'));
    });

    it('a member leaves, and the owner cannot', async () => {
      await cloud.as('ann').leave();
      expect(await cloud.as('ann').getMyMembership()).toEqual({ role: 'member', status: 'left', encryptedKey: null });
      expect((await memberOf('ann'))!.displayName).toBe('ann');
      await refused(cloud.as('ann').leave());
      await refused(olga().leave());
    });

    it.each(['ann', 'manager', 'out', 'zoe', null])('%s can do nothing that only the owner may', async (uid) => {
      await cloud.setUp({ ...SEED, members: [...SEED.members, person('manager', { role: 'manager' })] });
      const request = await asks('yan');
      const other = cloud.as(uid);
      await refused(other.getJoinRequests());
      await refused(other.approve(request, 'member', '1.key'));
      await refused(other.decline('yan'));
      await refused(other.setRole('bob', 'manager'));
      await refused(other.remove('bob'));
      await refused(other.deleteTransactionsOf('left'));
      await refused(other.startKeyReset({ keyVersion: 4, keyCheck: '1.new', ownerPublicKey: 'new' }));
      await refused(other.markAsEnded());
      await refused(other.removeEverythingShared());
      expect(await olga().getJoinRequests()).toEqual([request]);
      expect(await memberOf('bob')).toEqual(person('bob'));
    });
  });

  describe('deleting', () => {
    it('counts what somebody shared, without what they withdrew', async () => {
      await cloud.setUp({ ...SEED, transactions: { left: shared(5, 2) } });
      expect(await olga().countTransactions('left')).toBe(3);
      expect(await cloud.as('left').countTransactions('left')).toBe(3);
      expect(await olga().countTransactions('bob')).toBe(0);
      await refused(cloud.as('left').countTransactions('bob'));
    });

    it('the owner deletes what a former member shared, and the other phones can tell', async () => {
      await cloud.setUp({ ...SEED, transactions: { out: shared(MAX_BATCH + 3), bob: shared(2) } });
      await olga().deleteTransactionsOf('out');
      expect(await olga().getTransactions('out', null, 1)).toEqual([]);
      expect((await memberOf('out'))!.transactionsDeletedAt).toMatch(/^\d{4}-/);
      await olga().deleteTransactionsOf('out');
      await refused(olga().deleteTransactionsOf('bob'));
      expect(await olga().getTransactions('bob', null, 10)).toHaveLength(2);
      expect((await memberOf('bob'))!.transactionsDeletedAt).toBeNull();
    });

    it.each(['ann', 'left', 'out'])('%s deletes everything of theirs, more than once', async (uid) => {
      await cloud.setUp({ ...SEED, transactions: { [uid]: shared(3, 1), bob: shared(2) } });
      await asks(uid);
      const me = cloud.as(uid);
      await me.deleteMyData();
      await me.deleteMyData();
      expect(await memberOf(uid)).toMatchObject({ status: 'deleted', email: null, displayName: null, deletionsClearedBefore: null });
      expect(await me.getMyMembership()).toMatchObject({ status: 'deleted', encryptedKey: null });
      expect(await olga().getTransactions(uid, null, 10)).toEqual([]);
      expect(await olga().getJoinRequests()).toEqual([]);
      expect(await olga().getTransactions('bob', null, 10)).toHaveLength(2);
    });

    it('somebody who was never approved deletes their request', async () => {
      await cloud.setUp(SEED);
      await asks('zoe');
      await cloud.as('zoe').deleteMyData();
      expect(await olga().getJoinRequests()).toEqual([]);
      expect(await memberOf('zoe')).toBeUndefined();
    });

    it('the owner cannot while the household exists', async () => {
      await cloud.setUp({ ...SEED, transactions: { olga: shared(2) } });
      await refused(olga().deleteMyData());
      expect(await olga().countTransactions('olga')).toBe(2);
    });
  });

  describe('resetting the key and ending', () => {
    /** More people than fit into one step, each with a request for a new phone, and one stranger who waits. */
    const crowd = Array.from({ length: 12 }, (_, i) => `p${i}`);
    beforeEach(async () => {
      await cloud.setUp({
        ...SEED,
        members: [...SEED.members, ...crowd.map((uid) => person(uid))],
        transactions: Object.fromEntries(['olga', 'left', ...crowd].map((uid) => [uid, shared(2)])),
      });
      await Promise.all([...crowd, 'zoe'].map((uid) => cloud.as(uid).askToJoin({ displayName: uid, publicKey: 'cd' })));
    });

    const nothingLeft = async () => {
      expect((await olga().getMembers()).filter((m) => m.status === 'active').map((m) => m.uid)).toEqual(['olga']);
      expect(await olga().getJoinRequests()).toEqual([]);
      expect(await olga().getCategories()).toEqual([]);
      for (const uid of ['olga', 'left', ...crowd]) expect(await olga().getTransactions(uid, null, 10)).toEqual([]);
    };

    it('a reset puts a new key in place and removes everybody and everything', async () => {
      const key = { keyVersion: 4, keyCheck: '1.new', ownerPublicKey: 'ef'.repeat(32) };
      await refused(olga().startKeyReset({ ...key, keyVersion: 5 }));
      await olga().startKeyReset(key);
      await olga().startKeyReset(key);
      await refused(olga().startKeyReset({ ...key, keyCheck: '1.other' }));
      await refused(olga().startKeyReset({ ...key, ownerPublicKey: 'other' }));
      expect(await olga().getHousehold()).toMatchObject({ ...key, monthStartDay: 15 });
      await olga().removeEverythingShared();
      await olga().removeEverythingShared();
      await nothingLeft();
      expect(await cloud.as('p3').getHouseholdStatus()).toEqual({ keyVersion: 4, endedAt: null });
      await olga().approve(await asks('p3'), 'member', '1.key');
      expect(await cloud.as('p3').getMyMembership()).toMatchObject({ status: 'active' });
    });

    it('after the end nobody can join, and even the owner can delete their data', async () => {
      const request = (await olga().getJoinRequests()).find((r) => r.uid === 'zoe')!;
      await olga().markAsEnded();
      await refused(olga().markAsEnded());
      expect((await cloud.as('zoe').getHouseholdStatus()).endedAt).toMatch(/^\d{4}-/);
      await refused(olga().approve(request, 'member', '1.key'));
      await refused(cloud.as('yan').askToJoin({ displayName: 'yan', publicKey: 'cd' }));
      await olga().removeEverythingShared();
      await nothingLeft();
      await olga().deleteMyData();
      expect(await olga().getMyMembership()).toMatchObject({ status: 'deleted' });
    });

    it('after the end the owner can also just leave', async () => {
      await olga().markAsEnded();
      await olga().leave();
      expect(await olga().getMyMembership()).toMatchObject({ role: 'owner', status: 'left' });
    });
  });
};
