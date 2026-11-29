/**
 * Runs once in the Jest parent process, before workers start, so every worker
 * inherits the time zone. Default is UTC so a developer machine and CI give the
 * same answers. `npm run test:tz` runs the whole suite again in two other
 * zones, because the local-date rules in docs/GOTCHAS.md ("Date math") only
 * show up when the zone is not UTC.
 */
module.exports = async () => {
  process.env.TZ = process.env.TEST_TZ || 'UTC';
};
