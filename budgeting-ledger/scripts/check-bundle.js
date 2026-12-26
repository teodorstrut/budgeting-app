/**
 * Fails if any test-only file or library ended up in an app bundle.
 *
 * Exports the Android bundle with a source map (the map lists every module
 * Metro included) and checks that list. Run by CI on every pull request, and
 * by hand: `npm run check:bundle`. Test isolation rule: docs/v2/PLAN.md.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Paths are matched with forward slashes (source paths are normalised below).
const FORBIDDEN = [
  { pattern: /node_modules\/(jest|jest-[^/]+|@jest|@testing-library|test-renderer|react-test-renderer|better-sqlite3|@types\/jest|@firebase\/rules-unit-testing)\//, why: 'testing library' },
  { pattern: /^\/?tests?\//, why: 'test folder (tests/)' },
  { pattern: /\.(test|spec)\.[jt]sx?$/, why: 'test file' },
  { pattern: /(^|\/)__tests__\//, why: '__tests__ folder' },
  { pattern: /(^|\/)\.maestro\//, why: 'end-to-end flow' },
  { pattern: /(^|\/)database\/mockData\.[jt]sx?$/, why: 'development-only demo data' },
];

const root = path.resolve(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-check-'));

try {
  const expo = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execFileSync(expo, ['expo', 'export', '--platform', 'android', '--dump-sourcemap', '--output-dir', outDir], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  const maps = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.map')) maps.push(full);
    }
  };
  walk(outDir);
  if (maps.length === 0) throw new Error('No source map was produced, so the bundle could not be checked.');

  let moduleCount = 0;
  const violations = [];
  for (const mapFile of maps) {
    const { sources = [] } = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
    moduleCount += sources.length;
    for (const source of sources) {
      const normalised = source.replace(/\\/g, '/');
      const hit = FORBIDDEN.find((rule) => rule.pattern.test(normalised));
      if (hit) violations.push(`${source}  (${hit.why})`);
    }
  }

  if (violations.length > 0) {
    console.error(`\nTest-only code found in the app bundle (${violations.length}):`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exitCode = 1;
  } else {
    console.log(`\nBundle check passed: ${moduleCount} modules, none are test-only.`);
  }
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
