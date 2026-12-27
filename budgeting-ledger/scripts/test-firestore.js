/**
 * Starts the Firestore and sign-in emulators, runs the security-rule tests and the household tests against them, side by
 * side, and stops them again: `npm run test:firestore`. Needs Java 25.
 *
 * firebase-tools is not a dependency: it is large, only this script needs it, and npx fetches the pinned
 * version once. "demo-" projects never reach a real Firebase project, and no sign-in is needed.
 */
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');

const FIREBASE_TOOLS = 'firebase-tools@16.0.1';
const root = path.resolve(__dirname, '..');
const windows = process.platform === 'win32';

/** The tests themselves, called again by the emulator command below. */
const TESTS = {
  rules: ['--test', 'tests/firestore/rules.test.mjs'],
  household: ['node_modules/jest/bin/jest.js', '--config', 'jest.firestore.config.js', '--runInBand'],
};

const runTests = async () => {
  const codes = await Promise.all(
    Object.entries(TESTS).map(
      ([name, args]) =>
        new Promise((resolve) => {
          let output = '';
          const child = spawn(process.execPath, args, { cwd: root });
          child.stdout.on('data', (data) => (output += data));
          child.stderr.on('data', (data) => (output += data));
          child.on('error', (error) => (output += error.message));
          child.on('close', (code) => {
            console.log(`\n===== ${name}: ${code === 0 ? 'passed' : 'FAILED'} =====\n${output}`);
            resolve(code);
          });
        })
    )
  );
  process.exitCode = codes.every((code) => code === 0) ? 0 : 1;
};

if (process.argv[2] === '--inside') {
  runTests();
} else {
  const { status } = spawnSync(
    windows ? 'npx.cmd' : 'npx',
    [
      '--yes', FIREBASE_TOOLS, 'emulators:exec', '--only', 'firestore,auth', '--project', 'demo-household',
      '--config', 'firebase/firebase.json', windows ? '"node scripts/test-firestore.js --inside"' : 'node scripts/test-firestore.js --inside',
    ],
    { cwd: root, stdio: 'inherit', shell: windows }
  );
  process.exitCode = status ?? 1;
}
