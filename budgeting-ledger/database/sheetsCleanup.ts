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

/** Columns that said whose a row was. Nothing reads them any more. */
const SHEETS_COLUMNS = [
  ['transactions', 'ownerKey'],
  ['transactions', 'isReadOnly'],
  ['categories', 'ownerKey'],
  ['categories', 'isAdopted'],
] as const;

const hasTable = (name: string): boolean =>
  db.getFirstSync(`SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]) !== null;

const hasColumn = (table: string, column: string): boolean =>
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
 * because the columns that marked them go. Afterwards the tables are the same as on a new install.
 *
 * The table `sync_configs` is the marker: it goes last, and only when the Google sign-in is really gone,
 * so an interrupted clean-up runs again on the next start. New installs never have it.
 */
export const removeSheetsLeftovers = async (): Promise<void> => {
  if (!hasTable('sync_configs')) return;
  const signInForgotten = await forgetGoogleSignIn();

  db.execSync('BEGIN IMMEDIATE');
  try {
    // Before the columns: SQLite refuses to drop a column that an index uses.
    db.execSync('DROP INDEX IF EXISTS idx_transactions_foreign_key');
    // An install that skipped versions may lack some columns, and a repeated clean-up has none left.
    for (const [table, column] of SHEETS_COLUMNS) {
      if (hasColumn(table, column)) db.execSync(`ALTER TABLE ${table} DROP COLUMN ${column}`);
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
