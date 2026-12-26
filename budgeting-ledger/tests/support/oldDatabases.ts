/**
 * Every table layout the app has ever had, taken from the git history of database/schema.ts, written out by
 * hand and never regenerated. A change of the tables in the app must not change this file: when a version
 * with new tables has been installed on a phone, add its layout as a new entry.
 *
 * The database is encrypted since 2026-04-23. Today's app cannot open the first four layouts' files if they
 * are older than that; they are here because the update code must not depend on it.
 */
import db from '@/database/connection';
import { createSheetsEraDb } from './sheetsEraDb';

const SETTINGS = 'CREATE TABLE settings (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, value TEXT);';
const SYNC_CONFIGS = `CREATE TABLE sync_configs (id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL, spreadsheetId TEXT,
  sheetName TEXT, lastSync TEXT, status TEXT DEFAULT 'inactive');`;
const SYNC_DELETIONS = 'CREATE TABLE sync_deletions (transactionId INTEGER PRIMARY KEY, deletedAt TEXT NOT NULL);';
const USERS = `CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT UNIQUE, avatar TEXT,
  theme TEXT DEFAULT 'system', monthStartDay INTEGER DEFAULT 1);`;
const PERIOD_BUDGETS = `CREATE TABLE budgets (id INTEGER PRIMARY KEY AUTOINCREMENT, categoryId INTEGER, amount REAL NOT NULL,
  period TEXT NOT NULL, startDate TEXT NOT NULL, FOREIGN KEY (categoryId) REFERENCES categories (id));`;
const BUDGETS = `CREATE TABLE budgets (id INTEGER PRIMARY KEY AUTOINCREMENT, categoryId INTEGER NOT NULL UNIQUE,
  amount REAL NOT NULL CHECK (amount >= 0), FOREIGN KEY (categoryId) REFERENCES categories(id));`;
const CATEGORIES = 'CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, emoji TEXT, name TEXT NOT NULL, type TEXT NOT NULL);';
const LOOSE_TRANSACTIONS = `CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, amount REAL NOT NULL, type TEXT NOT NULL,
  categoryId INTEGER, note TEXT, date TEXT NOT NULL, createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
  updatedAt TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (categoryId) REFERENCES categories (id));`;
const TRANSACTIONS = `CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, amount REAL NOT NULL CHECK (amount >= 0),
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')), categoryId INTEGER, note TEXT, date TEXT NOT NULL,
  createdAt TEXT DEFAULT CURRENT_TIMESTAMP, updatedAt TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (categoryId) REFERENCES categories (id));
  CREATE INDEX idx_transactions_date ON transactions(date);
  CREATE INDEX idx_transactions_categoryId ON transactions(categoryId);
  CREATE INDEX idx_transactions_type ON transactions(type);`;

export interface OldDatabase {
  version: string;
  create: () => void;
  /** It had a budgets table in today's form, so budgets must survive the update. */
  keepsBudgets: boolean;
  /** After the update nothing tells it apart from a new install. */
  endsLikeNewInstall: boolean;
}

const layout = (...sql: string[]) => () => db.execSync(sql.join('\n'));

export const OLD_DATABASES: OldDatabase[] = [
  {
    version: '2026-04-03, the first one',
    create: layout(
      'CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, emoji TEXT, name TEXT NOT NULL, type TEXT NOT NULL, color TEXT, budget REAL DEFAULT 0);',
      `CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, amount REAL NOT NULL, type TEXT NOT NULL, categoryId INTEGER,
        name TEXT, note TEXT, date TEXT NOT NULL, createdAt TEXT DEFAULT CURRENT_TIMESTAMP, updatedAt TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (categoryId) REFERENCES categories (id));`,
      PERIOD_BUDGETS, SETTINGS, SYNC_CONFIGS, USERS
    ),
    keepsBudgets: false,
    endsLikeNewInstall: false,
  },
  {
    version: '2026-04-03, second',
    create: layout(CATEGORIES, LOOSE_TRANSACTIONS, PERIOD_BUDGETS, SETTINGS, SYNC_CONFIGS, USERS),
    keepsBudgets: false,
    endsLikeNewInstall: false,
  },
  {
    version: '2026-04-05, first Google Sheets sync',
    create: layout(CATEGORIES, LOOSE_TRANSACTIONS, PERIOD_BUDGETS, SETTINGS, SYNC_CONFIGS, SYNC_DELETIONS, USERS),
    keepsBudgets: false,
    endsLikeNewInstall: false,
  },
  {
    version: '2026-04-19, without budgets',
    create: layout(CATEGORIES, TRANSACTIONS, SETTINGS, SYNC_CONFIGS, SYNC_DELETIONS),
    keepsBudgets: false,
    endsLikeNewInstall: true,
  },
  {
    version: '2026-04-21, v1.0',
    create: layout(CATEGORIES, TRANSACTIONS, SETTINGS, SYNC_CONFIGS, SYNC_DELETIONS, BUDGETS),
    keepsBudgets: true,
    endsLikeNewInstall: true,
  },
  { version: '2026-06-01, v1.1 with shared Sheets', create: createSheetsEraDb, keepsBudgets: true, endsLikeNewInstall: true },
  {
    version: '2026-12-26, Google Sheets removed',
    create: layout(CATEGORIES, TRANSACTIONS, SETTINGS, BUDGETS),
    keepsBudgets: true,
    endsLikeNewInstall: true,
  },
];

/** The same awkward but valid data for every layout; only columns all of them have. */
export const fillOldDatabase = ({ keepsBudgets }: OldDatabase): void => {
  db.execSync(`
    INSERT INTO categories (id, emoji, name, type) VALUES (1, '🍎', 'Groceries', 'expense'), (4, NULL, 'Salary', 'income'), (9, '👨‍👩‍👧', 'Kids ''n'' co', 'expense');
    INSERT INTO transactions (id, amount, type, categoryId, note, date, createdAt, updatedAt) VALUES
      (2, 12.34, 'expense', 1, 'first', '2026-04-10', '2026-04-10 08:00:00', NULL),
      (3, 0.1, 'expense', 9, '', '2026-04-11T23:59:59.999Z', NULL, '2026-04-11T23:59:59.999Z'),
      (8, 2000, 'income', 4, NULL, '2026-04-12', '2026-04-12T00:00:00.000Z', '2026-04-13T00:00:00.000Z'),
      (12, 5, 'expense', NULL, 'no category', '2026-04-14', '2026-04-14T00:00:00.000Z', '2026-04-14T00:00:00.000Z');
    INSERT INTO settings (key, value) VALUES ('monthStartDay', '15'), ('theme', 'light');
  `);
  if (keepsBudgets) db.execSync('INSERT INTO budgets (categoryId, amount) VALUES (1, 300), (9, 40.5)');
};
