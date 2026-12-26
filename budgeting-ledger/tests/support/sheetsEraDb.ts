/**
 * The database as the last version with Google Sheets sync left it (December 2026), written out by hand
 * and never regenerated: phones that update still have exactly this. Call freshDb({ schema: false }) first.
 */
import db from '@/database/connection';

export const createSheetsEraDb = (): void => {
  db.execSync(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, emoji TEXT, name TEXT NOT NULL, type TEXT NOT NULL);
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount REAL NOT NULL CHECK (amount >= 0),
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      categoryId INTEGER,
      note TEXT,
      date TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      updatedAt TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (categoryId) REFERENCES categories (id)
    );
    CREATE INDEX idx_transactions_date ON transactions(date);
    CREATE INDEX idx_transactions_categoryId ON transactions(categoryId);
    CREATE INDEX idx_transactions_type ON transactions(type);
    CREATE TABLE settings (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, value TEXT);
    CREATE TABLE sync_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL, spreadsheetId TEXT, sheetName TEXT,
      lastSync TEXT, status TEXT DEFAULT 'inactive'
    );
    CREATE TABLE sync_deletions (transactionId INTEGER PRIMARY KEY, deletedAt TEXT NOT NULL);
    CREATE TABLE budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      categoryId INTEGER NOT NULL UNIQUE,
      amount REAL NOT NULL CHECK (amount >= 0),
      FOREIGN KEY (categoryId) REFERENCES categories(id)
    );
    ALTER TABLE transactions ADD COLUMN ownerKey TEXT;
    ALTER TABLE transactions ADD COLUMN isReadOnly INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE categories ADD COLUMN ownerKey TEXT;
    ALTER TABLE categories ADD COLUMN isAdopted INTEGER NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX idx_transactions_foreign_key ON transactions(ownerKey, note) WHERE ownerKey IS NOT NULL;
  `);
};

/** Own rows, rows that came from the Sheet, deleted-row records, the connection and all of its settings. */
export const fillSheetsEraDb = (): void => {
  db.execSync(`
    INSERT INTO categories (id, emoji, name, type, ownerKey, isAdopted) VALUES
      (1, '🍎', 'Groceries', 'expense', NULL, 0),
      (4, NULL, 'Salary', 'income', NULL, 0),
      (7, '🎬', 'Adopted', 'expense', 'bob', 1),
      (9, '🎮', 'Not adopted', 'expense', 'bob', 0);
    INSERT INTO transactions (id, amount, type, categoryId, note, date, createdAt, updatedAt, ownerKey, isReadOnly) VALUES
      (2, 12.34, 'expense', 1, 'own', '2026-03-01', '2026-03-01 08:00:00', NULL, NULL, 0),
      (3, 0.1, 'expense', 7, 'own, adopted category', '2026-03-02T23:59:59.999Z', NULL, '2026-03-02T23:59:59.999Z', NULL, 0),
      (8, 2000, 'income', 4, NULL, '2026-03-03', '2026-03-03T00:00:00.000Z', '2026-03-04T00:00:00.000Z', NULL, 0),
      (11, 4.5, 'expense', 9, 'from the Sheet', '2026-03-05', '2026-03-05 10:00:00', '2026-03-05T10:00:00.000Z', 'bob', 1);
    INSERT INTO budgets (categoryId, amount) VALUES (1, 300), (7, 40.5);
    INSERT INTO sync_deletions (transactionId, deletedAt) VALUES (5, '2026-03-06T00:00:00.000Z'), (8, '2026-03-01T00:00:00.000Z');
    INSERT INTO sync_configs (provider, spreadsheetId, sheetName, lastSync, status) VALUES ('google', 'sheet-1', 'Tab', '2026-03-06T00:00:00.000Z', 'active');
    INSERT INTO settings (key, value) VALUES
      ('monthStartDay', '15'), ('theme', 'light'),
      ('googleSyncEnabled', '1'), ('googleSpreadsheetName', 'Budget'), ('googleSyncLastError', ''),
      ('googleSyncOwnerKey', 'me'), ('googleSyncSchemaVersion', '4'), ('googleAutoSyncEnabled', '1'),
      ('googleAutoSyncLastLocalDay', '2026-03-06'), ('googleAutoSyncLastRunAt', '2026-03-06T02:00:00.000Z'),
      ('categorySyncSpreadsheetId', 'sheet-1'), ('categorySyncSheetName', 'Categories'),
      ('categorySyncSpreadsheetName', 'Budget'), ('categorySyncLastExportAt', 'x'), ('categorySyncLastImportAt', 'y');
  `);
};
