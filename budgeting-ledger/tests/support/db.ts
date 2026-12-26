/**
 * Test database for Jest (Phase 0, step 0.2 of docs/v2/PLAN.md).
 *
 * The app talks to SQLite only through the four synchronous methods of the
 * wrapper in database/connection.ts (execSync, runSync, getAllSync,
 * getFirstSync). This file provides the same four methods over an in-memory
 * better-sqlite3 database, so repositories and services run real SQL against
 * the real schema.
 *
 * How it is wired: tests/support/setup.ts mocks 'database/connection' so that its
 * default export is `testConnection` below. `freshDb()` gives the current test
 * a new empty database; call it in `beforeEach`.
 *
 * Behaviour copied from expo-sqlite (node_modules/expo-sqlite/src/paramUtils.ts):
 *   - booleans are bound as 1 and 0
 *   - undefined and null are bound as NULL
 *   - parameters can be an array, several loose values, or an object
 *   - getFirstSync returns null when no row matches
 *   - runSync returns { lastInsertRowId, changes } as plain numbers
 * Known difference: the tests run without SQLCipher, so PRAGMA key is not
 * exercised here.
 */
import Database from 'better-sqlite3';

type BindValue = string | number | null | undefined | boolean | Uint8Array | ArrayBuffer;
type BindParams = BindValue[] | Record<string, BindValue>;

const toDriverValue = (value: BindValue): string | number | null | Uint8Array => {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value ?? null;
};

/** Same rules as expo-sqlite's normalizeParams, shaped for better-sqlite3. */
const normalizeParams = (params: unknown[]): unknown[] | [Record<string, unknown>] => {
  let bind: unknown = params.length > 1 ? params : params[0];
  if (bind == null) bind = [];
  if (typeof bind !== 'object' || bind instanceof ArrayBuffer || ArrayBuffer.isView(bind)) {
    bind = [bind];
  }
  if (Array.isArray(bind)) {
    return bind.map((v) => toDriverValue(v as BindValue));
  }
  // Named parameters: expo-sqlite takes the prefix ($, : or @) in the key,
  // better-sqlite3 takes it without.
  const named: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(bind as Record<string, BindValue>)) {
    named[key.replace(/^[$:@]/, '')] = toDriverValue(value);
  }
  return [named];
};

export interface TestDb {
  execSync: (sql: string) => void;
  runSync: (sql: string, ...params: unknown[]) => { lastInsertRowId: number; changes: number };
  getAllSync: (sql: string, ...params: unknown[]) => any[];
  getFirstSync: (sql: string, ...params: unknown[]) => any | null;
  /** Test-only: closes the underlying database. */
  close: () => void;
}

/**
 * Runs a database call and makes sure any error it throws is an `Error` of the current test realm.
 *
 * better-sqlite3 is a native addon. Node loads an addon once per process and it keeps the error class
 * it was first given, which belongs to the Jest sandbox of whichever test file loaded it first. In every
 * later test file in the same process, its errors are therefore NOT `instanceof Error` here, and app
 * code that does `error instanceof Error ? error.message : 'An unexpected error occurred.'` shows the
 * generic text. Which file loads it first depends on how Jest schedules workers, so this showed up as a
 * failure on one machine and not another (`jest -i` reproduces it). expo-sqlite, in the app, throws
 * real Errors, so re-creating them here matches production. Message and code are kept.
 */
const asLocalError = (thrown: unknown): unknown => {
  if (thrown instanceof Error) return thrown;
  if (typeof thrown === 'object' && thrown !== null && 'message' in thrown) {
    const source = thrown as { message: unknown; code?: unknown };
    const error = new Error(String(source.message)) as Error & { code?: unknown };
    if (source.code !== undefined) error.code = source.code;
    return error;
  }
  return thrown; // something that is not an error-like object: pass it through, as the app would see it
};

const guard = <T>(call: () => T): T => {
  try {
    return call();
  } catch (thrown) {
    throw asLocalError(thrown);
  }
};

/** Creates an empty in-memory database with the same API as the app's wrapper. */
export const createTestDb = (): TestDb => {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');

  return {
    execSync: (sql) =>
      guard(() => {
        raw.exec(sql);
      }),
    runSync: (sql, ...params) =>
      guard(() => {
        const result = raw.prepare(sql).run(...(normalizeParams(params) as []));
        return { lastInsertRowId: Number(result.lastInsertRowid), changes: result.changes };
      }),
    getAllSync: (sql, ...params) =>
      guard(() => {
        const statement = raw.prepare(sql);
        // Statements that return no columns (INSERT, PRAGMA key = ...) cannot be
        // read with all(); expo-sqlite returns an empty list for them.
        if (!statement.reader) {
          statement.run(...(normalizeParams(params) as []));
          return [];
        }
        return statement.all(...(normalizeParams(params) as []));
      }),
    getFirstSync: (sql, ...params) =>
      guard(() => {
        const statement = raw.prepare(sql);
        if (!statement.reader) {
          statement.run(...(normalizeParams(params) as []));
          return null;
        }
        return statement.get(...(normalizeParams(params) as [])) ?? null;
      }),
    close: () => {
      if (raw.open) raw.close();
    },
  };
};

let current: TestDb | null = null;

const requireCurrent = (): TestDb => {
  if (!current) {
    throw new Error('No test database. Call freshDb() in beforeEach before using the database.');
  }
  return current;
};

/**
 * What 'database/connection' exports as its default during tests: the same
 * forwarding shape as production, pointing at whichever database freshDb()
 * created last.
 */
export const testConnection = {
  execSync: (sql: string) => requireCurrent().execSync(sql),
  runSync: (sql: string, ...params: unknown[]) => requireCurrent().runSync(sql, ...params),
  getAllSync: (sql: string, ...params: unknown[]) => requireCurrent().getAllSync(sql, ...params),
  getFirstSync: (sql: string, ...params: unknown[]) => requireCurrent().getFirstSync(sql, ...params),
};

export interface FreshDbOptions {
  /** Create the production tables. Default true. */
  schema?: boolean;
  /** Insert the five default categories (only when `schema` is true). Default true. */
  seed?: boolean;
}

/**
 * Replaces the current test database with a new empty one and, by default,
 * builds it with the real production code: `createTables()` and the seed data,
 * exactly as `initDatabase()` does at app start.
 */
export const freshDb = (options: FreshDbOptions = {}): TestDb => {
  const { schema = true, seed = true } = options;
  if (current) current.close();
  current = createTestDb();

  if (schema) {
    // Required lazily: schema.ts imports 'database/connection', which is mocked
    // to use this module, so a top-level import would be circular.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createTables, initDatabase } = require('@/database/schema');
    if (seed) initDatabase();
    else createTables();
  }
  return current;
};

/** Closes the current test database. Called from the global afterEach. */
export const closeDb = (): void => {
  if (current) {
    current.close();
    current = null;
  }
};

/**
 * Fault injection for all-or-nothing tests: counts every statement that goes through the connection
 * from now on and makes the ones `shouldFail` picks throw instead of running. `index` starts at 1.
 * Undone by restore() or by the global afterEach (jest.restoreAllMocks).
 */
export const injectFault = (shouldFail: (index: number, sql: string) => boolean, message = 'injected fault') => {
  const statements: string[] = [];
  const spies = (['execSync', 'runSync', 'getAllSync', 'getFirstSync'] as const).map((method) => {
    const original = testConnection[method] as (sql: string, ...params: unknown[]) => any;
    return jest.spyOn(testConnection, method).mockImplementation((sql: string, ...params: unknown[]) => {
      statements.push(sql);
      if (shouldFail(statements.length, sql)) throw new Error(message);
      return original(sql, ...params);
    });
  });
  return { statements, restore: () => spies.forEach((spy) => spy.mockRestore()) };
};
