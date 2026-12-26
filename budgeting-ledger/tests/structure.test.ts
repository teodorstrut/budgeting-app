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

/**
 * Firebase and the encryption libraries make the start slower (docs/v2/tech/phase-2-spike.md 3.5), and most
 * people never need them. So no screen may reach them with a normal import, only with `import()`.
 */
describe('what the app loads at the start', () => {
  const HEAVY = /^(firebase|@firebase|@noble)(\/|$)/;
  // "import x from", "export x from" and "import 'x'". Types disappear when the app is built.
  const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;

  const resolve = (from: string, name: string): string | null => {
    const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : name.startsWith('.') ? path.resolve(path.dirname(from), name) : null;
    if (!base) return null;
    return ['.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => base + end).find((file) => fs.existsSync(file)) ?? null;
  };

  /** Every library reached from these files, with the way there. */
  const reach = (files: string[]): Map<string, string> => {
    const found = new Map<string, string>();
    const seen = new Set<string>();
    const visit = (file: string, way: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const here = `${way} > ${path.relative(root, file)}`;
      for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(IMPORT)) {
        const next = resolve(file, name);
        if (next) visit(next, here);
        else if (!name.startsWith('.')) found.set(name, here);
      }
    };
    files.forEach((file) => visit(file, ''));
    return found;
  };

  const screens = (fs.readdirSync(path.join(root, 'app'), { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => path.join(root, 'app', file));

  it('is neither Firebase nor the encryption', () => {
    const reached = reach(screens);
    expect(reached.has('react-native')).toBe(true); // the search itself works
    expect([...reached].filter(([name]) => HEAVY.test(name))).toEqual([]);
  });

  it('would be noticed', () => {
    const names = [...reach([path.join(root, 'services/household/firestoreTransport.ts'), path.join(root, 'services/household/keys.ts')]).keys()];
    expect(names).toEqual(expect.arrayContaining(['firebase/firestore/lite', '@noble/hashes/scrypt.js', '@noble/ciphers/aes.js']));
  });
});
