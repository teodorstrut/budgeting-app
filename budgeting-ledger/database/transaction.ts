import db from './connection';

/** Someone else is writing, or a transaction is already open. Trying again later can work. */
export class DatabaseBusyError extends Error {}

const BUSY = /database is locked|within a transaction/i;

const begin = (sql: string): void => {
  try {
    db.execSync(sql);
  } catch (error) {
    const { message } = error as Error;
    throw BUSY.test(message) ? new DatabaseBusyError(message) : error;
  }
};

/**
 * Runs `work` in one database transaction: all of it is kept or, on any error, none of it.
 *
 * SQLite does not nest transactions, so `work` must not call anything that uses this function itself.
 * Use `BEGIN` for work that only reads: it then sees everything at one moment.
 */
export const inTransaction = <T>(work: () => T, beginSql: 'BEGIN IMMEDIATE' | 'BEGIN' = 'BEGIN IMMEDIATE'): T => {
  begin(beginSql); // outside the try: a transaction that did not start is not ours to roll back
  try {
    const result = work();
    db.execSync('COMMIT');
    return result;
  } catch (error) {
    try {
      db.execSync('ROLLBACK');
    } catch {
      // SQLite already rolled back by itself after some errors. The first error is the one that matters.
    }
    throw error;
  }
};
