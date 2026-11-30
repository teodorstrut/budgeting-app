#!/usr/bin/env node
/**
 * Licence check (Phase 0, step 0.8). Run with `npm run licenses`.
 *
 * Policy (docs/v2/PLAN.md, Phase 0): every library must be free and permissive. A package passes when
 * its SPDX licence expression is satisfied by the allow-list below ("A OR B": either is enough,
 * "A AND B": both are needed), or when it is listed in licenses-exceptions.json with a written reason.
 * Everything installed is checked, development tools included, which is the stricter reading of
 * "all libraries". Private packages (this app) are skipped.
 *
 * Fails (exit 1) on: a licence outside the allow-list, an unknown or guessed licence, an exception
 * that no longer matches an installed package (so the file cannot rot).
 */
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');

/** Free, permissive licences. CC-BY-4.0 is data only (caniuse-lite). */
const ALLOWED = new Set([
  'MIT',
  'MIT-0',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'Unlicense',
  'CC0-1.0',
  'CC-BY-4.0',
]);

/** Splits an SPDX expression into tokens: names, AND, OR, parentheses. */
function tokenize(expression) {
  return expression.match(/\(|\)|[^\s()]+/g) || [];
}

/**
 * True when the SPDX expression is satisfied by the allowed set. AND binds tighter than OR.
 * Unknown text (for example "UNKNOWN", "Custom: https://...") is simply not allowed.
 */
function isAllowed(expression, allowed = ALLOWED) {
  if (typeof expression !== 'string' || !expression.trim()) return false;
  const tokens = tokenize(expression.trim());
  let pos = 0;

  const parseOr = () => {
    let value = parseAnd();
    while (tokens[pos] === 'OR') {
      pos++;
      const right = parseAnd();
      value = value || right;
    }
    return value;
  };
  const parseAnd = () => {
    let value = parseAtom();
    while (tokens[pos] === 'AND') {
      pos++;
      const right = parseAtom();
      value = value && right;
    }
    return value;
  };
  const parseAtom = () => {
    const token = tokens[pos++];
    if (token === '(') {
      const value = parseOr();
      if (tokens[pos++] !== ')') throw new Error(`Unbalanced parentheses in "${expression}"`);
      return value;
    }
    if (token === undefined || token === ')' || token === 'AND' || token === 'OR') {
      throw new Error(`Cannot parse licence expression "${expression}"`);
    }
    return allowed.has(token);
  };

  try {
    const value = parseOr();
    return pos === tokens.length && value;
  } catch {
    return false;
  }
}

/** "name@1.2.3" or "@scope/name@1.2.3" -> "name" / "@scope/name". */
function packageName(key) {
  return key.slice(0, key.lastIndexOf('@'));
}

/** An exception entry is an exact package name, or a prefix ending in "*" (platform binaries). */
function matchesException(name, pattern) {
  return pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern;
}

/**
 * @param {Record<string, {licenses: string|string[]}>} packages license-checker output
 * @param {Record<string, {reason: string}>} exceptions
 * @returns {{violations: string[], used: string[], unusedExceptions: string[]}}
 */
function evaluate(packages, exceptions = {}) {
  const violations = [];
  const used = new Set();

  for (const [key, info] of Object.entries(packages)) {
    const name = packageName(key);
    const licence = Array.isArray(info.licenses) ? `(${info.licenses.join(' OR ')})` : info.licenses;
    if (isAllowed(licence)) continue;
    const exception = Object.keys(exceptions).find((pattern) => matchesException(name, pattern));
    if (exception) {
      used.add(exception);
      continue;
    }
    violations.push(`${key}: ${licence}`);
  }

  const unusedExceptions = Object.keys(exceptions).filter((pattern) => !used.has(pattern));
  return { violations, used: [...used], unusedExceptions };
}

function loadExceptions() {
  const file = path.join(ROOT, 'licenses-exceptions.json');
  const exceptions = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [pattern, entry] of Object.entries(exceptions)) {
    if (!entry || typeof entry.reason !== 'string' || !entry.reason.trim()) {
      throw new Error(`licenses-exceptions.json: "${pattern}" needs a written "reason"`);
    }
  }
  return exceptions;
}

function main() {
  const checker = require('license-checker-rseidelsohn');
  const exceptions = loadExceptions();

  checker.init({ start: ROOT, excludePrivatePackages: true }, (error, packages) => {
    if (error) {
      console.error('Licence scan failed:', error.message || error);
      process.exit(1);
    }
    const { violations, used, unusedExceptions } = evaluate(packages, exceptions);
    const total = Object.keys(packages).length;

    let failed = false;
    if (violations.length) {
      failed = true;
      console.error(`${violations.length} package(s) have a licence outside the allow-list:`);
      for (const line of violations) console.error(`  ${line}`);
      console.error('Replace the package, or add it to licenses-exceptions.json with a reason (reviewed in the pull request).');
    }
    if (unusedExceptions.length) {
      failed = true;
      console.error(`Exceptions that match no installed package (remove them): ${unusedExceptions.join(', ')}`);
    }
    if (failed) process.exit(1);

    console.log(`Licence check passed: ${total} packages, all permissive.`);
    if (used.length) console.log(`Approved exceptions in use: ${used.join(', ')}`);
  });
}

if (require.main === module) main();

module.exports = { isAllowed, evaluate, matchesException, packageName, ALLOWED };
