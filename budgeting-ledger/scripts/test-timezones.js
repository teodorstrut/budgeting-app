/**
 * Runs the whole Jest suite once per time zone. The default `npm test` pins UTC;
 * this adds one zone west of UTC (evening hours are still "yesterday" in UTC)
 * and one east of it (early-morning hours are still "yesterday" in UTC), which
 * is where a UTC-based date string would break (docs/GOTCHAS.md, "Date math").
 */
const { spawnSync } = require('node:child_process');

const ZONES = ['America/Los_Angeles', 'Pacific/Auckland'];
const extraArgs = process.argv.slice(2);
let failed = false;

for (const zone of ZONES) {
  console.log(`\n=== Time zone ${zone} ===`);
  const result = spawnSync('npx', ['jest', ...extraArgs], {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, TEST_TZ: zone },
  });
  if (result.status !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
