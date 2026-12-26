import type { HouseholdMember } from '../../database/repositories/householdMemberRepository';
import type { HouseholdRole } from '../../database/repositories/householdRepository';

/**
 * What people do with a household in its cloud: create it, join, approve, remove, leave, reset the key, end
 * it (docs/v2/tech/phase-4-membership.md). firestoreActions.ts is the real one. Tests use one in memory, and
 * one set of tests runs against both (tests/services/household/actionsContract.ts).
 *
 * Failures are the TransportErrors of syncTransport.ts. The security rules decide who may do what: anybody
 * else gets `refused`. Actions marked "repeatable" may stop halfway and are simply called again.
 */
export interface HouseholdActions {
  /**
   * The person becomes the owner. Refused if the project already has a household. Only the same owner with the
   * same key may call it again, in case the answer got lost the first time.
   */
  createHousehold(household: NewHousehold): Promise<void>;

  /** The person's own entry, or null for somebody who was never approved. */
  getMyMembership(): Promise<Membership | null>;
  /** Asks to join, or for the key on a new phone. Replaces an earlier request. Needs a confirmed email address. */
  askToJoin(request: { displayName: string; publicKey: string }): Promise<void>;
  /** Null: there is none. Without a membership that means the owner declined. */
  getMyRequest(): Promise<JoinRequest | null>;
  withdrawMyRequest(): Promise<void>;
  /** The person stays in the list as "left". The owner can only do this after the end. */
  leave(): Promise<void>;
  /**
   * Repeatable. Clears the person's name, email and request, and deletes everything they shared. The sign-in
   * account must go last, because nothing else works without it. The owner can only do this after the end.
   */
  deleteMyData(): Promise<void>;

  /** Oldest first. Only the owner, like everything below. */
  getJoinRequests(): Promise<JoinRequest[]>;
  /**
   * `encryptedKey` is the household key for the phone that made `request.publicKey`. For a person who is
   * still a member and only has a new phone, pass the role they have.
   */
  approve(request: JoinRequest, role: MemberRole, encryptedKey: string): Promise<void>;
  decline(uid: string): Promise<void>;
  setRole(uid: string, role: MemberRole): Promise<void>;
  remove(uid: string): Promise<void>;

  /** What somebody has shared, without what they withdrew. */
  countTransactions(uid: string): Promise<number>;
  /** Repeatable. Only for people who are no longer members. Other phones then drop their copies. */
  deleteTransactionsOf(uid: string): Promise<void>;

  /**
   * The new key. `keyVersion` is the old number plus one. With the same key it can be called again; another key
   * under a number that is taken is refused.
   */
  startKeyReset(key: { keyVersion: number; keyCheck: string; ownerPublicKey: string }): Promise<void>;
  /** The household is over for everyone. This cannot be taken back. */
  markAsEnded(): Promise<void>;
  /** Repeatable. The second half of a reset and of the end: removes everybody and deletes everything shared. */
  removeEverythingShared(): Promise<void>;
}

export type MemberRole = Exclude<HouseholdRole, 'owner'>;

export interface NewHousehold {
  displayName: string;
  monthStartDay: number;
  keyCheck: string;
  ownerPublicKey: string;
}

export interface Membership {
  role: HouseholdRole;
  status: HouseholdMember['status'];
  /** The household key for the phone that was approved last. The owner has none: they have the six words. */
  encryptedKey: string | null;
}

export interface JoinRequest {
  uid: string;
  email: string;
  displayName: string;
  publicKey: string;
  createdAt: string;
}

/**
 * The rules may look up 20 documents for one step, and each person needs one. 17 worked and 18 did not
 * (docs/v2/tech/phase-2-spike.md 3.3), so this leaves room.
 */
export const MAX_PEOPLE_AT_ONCE = 10;
