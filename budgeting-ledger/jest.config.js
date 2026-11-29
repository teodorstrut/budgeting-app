/**
 * Jest configuration (Phase 0 of docs/v2/PLAN.md).
 * Coverage thresholds and the exclusion list are added in steps 0.4 and 0.9.
 */
module.exports = {
  preset: 'jest-expo',
  // Gesture Handler's own Jest mocks (native module, gesture components).
  setupFiles: ['react-native-gesture-handler/jestSetup'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/.maestro/', '/android/', '/ios/'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
  },
  // Reanimated 4 and Worklets ship a resolver that picks their JavaScript
  // implementations in Jest instead of the native-only ones.
  resolver: 'react-native-reanimated/jest/resolver',
  coverageProvider: 'babel',
};
