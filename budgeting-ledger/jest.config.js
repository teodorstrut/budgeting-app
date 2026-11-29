/**
 * Jest configuration (Phase 0 of docs/v2/PLAN.md).
 * All tests and test helpers live under tests/ (tests/support holds the helpers).
 * Coverage thresholds and the exclusion list are added in steps 0.4 and 0.9.
 */
module.exports = {
  preset: 'jest-expo',
  // Only files under tests/ are tests. tests/structure.test.ts fails if a test file sits anywhere else.
  testMatch: ['<rootDir>/tests/**/*.test.{ts,tsx}'],
  // Gesture Handler's own Jest mocks (native module, gesture components).
  setupFiles: ['react-native-gesture-handler/jestSetup'],
  setupFilesAfterEnv: ['<rootDir>/tests/support/setup.ts'],
  // Pins the time zone (UTC unless TEST_TZ is set), see tests/support/globalSetup.js.
  globalSetup: '<rootDir>/tests/support/globalSetup.js',
  testPathIgnorePatterns: ['/node_modules/', '/.maestro/', '/android/', '/ios/'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
  },
  // Reanimated 4 and Worklets ship a resolver that picks their JavaScript
  // implementations in Jest instead of the native-only ones.
  resolver: 'react-native-reanimated/jest/resolver',
  coverageProvider: 'babel',
};
