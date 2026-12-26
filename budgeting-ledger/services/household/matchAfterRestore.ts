import type { SharedTransaction } from './records';

/**
 * After signing in on a phone that was restored from a backup (or is new): which of the person's own
 * transactions in the cloud are which on the phone? A pure comparison; Phase 6 carries the result out.
 * Rules: docs/v2/PLAN.md 2.9 and docs/v2/tech/phase-3-data-layer.md 3.2 and 3.3.
 *
 * Nothing on the phone is ever deleted because of the cloud: a deleted transaction and one that was only
 * made private look the same there.
 */
export interface LocalTransaction {
  id: number;
  remoteId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/**
 * Every one of the person's transactions in the cloud. One that this app cannot open must be passed as
 * `unreadable`: if it were left out, the phone would take it for unknown and overwrite it.
 */
export interface OwnCloudTransaction {
  remoteId: string;
  transaction: SharedTransaction | 'withdrawn' | 'unreadable';
}

export interface MatchResult {
  /** The cloud's change is newer: put it into this row. */
  update: { id: number; remoteId: string; transaction: SharedTransaction }[];
  /** The phone's change is newer, or the cloud has never seen this row: send it. */
  send: { id: number; remoteId: string }[];
  /** Known in the cloud under this id, which the row does not carry yet. */
  link: { id: number; remoteId: string }[];
  /** Not on this phone: add it as an own transaction. */
  add: { remoteId: string; transaction: SharedTransaction }[];
  /** Deleted or made private after the backup was made. The rows stay. */
  withdrawn: { id: number; remoteId: string }[];
}

/** SQLite's own form, 'YYYY-MM-DD HH:MM:SS', is UTC but does not say so. */
const toTime = (stored: string | null): number => {
  const time = Date.parse(stored && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(stored) ? `${stored.replace(' ', 'T')}Z` : stored ?? '');
  return Number.isNaN(time) ? 0 : time;
};

/** When a row was last changed, for `SharedTransaction.changedAt`. Without any time it is the oldest possible. */
export const changedAt = ({ updatedAt, createdAt }: Pick<LocalTransaction, 'updatedAt' | 'createdAt'>): string =>
  new Date(toTime(updatedAt ?? createdAt)).toISOString();

export const matchAfterRestore = (local: LocalTransaction[], cloud: OwnCloudTransaction[]): MatchResult => {
  const result: MatchResult = { update: [], send: [], link: [], add: [], withdrawn: [] };
  const waiting = new Map(local.map((row) => [row.id, row]));
  const byRemoteId = new Map(local.map((row) => [row.remoteId, row]));

  const settle = (row: LocalTransaction, remoteId: string, transaction: SharedTransaction) => {
    waiting.delete(row.id);
    if (row.remoteId !== remoteId) result.link.push({ id: row.id, remoteId });
    const phone = changedAt(row);
    if (transaction.changedAt > phone) result.update.push({ id: row.id, remoteId, transaction });
    else if (transaction.changedAt < phone) result.send.push({ id: row.id, remoteId });
  };

  // By cloud id first, all of them: a match by number must never take a row that has its own.
  const unmatched: { remoteId: string; transaction: SharedTransaction }[] = [];
  for (const { remoteId, transaction } of cloud) {
    const row = byRemoteId.get(remoteId);
    if (typeof transaction !== 'string') {
      if (row) settle(row, remoteId, transaction);
      else unmatched.push({ remoteId, transaction });
    }
  }

  // Then by the number on the phone and the creation time. A number alone proves nothing: another
  // installation counts from 1 as well. So without a creation time there is no match.
  for (const { remoteId, transaction } of unmatched) {
    const row = waiting.get(transaction.localId);
    if (row && row.createdAt !== null && row.createdAt === transaction.createdAt) settle(row, remoteId, transaction);
    else result.add.push({ remoteId, transaction });
  }

  const inCloud = new Map(cloud.map(({ remoteId, transaction }) => [remoteId, transaction]));
  for (const { id, remoteId } of waiting.values()) {
    if (remoteId === null) continue;
    if (!inCloud.has(remoteId)) result.send.push({ id, remoteId });
    else if (inCloud.get(remoteId) === 'withdrawn') result.withdrawn.push({ id, remoteId });
  }
  return result;
};
