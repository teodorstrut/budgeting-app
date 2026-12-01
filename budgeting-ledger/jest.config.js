/**
 * Jest configuration (Phase 0 of docs/v2/PLAN.md).
 * All tests and test helpers live under tests/ (tests/support holds the helpers).
 * Coverage: exclusion list from step 0.4, enforced thresholds from step 0.9.
 */

// jest-expo's own Babel transform, plus a test-only plugin that makes dynamic import() work
// (see tests/support/dynamicImportToRequire.js for why).
const TRANSFORM_PATTERN = '\\.[jt]sx?$';
const [babelJestPath, babelOptions] = require('jest-expo/jest-preset').transform[TRANSFORM_PATTERN];

module.exports = {
  preset: 'jest-expo',
  transform: {
    [TRANSFORM_PATTERN]: [
      babelJestPath,
      {
        ...babelOptions,
        plugins: [...(babelOptions.plugins ?? []), require.resolve('./tests/support/dynamicImportToRequire.js')],
      },
    ],
  },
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
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'text-summary', 'html', 'json-summary'],
  // The gate (step 0.9): `npm run test:coverage` fails below 90% lines or 90% branches of the in-scope
  // code. Statements and functions are reported, not gated. Do not lower these to make a build pass;
  // add a test, or an exclusion reviewed in the pull request (docs/v2/tech/coverage-exclusions.md).
  coverageThreshold: {
    global: { lines: 90, branches: 90 },
  },
  // In-scope code (docs/v2/tech/phase-0-testing.md section 5). Exclusions are added below with a
  // reason each in docs/v2/tech/coverage-exclusions.md.
  collectCoverageFrom: [
    'services/**/*.{ts,tsx}',
    'database/**/*.{ts,tsx}',
    'utils/**/*.{ts,tsx}',
    'hooks/**/*.{ts,tsx}',
    'providers/**/*.{ts,tsx}',
    'components/**/*.{ts,tsx}',
    'app/**/*.{ts,tsx}',
    // Google Sheets code: excluded as a whole, it will be removed (owner decision, 2026-11-29)
    '!services/syncService.ts',
    '!services/categorySyncService.ts',
    '!services/googleSheetsUtils.ts',
    '!services/autoSyncService.ts',
    '!services/sync/**',
    '!app/sync-settings.tsx',
    '!app/oauthredirect.tsx',
    // Styled wrappers with no logic, only a default-value fallback at most (reasons and
    // approval status: docs/v2/tech/coverage-exclusions.md)
    '!components/ui/Card.tsx',
    '!components/ui/AppInputLabel.tsx',
    '!components/ui/AppSelectorField.tsx',
    '!components/ui/AppTextInput.tsx',
    '!components/ui/SummaryTile.tsx',
  ],
};
