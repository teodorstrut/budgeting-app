import db from '../connection';
import type { HouseholdRole } from './householdRepository';

export interface HouseholdMember {
  uid: string;
  /** Empty for someone who deleted their account. */
  email: string | null;
  displayName: string | null;
  role: HouseholdRole;
  status: 'active' | 'left' | 'removed' | 'deleted';
  updatedAt: string | null;
}

export const householdMemberRepository = {
  /** Everyone, people who left included: their past transactions still need a name. */
  getAll: (): HouseholdMember[] =>
    db.getAllSync('SELECT uid, email, displayName, role, status, updatedAt FROM household_members ORDER BY uid') as HouseholdMember[],

  /** The cloud list is read in full every time, so it replaces the copy. Call it inside inTransaction. */
  replaceAll: (members: HouseholdMember[]): void => {
    db.runSync('DELETE FROM household_members');
    for (const m of members) {
      db.runSync(
        'INSERT INTO household_members (uid, email, displayName, role, status, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
        [m.uid, m.email, m.displayName, m.role, m.status, m.updatedAt]
      );
    }
  },
};
