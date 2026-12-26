import db from '../connection';
import { buildSetClause } from './queryHelpers';

export type HouseholdRole = 'owner' | 'manager' | 'member';
/**
 * `restored`: the household came with a backup, and the person still has to sign in. `disconnected`: the
 * person left, or deleted their account. `removed` and `ended`: somebody else decided it.
 */
export type HouseholdStatus = 'connected' | 'restored' | 'removed' | 'disconnected' | 'ended';

/** This phone's household. Nothing here is secret; keys and the session are in expo-secure-store. */
export interface Household {
  projectId: string;
  apiKey: string;
  appId: string;
  ownerUid: string | null;
  ownerPublicKey: string | null;
  myUid: string | null;
  myEmail: string | null;
  myName: string | null;
  myRole: HouseholdRole | null;
  keyVersion: number | null;
  status: HouseholdStatus;
  lastSyncAt: string | null;
  lastError: string | null;
}

const COLUMNS = [
  'projectId', 'apiKey', 'appId', 'ownerUid', 'ownerPublicKey', 'myUid', 'myEmail', 'myName', 'myRole',
  'keyVersion', 'status', 'lastSyncAt', 'lastError',
] as const;

const HOUSEHOLD_TABLES = [
  'household', 'household_members', 'household_categories', 'household_transactions', 'household_outbox', 'sync_cursors',
] as const;

export const householdRepository = {
  get: (): Household | null =>
    db.getFirstSync(`SELECT ${COLUMNS.join(', ')} FROM household WHERE id = 1`) as Household | null,

  /** Stores the household of this phone. There is only one, so an earlier one is replaced completely. */
  save: (household: Pick<Household, 'projectId' | 'apiKey' | 'appId' | 'status'> & Partial<Household>): void => {
    db.runSync(
      `INSERT OR REPLACE INTO household (id, ${COLUMNS.join(', ')}) VALUES (1, ${COLUMNS.map(() => '?').join(', ')})`,
      COLUMNS.map((column) => household[column] ?? null)
    );
  },

  /** Changes the given fields only. A field that is undefined is left alone; null empties it. */
  update: (patch: Partial<Household>): void => {
    const { clause, values } = buildSetClause(patch as Record<string, unknown>);
    if (!clause) return;
    db.runSync(`UPDATE household SET ${clause} WHERE id = 1`, values);
  },

  /**
   * Forgets the household on this phone: the connection, the copies of other people's data, what was still
   * to be sent, and which own rows were shared. The person's own rows stay. Call it inside inTransaction.
   */
  forget: (): void => {
    for (const table of HOUSEHOLD_TABLES) db.runSync(`DELETE FROM ${table}`);
    db.runSync('UPDATE categories SET remoteId = NULL WHERE remoteId IS NOT NULL');
    db.runSync('UPDATE transactions SET remoteId = NULL WHERE remoteId IS NOT NULL');
  },
};
