/**
 * The real database/connection.ts (every other test replaces it with the in-memory test
 * database, see tests/support/setup.ts). The native parts are replaced with fakes:
 * expo-sqlite, expo-secure-store and expo-crypto. That the encryption itself works is
 * not tested here (no SQLCipher in Jest); it is checked once by hand on a device
 * (docs/v2/tech/phase-0-testing.md, section 5.3).
 */
const mockSecureStore = new Map<string, string>();
const mockGetItem = jest.fn(async (key: string) => mockSecureStore.get(key) ?? null);
const mockSetItem = jest.fn(async (key: string, value: string) => {
  mockSecureStore.set(key, value);
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => mockGetItem(key),
  setItemAsync: (key: string, value: string) => mockSetItem(key, value),
}));
jest.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => bytes.fill(171), // 0xab
}));

const mockNative = {
  execSync: jest.fn(),
  runSync: jest.fn(() => ({ lastInsertRowId: 7, changes: 1 })),
  getAllSync: jest.fn(() => [{ a: 1 }]),
  getFirstSync: jest.fn(() => ({ a: 1 })),
};
const mockOpenDatabaseSync = jest.fn((_name: string) => mockNative);
jest.mock('expo-sqlite', () => ({ openDatabaseSync: (name: string) => mockOpenDatabaseSync(name) }));

type ConnectionModule = typeof import('@/database/connection');

/** Loads a fresh copy of the real module (its connection state starts empty), on the given platform. */
const loadConnection = (os: 'ios' | 'web' = 'ios'): ConnectionModule => {
  let loaded!: ConnectionModule;
  jest.isolateModules(() => {
    // The module checks Platform.OS when it loads, and isolateModules gives it its own react-native.
    const { Platform } = jest.requireActual('react-native');
    jest.replaceProperty(Platform, 'OS', os);
    loaded = jest.requireActual('@/database/connection');
  });
  return loaded;
};

const KEY_STORE_NAME = 'db_encryption_key';

describe('database/connection (native platform)', () => {
  beforeEach(() => {
    mockSecureStore.clear();
    jest.clearAllMocks();
    mockGetItem.mockImplementation(async (key: string) => mockSecureStore.get(key) ?? null);
  });

  it('refuses to be used before the connection is opened', () => {
    const { default: db } = loadConnection();
    expect(() => db.execSync('SELECT 1')).toThrow('Database not yet initialized');
    expect(() => db.runSync('SELECT 1')).toThrow('Database not yet initialized');
    expect(() => db.getAllSync('SELECT 1')).toThrow('Database not yet initialized');
    expect(() => db.getFirstSync('SELECT 1')).toThrow('Database not yet initialized');
  });

  it('opens budgeting.db, applies the key first, then turns foreign keys on', async () => {
    const { initDbConnection } = loadConnection();
    await initDbConnection();
    expect(mockOpenDatabaseSync).toHaveBeenCalledWith('budgeting.db');
    expect(mockNative.execSync.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      `PRAGMA key = "x'${'ab'.repeat(32)}'";`,
      'PRAGMA foreign_keys = ON;',
    ]);
  });

  it('generates a 256-bit key once, stores it in secure storage, and reuses it', async () => {
    await loadConnection().initDbConnection();
    expect(mockSecureStore.get(KEY_STORE_NAME)).toBe('ab'.repeat(32));
    expect(mockSetItem).toHaveBeenCalledTimes(1);

    mockSecureStore.set(KEY_STORE_NAME, 'cd'.repeat(32));
    mockNative.execSync.mockClear();
    await loadConnection().initDbConnection();
    expect(mockSetItem).toHaveBeenCalledTimes(1); // nothing new stored
    expect(mockNative.execSync).toHaveBeenCalledWith(`PRAGMA key = "x'${'cd'.repeat(32)}'";`);
  });

  it('forwards the four database calls to the native connection once it is open', async () => {
    const { default: db, initDbConnection } = loadConnection();
    await initDbConnection();
    db.execSync('A');
    expect(mockNative.execSync).toHaveBeenCalledWith('A');
    expect(db.runSync('B', [1])).toEqual({ lastInsertRowId: 7, changes: 1 });
    expect(mockNative.runSync).toHaveBeenCalledWith('B', [1]);
    expect(db.getAllSync('C')).toEqual([{ a: 1 }]);
    expect(db.getFirstSync('D')).toEqual({ a: 1 });
  });

  it('is safe to call twice: the database is opened only once', async () => {
    const { initDbConnection } = loadConnection();
    await initDbConnection();
    await initDbConnection();
    expect(mockOpenDatabaseSync).toHaveBeenCalledTimes(1);
  });

  it('carries on unencrypted, with a warning, when the key cannot be read or applied', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockGetItem.mockRejectedValueOnce(new Error('keystore unavailable'));
    const { default: db, initDbConnection } = loadConnection();
    await expect(initDbConnection()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Encryption setup failed'), expect.any(Error));
    // The database is still open and foreign keys are still on.
    expect(mockNative.execSync).toHaveBeenCalledWith('PRAGMA foreign_keys = ON;');
    expect(() => db.getAllSync('SELECT 1')).not.toThrow();
  });
});

describe('database/connection (web)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses a stub that stores nothing, and never opens a database', async () => {
    const { default: db, initDbConnection } = loadConnection('web');
    await initDbConnection();
    expect(mockOpenDatabaseSync).not.toHaveBeenCalled();
    expect(db.execSync('CREATE TABLE x (a)')).toBeUndefined();
    expect(db.runSync('INSERT')).toEqual({ lastInsertRowId: 0 });
    expect(db.getAllSync('SELECT')).toEqual([]);
    expect(db.getFirstSync('SELECT')).toBeNull();
  });
});
