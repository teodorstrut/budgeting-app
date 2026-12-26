/**
 * Expo replaces `fetch` with its own, which needs the phone. The tests against the Firestore emulator need
 * a real connection, so this keeps Node's for them (tests/firestore/setup.ts puts it back).
 */
const { TestEnvironment } = require('jest-environment-node');

module.exports = class extends TestEnvironment {
  constructor(...args) {
    super(...args);
    this.global.nodeFetch = fetch;
  }
};
