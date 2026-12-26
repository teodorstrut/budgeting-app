import Constants from 'expo-constants';
import { backupRepository, InHouseholdError } from '../database/repositories/backupRepository';
import { DatabaseBusyError } from '../database/transaction';
import {
  BACKUP_APP,
  CURRENT_FORMAT_VERSION,
  serializeBackup,
  validateBackup,
  type BackupFile,
  type BackupRejection,
  type BackupSettings,
  type BackupSummary,
} from '../utils/backupFormat';
import { householdChanges } from './household/changes';
import { toLocalDateString } from '../utils/monthUtils';

export interface CreatedBackup {
  /** Suggested file name, with the local date. */
  name: string;
  text: string;
  summary: BackupSummary;
}

export interface CurrentSummary extends BackupSettings {
  categories: number;
  budgets: number;
  transactions: number;
}

export type ImportPreview =
  | { ok: true; file: BackupFile; summary: BackupSummary; current: CurrentSummary }
  | BackupRejection;

/** The preferences as the app itself reads them: a missing or impossible value is the default. */
const readPreferences = (stored: { monthStartDay: string | null; theme: string | null }): BackupSettings => {
  const day = Number(stored.monthStartDay);
  return {
    monthStartDay: Number.isInteger(day) && day >= 1 && day <= 28 ? day : 1,
    theme: stored.theme === 'light' || stored.theme === 'dark' ? stored.theme : null,
  };
};

const reasonFor = (error: unknown): BackupRejection['reason'] => {
  if (error instanceof InHouseholdError) return 'in-household';
  return error instanceof DatabaseBusyError ? 'busy' : 'failed';
};

export const backupService = {
  /**
   * Everything the person has, as the text of a backup file. Throws rather than returning a file that this
   * app would refuse to import: a backup that cannot be restored is worse than none.
   */
  createBackup: (now: Date = new Date()): CreatedBackup => {
    const { household, categories, budgets, transactions, ...stored } = backupRepository.readSnapshot();
    const text = serializeBackup({
      app: BACKUP_APP,
      formatVersion: CURRENT_FORMAT_VERSION,
      exportedAt: now.toISOString(),
      appVersion: Constants.expoConfig?.version ?? 'unknown',
      counts: { categories: categories.length, budgets: budgets.length, transactions: transactions.length },
      settings: readPreferences(stored),
      household,
      categories,
      budgets,
      transactions,
    });
    const check = validateBackup(text);
    if (!check.ok) throw new Error(`Some of the data cannot be backed up (${check.detail}).`);
    return {
      name: `budgeting-ledger-backup-${toLocalDateString(now)}.json`,
      text,
      summary: check.summary,
    };
  },

  /** Checks a file and compares it with this phone. Changes nothing. */
  previewImport: (text: string): ImportPreview => {
    if (backupRepository.isInHousehold()) {
      return { ok: false, reason: 'in-household', detail: new InHouseholdError().message };
    }
    const result = validateBackup(text);
    if (!result.ok) return result;
    const { monthStartDay, theme, ...counts } = backupRepository.getCurrent();
    return { ...result, current: { ...counts, ...readPreferences({ monthStartDay, theme }) } };
  },

  /** Replaces everything with a file from previewImport, or changes nothing and says why. */
  applyImport: (file: BackupFile): { ok: true } | BackupRejection => {
    try {
      backupRepository.replaceAll(file);
      householdChanges.notify();
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: reasonFor(error), detail: (error as Error).message };
    }
  },
};
