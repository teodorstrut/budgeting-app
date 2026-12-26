import db from './connection';
import { householdRepository } from './repositories/householdRepository';
import { inTransaction } from './transaction';

/** Adds a column when it is missing, on a new install as well, so that every phone gets the same table. */
const addColumn = (table: 'categories' | 'transactions', column: string, type: string) => {
  const columns = db.getAllSync(`PRAGMA table_info(${table})`) as { name: string }[];
  if (!columns.some(({ name }) => name === column)) {
    db.execSync(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
};

/**
 * Sharing with a household (docs/v2/SCHEMA.md section 2). Nothing uses these before Phase 4.
 *
 * Only transactions and categories of the person themself are in the tables above; what comes from other
 * members stays in household_*. Those copies have no foreign keys on purpose: a transaction can arrive
 * before its category, and refusing it would stop the whole sync.
 */
const createHouseholdTables = () => {
  // Which cloud record this row is. Empty = never shared.
  addColumn('categories', 'remoteId', 'TEXT');
  addColumn('transactions', 'remoteId', 'TEXT');
  db.execSync('CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_remoteId ON categories(remoteId) WHERE remoteId IS NOT NULL;');
  db.execSync('CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_remoteId ON transactions(remoteId) WHERE remoteId IS NOT NULL;');

  // This phone's connection. No key, password or session here: those are in expo-secure-store.
  db.execSync(`
    CREATE TABLE IF NOT EXISTS household (
      id INTEGER PRIMARY KEY CHECK (id = 1), -- one household per phone
      projectId TEXT NOT NULL,
      apiKey TEXT NOT NULL,
      appId TEXT NOT NULL,
      ownerUid TEXT,
      ownerPublicKey TEXT,
      myUid TEXT,
      myEmail TEXT,
      myName TEXT,
      myRole TEXT CHECK (myRole IN ('owner', 'manager', 'member')),
      keyVersion INTEGER,
      status TEXT NOT NULL CHECK (status IN ('connected', 'restored', 'removed', 'disconnected', 'ended')),
      lastSyncAt TEXT,
      lastError TEXT
    );
  `);

  // The people. Someone who deleted their account has no email and no name.
  db.execSync(`
    CREATE TABLE IF NOT EXISTS household_members (
      uid TEXT PRIMARY KEY NOT NULL,
      email TEXT,
      displayName TEXT,
      role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'member')),
      status TEXT NOT NULL CHECK (status IN ('active', 'left', 'removed', 'deleted')),
      updatedAt TEXT
    );
  `);

  // The household's own category list, linked or not to a category of this phone.
  db.execSync(`
    CREATE TABLE IF NOT EXISTS household_categories (
      remoteId TEXT PRIMARY KEY NOT NULL,
      emoji TEXT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      budget REAL CHECK (budget >= 0), -- empty = no budget
      updatedAt TEXT
    );
  `);

  // Transactions of the other members.
  db.execSync(`
    CREATE TABLE IF NOT EXISTS household_transactions (
      memberUid TEXT NOT NULL,
      remoteId TEXT NOT NULL,
      remoteCategoryId TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0),
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      note TEXT,
      date TEXT NOT NULL, -- ISO date string
      updatedAt TEXT,
      PRIMARY KEY (memberUid, remoteId)
    );
  `);
  db.execSync('CREATE INDEX IF NOT EXISTS idx_household_transactions_date ON household_transactions(date);');
  db.execSync('CREATE INDEX IF NOT EXISTS idx_household_transactions_category ON household_transactions(remoteCategoryId);');

  // Own changes the cloud does not have yet. The content is read from transactions when it is sent.
  db.execSync(`
    CREATE TABLE IF NOT EXISTS household_outbox (
      remoteId TEXT PRIMARY KEY NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('save', 'withdraw')),
      queuedAt TEXT NOT NULL
    );
  `);

  // How far each member's transactions were read. Many can share one server time, hence the id.
  db.execSync(`
    CREATE TABLE IF NOT EXISTS sync_cursors (
      memberUid TEXT PRIMARY KEY NOT NULL,
      serverTime TEXT NOT NULL,
      lastRemoteId TEXT NOT NULL
    );
  `);
};

// Schema definitions
export const createTables = () => {
  // Categories table
  db.execSync(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emoji TEXT,
      name TEXT NOT NULL,
      type TEXT NOT NULL -- 'income' or 'expense'
    );
  `);

  // Transactions table
  db.execSync(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount REAL NOT NULL CHECK (amount >= 0),
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      categoryId INTEGER,
      note TEXT,
      date TEXT NOT NULL, -- ISO date string
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      updatedAt TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (categoryId) REFERENCES categories (id)
    );
  `);

  // Indexes for common query patterns
  db.execSync('CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);');
  db.execSync('CREATE INDEX IF NOT EXISTS idx_transactions_categoryId ON transactions(categoryId);');
  db.execSync('CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);');

  // Settings table (for app settings)
  db.execSync(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      value TEXT
    );
  `);

  // Budgets table — one budget per expense category.
  // Drop and recreate if the schema has changed (e.g. old table had a 'period' column).
  const budgetsColumns = db.getAllSync(`PRAGMA table_info(budgets)`) as Array<{ name: string }>;
  const hasLegacyPeriodColumn = budgetsColumns.some((col) => col.name === 'period');
  if (hasLegacyPeriodColumn) {
    db.execSync(`DROP TABLE IF EXISTS budgets;`);
  }
  db.execSync(`
    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      categoryId INTEGER NOT NULL UNIQUE,
      amount REAL NOT NULL CHECK (amount >= 0),
      FOREIGN KEY (categoryId) REFERENCES categories(id)
    );
  `);

  createHouseholdTables();
};

const seedData = () => {
  const categoryCount = db.getFirstSync('SELECT COUNT(*) AS count FROM categories');
  const categoriesAreEmpty = !categoryCount || categoryCount.count === 0;

  if (categoriesAreEmpty) {
    db.runSync(`INSERT INTO categories (emoji, name, type) VALUES (?, ?, ?)`, ['🍎', 'Groceries', 'expense']);
    db.runSync(`INSERT INTO categories (emoji, name, type) VALUES (?, ?, ?)`, ['🏠', 'Rent', 'expense']);
    db.runSync(`INSERT INTO categories (emoji, name, type) VALUES (?, ?, ?)`, ['💡', 'Utilities', 'expense']);
    db.runSync(`INSERT INTO categories (emoji, name, type) VALUES (?, ?, ?)`, ['🍽️', 'Dining Out', 'expense']);
    db.runSync(`INSERT INTO categories (emoji, name, type) VALUES (?, ?, ?)`, ['🚗', 'Transport', 'expense']);
  }
};

// Initialize database
export const initDatabase = () => {
  createTables();
  seedData();
};

// Clear all data and re-seed (for dev/reset purposes)
/** Erases everything but the settings, and forgets the household on this phone. All or nothing. */
export const resetAndReseed = () =>
  inTransaction(() => {
    // Delete in FK-safe order: budgets before the categories they point to
    db.execSync('DELETE FROM budgets;');
    db.execSync('DELETE FROM transactions;');
    db.execSync('DELETE FROM categories;');
    db.execSync(`DELETE FROM sqlite_sequence WHERE name IN ('transactions', 'categories', 'budgets');`);
    householdRepository.forget();
    seedData();
  });
