// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

// Test-only code must never reach an app build (docs/v2/PLAN.md, "Test isolation").
// Application files may not import testing libraries or anything from tests/.
// The bundle check (scripts/check-bundle.js) is the second line of defence.
const TEST_ONLY_PACKAGES = [
  'jest',
  '@jest/*',
  'jest-*',
  '@testing-library/*',
  'test-renderer',
  'react-test-renderer',
  'better-sqlite3',
  '@types/jest',
  '@firebase/rules-unit-testing',
];

const TEST_FILES = [
  '**/*.test.{ts,tsx,js}',
  '**/*.spec.{ts,tsx,js}',
  'tests/**',
  '__tests__/**',
  'jest.config.js',
  'jest.firestore.config.js',
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Node scripts (CommonJS) run with Node, not in the app.
    files: ['scripts/**/*.js'],
    languageOptions: {
      globals: { __dirname: 'readonly', __filename: 'readonly', process: 'readonly', console: 'readonly' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // jest.mock() factories must use require(): they run before imports are available.
    files: TEST_FILES,
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    ignores: TEST_FILES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: TEST_ONLY_PACKAGES,
              message: 'Testing libraries are for test files only. They must not be bundled into the app.',
            },
            {
              group: ['**/tests', '**/tests/**', '@/tests', '@/tests/**'],
              message: 'Test helpers (tests/) are for test files only. They must not be bundled into the app.',
            },
          ],
        },
      ],
    },
  },
]);
