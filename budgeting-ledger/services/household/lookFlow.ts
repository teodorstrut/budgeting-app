import { householdMemberRepository } from '../../database/repositories/householdMemberRepository';
import { householdRepository, type Household } from '../../database/repositories/householdRepository';
import { inTransaction } from '../../database/transaction';
import { householdChanges } from './changes';
import { connect } from './connection';
import type { JoinRequest } from './householdActions';
import { isRightKey } from './keys';
import { householdSecrets } from './secrets';
import { stopSharing } from './session';
import { checkProject } from './setupCheck';
import type { TransportError } from './syncTransport';
import { unfinishedAction } from './unfinished';

/**
 * What stops this phone from sharing although it is in a household. Kept in `household.lastError`.
 * `key`: it has no key, or the wrong one. `not-found`: the project is gone.
 */
export type HouseholdTrouble = 'signed-out' | 'key' | 'not-found';

/** Only the owner gets these, because only the owner may read them. */
export interface HouseholdNews {
  requests: JoinRequest[];
  /** How many transactions people who are no longer members still have in the cloud. */
  shared: Record<string, number>;
}
const NOTHING: HouseholdNews = { requests: [], shared: {} };

const trouble = (lastError: HouseholdTrouble): HouseholdNews => {
  householdRepository.update({ lastError });
  householdChanges.notify();
  return NOTHING;
};

const readHousehold = async (row: Household): Promise<HouseholdNews> => {
  const cloud = (await connect(row)).cloud();
  const { keyVersion, endedAt } = await cloud.getHouseholdStatus();
  if (endedAt) {
    await stopSharing('ended', { unasked: true });
    return NOTHING;
  }
  const mine = await cloud.getMyMembership();
  const isOwner = mine?.role === 'owner';
  // A reset removes everybody. The number of the key tells it apart from a removal, also while it is still running.
  if (!isOwner && keyVersion !== row.keyVersion) {
    await stopSharing('removed', { reason: 'key-reset', unasked: true });
    return NOTHING;
  }
  if (mine?.status !== 'active') {
    await stopSharing('removed', { unasked: true });
    return NOTHING;
  }
  const [household, members] = [await cloud.getHousehold(), await cloud.getMembers()];
  inTransaction(() => {
    householdMemberRepository.replaceAll(members);
    householdRepository.update({ myRole: mine.role, myName: members.find((m) => m.uid === row.myUid)?.displayName ?? row.myName, lastError: null });
  });
  if (!isRightKey((await householdSecrets.get('key')) ?? '', household.keyCheck)) return trouble('key');

  const news: HouseholdNews = { requests: [], shared: {} };
  if (isOwner) {
    news.requests = await cloud.getJoinRequests();
    for (const { uid, status } of members) {
      if (status === 'left' || status === 'removed') news.shared[uid] = await cloud.countTransactions(uid);
    }
  }
  householdChanges.setRequests(news.requests.length);
  return news;
};

/**
 * Asks the cloud how things stand, and does on this phone what follows from the answer: people, roles, and the
 * end of sharing after a removal, a reset or the end of the household. Runs when the app opens and on the
 * household screen. Throws without the internet; then nothing has changed.
 */
export const lookAtHousehold = async (): Promise<HouseholdNews> => {
  const row = householdRepository.get();
  if (row?.status !== 'connected') return NOTHING;
  const connection = await connect(row);
  if (!connection.person()) return trouble('signed-out');
  // Halfway through a reset or the end, the answers would be misleading.
  if (unfinishedAction.get()) return NOTHING;
  try {
    return await readHousehold(row);
  } catch (error) {
    if ((error as TransportError).reason !== 'refused') throw error;
    // A sign-in that is no longer valid and a deleted project are refused as well.
    if (!connection.person()) return trouble('signed-out');
    const { project, database } = await checkProject(row);
    if (project === 'wrong-key' || database === 'missing') return trouble('not-found');
    throw error;
  }
};
