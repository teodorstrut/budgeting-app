import * as SecureStore from 'expo-secure-store';
import db from './connection';

/** Where the removed Google Sheets sync kept the Google sign-in. */
const GOOGLE_SECURE_KEYS = [
  'googleAccessToken',
  'googleAccessTokenExpiry',
  'googleRefreshToken',
  'googleAccountEmail',
  'googleAccountName',
];

const hasTable = (name: string): boolean =>
  db.getFirstSync(`SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]) !== null;

const hasColumn = (table: 'transactions' | 'categories', column: string): boolean =>
  (db.getAllSync(`PRAGMA table_info(${table})`) as { name: string }[]).some(({ name }) => name === column);

const forgetGoogleSignIn = async (): Promise<boolean> => {
  try {
    for (const key of GOOGLE_SECURE_KEYS) await SecureStore.deleteItemAsync(key);
    return true;
  } catch {
    return false;
  }
};

/**
 * One-time clean-up on a phone that had a version with Google Sheets sync (removed in December 2026).
 * No transaction, category or budget is deleted: rows that came from the Sheet become ordinary rows,
 * because nothing else in the app knows the difference any more, and a backup then contains them too.
 *
 * The table `sync_configs` is the marker: it goes last, and only when the Google sign-in is really gone,
 * so an interrupted clean-up runs again on the next start. New installs never have it. The columns
 * ownerKey, isReadOnly and isAdopted stay in an old database, empty and unused.
 */
export const removeSheetsLeftovers = async (): Promise<void> => {
  if (!hasTable('sync_configs')) return;
  const signInForgotten = await forgetGoogleSignIn();

  db.execSync('BEGIN IMMEDIATE');
  try {
    db.execSync('DROP INDEX IF EXISTS idx_transactions_foreign_key');
    // An install that skipped versions may have the marker table but not these columns.
    if (hasColumn('transactions', 'isReadOnly')) {
      db.execSync('UPDATE transactions SET ownerKey = NULL, isReadOnly = 0 WHERE ownerKey IS NOT NULL OR isReadOnly <> 0');
    }
    if (hasColumn('categories', 'isAdopted')) {
      db.execSync('UPDATE categories SET ownerKey = NULL, isAdopted = 0 WHERE ownerKey IS NOT NULL OR isAdopted <> 0');
    }
    db.execSync(`DELETE FROM settings WHERE key LIKE 'google%' OR key LIKE 'categorySync%'`);
    db.execSync('DROP TABLE IF EXISTS sync_deletions');
    if (signInForgotten) db.execSync('DROP TABLE sync_configs');
    db.execSync('COMMIT');
  } catch (error) {
    db.execSync('ROLLBACK');
    throw error;
  }
};
