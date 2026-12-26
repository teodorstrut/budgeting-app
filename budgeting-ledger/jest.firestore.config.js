/** The tests that need the Firestore emulator (`npm run test:firestore`). Not part of `npm test`. */
const { coverageThreshold, collectCoverageFrom, ...base } = require('./jest.config.js');

module.exports = {
  ...base,
  testMatch: ['**/tests/firestore/*.emulator.ts'],
  testEnvironment: '<rootDir>/tests/firestore/nodeFetchEnvironment.js',
  setupFilesAfterEnv: [...base.setupFilesAfterEnv, '<rootDir>/tests/firestore/setup.ts'],
};
