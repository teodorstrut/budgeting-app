import type { HouseholdMember } from '../../database/repositories/householdMemberRepository';
import type { SyncCursor } from '../../database/repositories/syncCursorRepository';

/**
 * The connection to the household's cloud, for one signed-in person. It carries encrypted texts only, so
 * it cannot leak anything readable. firestoreTransport.ts is the real one. Tests use one in memory, and one
 * set of tests runs against both (tests/services/household/transportContract.ts).
 *
 * Every time is text with all digits the server has ("2026-12-26T10:00:00.123456000Z"): cut to
 * milliseconds, two different times could look the same. As text they sort correctly.
 */
export interface SyncTransport {
  getHousehold(): Promise<CloudHousehold>;
  /** Also answers people who are no longer members, so their phone can say what happened. */
  getHouseholdStatus(): Promise<CloudHouseholdStatus>;
  /** Everybody, people who left included. */
  getMembers(): Promise<CloudMember[]>;
  /** All of them. One that is missing was deleted. */
  getCategories(): Promise<CloudCategory[]>;
  /**
   * One person's transactions after the bookmark, oldest change first, at most `limit` (up to MAX_BATCH).
   * Fewer than `limit` means that these were the last ones.
   */
  getTransactions(memberUid: string, after: SyncCursor | null, limit: number): Promise<CloudTransaction[]>;
  /**
   * Saves or withdraws the person's own transactions, up to MAX_BATCH, all or nothing. Sending the same ones
   * twice is harmless. Never call it again before the first call has finished: the times could then arrive
   * out of order, and another phone would skip some of them.
   */
  sendTransactions(changes: TransactionChange[]): Promise<void>;
}

/** Firestore writes at most 500 documents in one step. */
export const MAX_BATCH = 500;

export interface CloudHousehold {
  ownerUid: string;
  ownerPublicKey: string;
  monthStartDay: number;
  keyVersion: number;
  keyCheck: string;
}

export interface CloudHouseholdStatus {
  keyVersion: number;
  endedAt: string | null;
}

export interface CloudMember extends HouseholdMember {
  updatedAt: string;
  /** This person's withdrawal marks before this time are gone. A phone with an older bookmark reads all again. */
  deletionsClearedBefore: string | null;
  /** The owner deleted this former member's transactions. */
  transactionsDeletedAt: string | null;
}

export interface CloudCategory {
  remoteId: string;
  encryptedData: string;
  updatedAt: string;
}

export interface TransactionChange {
  remoteId: string;
  /** Null: withdrawn. Only the id stays in the cloud. */
  encryptedData: string | null;
}

export interface CloudTransaction extends TransactionChange {
  /** With `remoteId` the bookmark after this one. */
  serverTime: string;
}

/**
 * `offline`: no connection, try again later. `refused`: the security rules said no, for example to somebody
 * who was removed. `failed`: anything else.
 */
export type TransportFailure = 'offline' | 'refused' | 'failed';

export class TransportError extends Error {
  constructor(
    readonly reason: TransportFailure,
    message: string
  ) {
    super(message);
  }
}
