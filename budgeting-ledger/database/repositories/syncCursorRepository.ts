import db from '../connection';

/**
 * How far one member's transactions were read: the server time of the last one AND its cloud id, because up
 * to 500 transactions sent in one step have the same time. The time is kept as text with all its digits.
 */
export interface SyncCursor {
  serverTime: string;
  lastRemoteId: string;
}

export const syncCursorRepository = {
  get: (memberUid: string): SyncCursor | null =>
    db.getFirstSync('SELECT serverTime, lastRemoteId FROM sync_cursors WHERE memberUid = ?', [memberUid]) as SyncCursor | null,

  /** Call it in the same inTransaction as the transactions it covers. */
  set: (memberUid: string, { serverTime, lastRemoteId }: SyncCursor): void => {
    db.runSync('INSERT OR REPLACE INTO sync_cursors (memberUid, serverTime, lastRemoteId) VALUES (?, ?, ?)', [
      memberUid, serverTime, lastRemoteId,
    ]);
  },

  /** The next read starts from the beginning. */
  delete: (memberUid: string): void => {
    db.runSync('DELETE FROM sync_cursors WHERE memberUid = ?', [memberUid]);
  },
};
