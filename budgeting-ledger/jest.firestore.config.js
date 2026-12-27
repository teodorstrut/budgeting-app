/** The tests that need the Firestore and sign-in emulators (`npm run test:firestore`). Not part of `npm test`. */
const { coverageThreshold, collectCoverageFrom, ...base } = require('./jest.config.js');

module.exports = {
  ...base,
  testMatch: ['**/tests/firestore/*.emulator.ts'],
  // The build of the sign-in library that the phone uses. In these tests Node's would be found.
  moduleNameMapper: { ...base.moduleNameMapper, '^@firebase/auth$': '<rootDir>/node_modules/@firebase/auth/dist/rn/index.js' },
  testEnvironment: '<rootDir>/tests/firestore/nodeFetchEnvironment.js',
  setupFilesAfterEnv: [...base.setupFilesAfterEnv, '<rootDir>/tests/firestore/setup.ts'],
};
