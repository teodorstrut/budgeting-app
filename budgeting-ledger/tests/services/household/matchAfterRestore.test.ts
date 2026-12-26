import { changedAt, matchAfterRestore, type LocalTransaction, type OwnCloudTransaction } from '@/services/household/matchAfterRestore';
import type { SharedTransaction } from '@/services/household/records';

const OLD = '2026-12-01T08:00:00.000Z';
const NEW = '2026-12-02T08:00:00.000Z';
const row = (id: number, change: Partial<LocalTransaction> = {}): LocalTransaction => ({ id, remoteId: null, createdAt: OLD, updatedAt: OLD, ...change });
const shared = (localId: number, change: Partial<SharedTransaction> = {}): SharedTransaction => ({
  amount: 1, type: 'expense', categoryId: 'c', note: null, date: '2026-12-01', localId, createdAt: OLD, changedAt: OLD, ...change,
});
const inCloud = (remoteId: string, transaction: OwnCloudTransaction['transaction']): OwnCloudTransaction => ({ remoteId, transaction });
const NOTHING = { update: [], send: [], link: [], add: [], withdrawn: [] };
const match = (local: LocalTransaction[], cloud: OwnCloudTransaction[]) => matchAfterRestore(local, cloud);

it('does nothing when both sides are the same, and leaves private rows alone', () => {
  expect(match([row(1, { remoteId: 'a' }), row(2)], [inCloud('a', shared(1))])).toEqual(NOTHING);
  expect(match([], [])).toEqual(NOTHING);
});

it('a new phone without a backup gets everything that was not withdrawn', () => {
  const [one, two] = [shared(1), shared(2)];
  expect(match([], [inCloud('a', one), inCloud('b', 'withdrawn'), inCloud('c', two)])).toEqual({
    ...NOTHING, add: [{ remoteId: 'a', transaction: one }, { remoteId: 'c', transaction: two }],
  });
});

it('the newer change wins, by the phones’ own time', () => {
  const newer = shared(1, { changedAt: NEW });
  expect(match([row(1, { remoteId: 'a' })], [inCloud('a', newer)])).toEqual({ ...NOTHING, update: [{ id: 1, remoteId: 'a', transaction: newer }] });
  expect(match([row(1, { remoteId: 'a', updatedAt: NEW })], [inCloud('a', shared(1))])).toEqual({ ...NOTHING, send: [{ id: 1, remoteId: 'a' }] });
});

it('a backup from before sharing is recognised by number and creation time, nothing appears twice', () => {
  const newer = shared(2, { changedAt: NEW });
  expect(match([row(1), row(2), row(3)], [inCloud('a', shared(1)), inCloud('b', newer)])).toEqual({
    ...NOTHING, link: [{ id: 1, remoteId: 'a' }, { id: 2, remoteId: 'b' }], update: [{ id: 2, remoteId: 'b', transaction: newer }],
  });
});

it('the same number from another installation is another transaction', () => {
  const other = shared(1, { createdAt: NEW });
  expect(match([row(1)], [inCloud('a', other)])).toEqual({ ...NOTHING, add: [{ remoteId: 'a', transaction: other }] });
});

it('without a creation time a number proves nothing: better twice than overwritten', () => {
  const unknown = shared(1, { createdAt: null, changedAt: NEW });
  expect(match([row(1, { createdAt: null })], [inCloud('a', unknown)])).toEqual({ ...NOTHING, add: [{ remoteId: 'a', transaction: unknown }] });
});

it('the cloud id counts before the number, whatever the order', () => {
  const stranger = shared(1);
  const mine = shared(77);
  const expected = { ...NOTHING, add: [{ remoteId: 'x', transaction: stranger }] };
  expect(match([row(1, { remoteId: 'a' })], [inCloud('x', stranger), inCloud('a', mine)])).toEqual(expected);
  expect(match([row(1, { remoteId: 'a' })], [inCloud('a', mine), inCloud('x', stranger)])).toEqual(expected);
});

it('two cloud transactions never land in one row', () => {
  expect(match([row(1)], [inCloud('a', shared(1)), inCloud('b', shared(1))])).toEqual({
    ...NOTHING, link: [{ id: 1, remoteId: 'a' }], add: [{ remoteId: 'b', transaction: shared(1) }],
  });
});

it('a withdrawn one never deletes the row, and is reported', () => {
  expect(match([row(1, { remoteId: 'a' })], [inCloud('a', 'withdrawn')])).toEqual({ ...NOTHING, withdrawn: [{ id: 1, remoteId: 'a' }] });
});

it('withdrawn and shared again under a new id: the row follows the new id', () => {
  expect(match([row(1, { remoteId: 'a' })], [inCloud('a', 'withdrawn'), inCloud('b', shared(1))])).toEqual({ ...NOTHING, link: [{ id: 1, remoteId: 'b' }] });
});

it('one the cloud has never seen is sent: it was still waiting when the backup was made', () => {
  expect(match([row(1, { remoteId: 'a' })], [])).toEqual({ ...NOTHING, send: [{ id: 1, remoteId: 'a' }] });
});

it('one that this app cannot open stays untouched on both sides', () => {
  expect(match([row(1, { remoteId: 'a' })], [inCloud('a', 'unreadable'), inCloud('b', 'unreadable')])).toEqual(NOTHING);
});

it('every row and every cloud transaction ends in exactly one place (500 random mixes)', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 500; round += 1) {
    const local = Array.from({ length: random(6) }, (_, i) => row(i + 1, { remoteId: random(2) ? `r${i}` : null, updatedAt: random(2) ? OLD : NEW }));
    const cloud = Array.from({ length: random(8) }, (_, i) =>
      inCloud(`r${i}`, random(4) ? shared(1 + random(7), { changedAt: random(2) ? OLD : NEW, createdAt: random(3) ? OLD : NEW }) : random(2) ? 'withdrawn' : 'unreadable')
    );
    const { update, send, link, add, withdrawn } = match(local, cloud);
    const live = cloud.filter((c) => typeof c.transaction !== 'string');
    const ids = [...update, ...send, ...withdrawn].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const finalIds = new Map(local.map((l) => [l.id, l.remoteId]));
    link.forEach(({ id, remoteId }) => finalIds.set(id, remoteId));
    const used = [...[...finalIds.values()].filter(Boolean), ...add.map((a) => a.remoteId)];
    expect(new Set(used).size).toBe(used.length); // the database allows a cloud id only once
    live.forEach((c) => expect(used).toContain(c.remoteId));
  }
});

it.each([
  [{ updatedAt: '2026-12-01 08:00:00', createdAt: null }, '2026-12-01T08:00:00.000Z'],
  [{ updatedAt: null, createdAt: '2026-12-01 08:00:00' }, '2026-12-01T08:00:00.000Z'],
  [{ updatedAt: '2026-12-01T10:00:00.5+02:00', createdAt: null }, '2026-12-01T08:00:00.500Z'],
  [{ updatedAt: null, createdAt: null }, '1970-01-01T00:00:00.000Z'],
  [{ updatedAt: 'nonsense', createdAt: OLD }, '1970-01-01T00:00:00.000Z'],
])('changedAt of %j is %s, in every time zone', (stored, expected) => {
  expect(changedAt(stored)).toBe(expected);
});
