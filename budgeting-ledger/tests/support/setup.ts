/**
 * Global Jest setup. Kept deliberately small: module mocks are added here only
 * when a test needs them and the reason is written next to the mock.
 */

// Gesture Handler calls Worklets' UI runtime on import. The web implementation
// that Jest resolves (see jest.config.js) throws for it, so use Worklets' own
// Jest mock instead.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));

// Every test that touches the database gets real SQL on an in-memory database.
// Production code imports the default export of database/connection; here it
// forwards to whatever freshDb() (tests/support/db.ts) created for the current test.
// A test of connection.ts itself can use jest.requireActual.
jest.mock('@/database/connection', () => ({
  __esModule: true,
  default: require('@/tests/support/db').testConnection,
  initDbConnection: jest.fn(async () => {}),
}));

// Screens and components read the safe-area insets; use the library's own Jest mock (zero insets).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

afterEach(() => {
  require('@/tests/support/db').closeDb();
  // Undo spies and frozen clocks so one test cannot leak into the next.
  jest.restoreAllMocks();
  jest.useRealTimers();
});
