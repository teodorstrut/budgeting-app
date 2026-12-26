#!/usr/bin/env node
/**
 * Static check of the Maestro end-to-end flows in .maestro/.
 *
 * Maestro itself only runs on an Android emulator (in CI), so this is the part that can be checked
 * anywhere, on every run, in seconds. It catches the mistakes that would otherwise only show up as a
 * red 25-minute CI job:
 *   - a flow that is not valid YAML, has no appId, or uses a command Maestro does not have;
 *   - a top-level flow that does not start from a clean install (launchApp with clearState: true);
 *   - an `id:` selector that matches no testID in the app source (typo, or a testID that was removed);
 *   - a runFlow that points to a file that does not exist;
 *   - a top-level flow that is in no group of the CI matrix (it would silently never run), or in two;
 *   - fixed waits (the plan allows none: Maestro waits for elements by itself).
 *
 * Usage: node scripts/check-maestro-flows.js        (npm run check:e2e)
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..');
const FLOW_DIR = path.join(ROOT, '.maestro');
const PIPELINE = path.join(ROOT, '..', '.github', 'workflows', 'pipeline.yml');
const APP_ID = 'com.teodorstrut.budgetingledger';

// Every command name Maestro accepts that the flows may use. A name outside this list is a typo or
// something this project has not decided to use yet.
const KNOWN_COMMANDS = new Set([
  'launchApp', 'stopApp', 'killApp', 'clearState', 'tapOn', 'longPressOn', 'doubleTapOn',
  'inputText', 'eraseText', 'assertVisible', 'assertNotVisible', 'assertTrue', 'extendedWaitUntil',
  'scrollUntilVisible', 'scroll', 'swipe', 'back', 'hideKeyboard', 'pressKey', 'runFlow', 'repeat',
  'retry', 'takeScreenshot', 'copyTextFrom', 'pasteText', 'evalScript', 'runScript',
  'waitForAnimationToEnd', 'openLink',
]);
// Fixed waits make flows slow and flaky; Maestro waits for elements on its own.
const FORBIDDEN_COMMANDS = new Set(['sleep', 'wait']);

const errors = [];
const fail = (file, message) => errors.push(`${path.relative(ROOT, file)}: ${message}`);

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.ya?ml$/.test(entry.name)) out.push(full);
  }
  return out;
};

// ---- the testIDs that exist in the app source ----------------------------------------------------
const PREFIX = '${testIDPrefix}';
const collectTestIds = () => {
  const patterns = [];
  const prefixes = [];
  const scan = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(full);
      else if (/\.tsx?$/.test(entry.name)) {
        const source = fs.readFileSync(full, 'utf8');
        // valueTestID and the like too: a component that hands an id on
        for (const m of source.matchAll(/\b\w*[tT]estID=(?:"([^"]+)"|\{`([^`]+)`\}|\{'([^']+)'\})/g)) {
          patterns.push(m[1] ?? m[2] ?? m[3]);
        }
        for (const m of source.matchAll(/testIDPrefix(?:=| = )["']([^"']+)["']/g)) prefixes.push(m[1]);
      }
    }
  };
  ['app', 'components'].forEach((dir) => scan(path.join(ROOT, dir)));
  // ToggleButtonGroup builds its ids as "${testIDPrefix}-${value}". Taken literally that is "anything,
  // hyphen, anything" and would accept every typo, so it becomes one pattern per prefix in use.
  return patterns.flatMap((pattern) =>
    pattern.startsWith(PREFIX) ? [...new Set(prefixes)].map((prefix) => prefix + pattern.slice(PREFIX.length)) : [pattern]
  );
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "split-amount-${index}" -> /^split-amount-.+$/
const toRegex = (pattern) =>
  new RegExp('^' + pattern.split(/\$\{[^}]*\}/).map(escapeRegex).join('.+') + '$');

const testIdPatterns = collectTestIds();
for (const pattern of testIdPatterns) {
  if (pattern.startsWith('${')) fail(__filename, `testID '${pattern}' starts with a variable, so this check would accept almost any id`);
}
const testIdRegexes = testIdPatterns.map(toRegex);

const idExists = (id) => {
  if (testIdRegexes.some((re) => re.test(id))) return true; // the id is a literal testID
  try {
    const asRegex = new RegExp('^(?:' + id + ')$'); // Maestro treats id as a regex
    return testIdPatterns.some((pattern) => asRegex.test(pattern.replace(/\$\{[^}]*\}/g, '0')));
  } catch {
    return false;
  }
};

// ---- the flows -------------------------------------------------------------------------------------
const commandName = (command) =>
  typeof command === 'string' ? command : command && typeof command === 'object' ? Object.keys(command)[0] : null;

const visit = (file, node, onSelector) => {
  if (Array.isArray(node)) return node.forEach((child) => visit(file, child, onSelector));
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'id' && typeof value === 'string') onSelector(value);
    visit(file, value, onSelector);
  }
};

const checkCommands = (file, commands) => {
  for (const command of commands) {
    const name = commandName(command);
    if (!name) {
      fail(file, `a command is not a string or a map: ${JSON.stringify(command)}`);
      continue;
    }
    if (FORBIDDEN_COMMANDS.has(name)) fail(file, `'${name}' is a fixed wait; wait for an element instead`);
    else if (!KNOWN_COMMANDS.has(name)) fail(file, `unknown Maestro command '${name}'`);

    const body = typeof command === 'object' ? command[name] : null;
    if (name === 'runFlow' && body) {
      const target = typeof body === 'string' ? body : body.file;
      if (target && !fs.existsSync(path.resolve(path.dirname(file), target))) {
        fail(file, `runFlow points to a file that does not exist: ${target}`);
      }
      // runFlow can hold inline commands (when:/commands:)
      if (body && Array.isArray(body.commands)) checkCommands(file, body.commands);
    }
    if ((name === 'repeat' || name === 'retry') && body && Array.isArray(body.commands)) {
      checkCommands(file, body.commands);
    }
    visit(file, body, (id) => {
      if (id.includes('${')) return; // built from an env variable: cannot be checked statically
      if (!idExists(id)) fail(file, `id '${id}' matches no testID in app/ or components/`);
    });
  }
};

if (!fs.existsSync(FLOW_DIR)) {
  console.error('No .maestro folder found.');
  process.exit(1);
}

const files = walk(FLOW_DIR).filter((f) => path.basename(f) !== 'config.yaml');
if (files.length === 0) {
  console.error('No flows found in .maestro/.');
  process.exit(1);
}

for (const file of files) {
  let docs;
  try {
    docs = yaml.loadAll(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    fail(file, `not valid YAML: ${error.message}`);
    continue;
  }
  const [header, commands] = docs;
  if (!header || header.appId !== APP_ID) fail(file, `the header must set appId: ${APP_ID}`);
  if (!Array.isArray(commands) || commands.length === 0) {
    fail(file, 'no commands (a flow is a header, a line with ---, then a list of commands)');
    continue;
  }

  const isSubflow = path.relative(FLOW_DIR, file).split(path.sep).length > 1;
  if (!isSubflow) {
    const first = commands[0];
    const launch = first && typeof first === 'object' ? first.launchApp : undefined;
    if (!launch || launch.clearState !== true) {
      fail(file, 'a top-level flow must start with launchApp and clearState: true (clean install state)');
    }
  }
  checkCommands(file, commands);
}

// ---- the CI groups -----------------------------------------------------------------------------------
const groups = yaml.load(fs.readFileSync(PIPELINE, 'utf8'))?.jobs?.flows?.strategy?.matrix?.include ?? [];
const grouped = groups.flatMap((group) => String(group.flows ?? '').split(/\s+/).filter(Boolean));
const topLevel = fs.readdirSync(FLOW_DIR).filter((f) => /\.ya?ml$/.test(f)).map((f) => f.replace(/\.ya?ml$/, ''));
for (const name of topLevel) {
  const count = grouped.filter((g) => g === name).length;
  if (count !== 1) fail(PIPELINE, `flow ${name} must be in exactly one group of the flows matrix (found in ${count})`);
}
for (const name of grouped) {
  if (!topLevel.includes(name)) fail(PIPELINE, `the flows matrix names ${name}, which is not in .maestro/`);
}

if (errors.length > 0) {
  console.error(`Maestro flow check failed (${errors.length}):`);
  errors.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}
console.log(`Maestro flow check passed: ${files.length} flow file(s), ${testIdPatterns.length} testIDs in the app.`);
