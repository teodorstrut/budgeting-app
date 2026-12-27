import { householdMemberRepository } from '../../database/repositories/householdMemberRepository';
import { householdRepository, type Household } from '../../database/repositories/householdRepository';
import type { JoinRequest, MemberRole } from './householdActions';
import { checkCode, encryptHouseholdKey, keysFromWords } from './keys';
import { householdSecrets } from './secrets';
import { openConnection, stopSharing } from './session';
import { TransportError } from './syncTransport';

const cloudOfHousehold = async () => (await openConnection()).cloud();

/** The digits that the other phone must show as well. */
export const codeOfRequest = ({ uid, publicKey }: JoinRequest): Promise<string> => {
  const { projectId, ownerPublicKey } = householdRepository.get() as Household;
  return checkCode(projectId, uid, ownerPublicKey as string, publicKey);
};

/** Hands the household key to the phone that asked. Somebody who only changed phones keeps their role. */
export const approve = async (request: JoinRequest): Promise<void> => {
  const { projectId } = householdRepository.get() as Household;
  const words = await householdSecrets.get('words');
  if (!words) throw new TransportError('failed', 'the six words are not on this phone');
  const { householdKey, owner } = await keysFromWords(words, projectId);
  const known = householdMemberRepository.getAll().find((member) => member.uid === request.uid && member.status === 'active');
  const role = known?.role === 'manager' ? 'manager' : 'member';
  await (await cloudOfHousehold()).approve(request, role, encryptHouseholdKey(householdKey, request.uid, owner.secretKey, request.publicKey));
};

export const decline = async (uid: string): Promise<void> => (await cloudOfHousehold()).decline(uid);
export const setRole = async (uid: string, role: MemberRole): Promise<void> => (await cloudOfHousehold()).setRole(uid, role);
export const removeMember = async (uid: string): Promise<void> => (await cloudOfHousehold()).remove(uid);

export const leaveHousehold = async (): Promise<void> => {
  await (await cloudOfHousehold()).leave();
  await stopSharing('disconnected');
};
