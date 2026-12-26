import db from '../connection';

export interface OutboxEntry {
  remoteId: string;
  /** `save`: send what is in `transactions` now. `withdraw`: the cloud copy has to go. */
  action: 'save' | 'withdraw';
  queuedAt: string;
}

const find = (remoteId: string): OutboxEntry | null =>
  db.getFirstSync('SELECT remoteId, action, queuedAt FROM household_outbox WHERE remoteId = ?', [remoteId]) as OutboxEntry | null;

/** Later than the entry that is there, even within one millisecond or after the clock was set back. */
const nextTime = (previous: OutboxEntry | null): string => {
  const now = Date.now();
  return new Date(previous ? Math.max(now, Date.parse(previous.queuedAt) + 1) : now).toISOString();
};

export const householdOutboxRepository = {
  /**
   * Notes that a shared transaction has to be sent or withdrawn. The last word counts: one entry per
   * transaction. Call it in the same inTransaction as the change itself, or a change could be forgotten.
   */
  add: (remoteId: string, action: OutboxEntry['action']): void => {
    db.runSync('INSERT OR REPLACE INTO household_outbox (remoteId, action, queuedAt) VALUES (?, ?, ?)', [
      remoteId, action, nextTime(find(remoteId)),
    ]);
  },

  /** What has waited longest comes first. */
  getNext: (limit: number): OutboxEntry[] =>
    db.getAllSync('SELECT remoteId, action, queuedAt FROM household_outbox ORDER BY queuedAt, remoteId LIMIT ?', [limit]) as OutboxEntry[],

  count: (): number => (db.getFirstSync('SELECT COUNT(*) AS n FROM household_outbox') as { n: number }).n,

  /**
   * After the cloud confirmed exactly these entries. A transaction that was changed again while it was
   * being sent has a new entry by then, and that one stays.
   */
  remove: (sent: OutboxEntry[]): void => {
    for (const { remoteId, queuedAt } of sent) {
      db.runSync('DELETE FROM household_outbox WHERE remoteId = ? AND queuedAt = ?', [remoteId, queuedAt]);
    }
  },
};
