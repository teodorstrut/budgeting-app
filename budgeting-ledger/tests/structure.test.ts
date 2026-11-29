/**
 * Keeps the test layout honest (docs/v2/tech/phase-0-testing.md, 4.1 and 3.2):
 * every test file lives under tests/, so Jest finds it and no test file can end
 * up inside app/ (expo-router would bundle it as a route) or next to app code.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', '.expo', 'android', 'ios', 'dist', 'coverage', 'tests']);

const findTestFiles = (dir: string, found: string[] = []): string[] => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findTestFiles(full, found);
    else if (/\.(test|spec)\.[jt]sx?$/.test(entry.name)) found.push(path.relative(root, full));
  }
  return found;
};

describe('test layout', () => {
  it('has no test file outside tests/', () => {
    expect(findTestFiles(root)).toEqual([]);
  });

  it('has no __tests__ folder outside tests/', () => {
    const stray: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP.has(entry.name) || !entry.isDirectory()) continue;
        if (entry.name === '__tests__') stray.push(path.relative(root, path.join(dir, entry.name)));
        walk(path.join(dir, entry.name));
      }
    };
    walk(root);
    expect(stray).toEqual([]);
  });
});
