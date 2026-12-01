/**
 * The licence check (scripts/check-licenses.js) is part of the `ci` check, so its rules are tested:
 * a check that silently allows everything would be worse than none.
 */
const { isAllowed, evaluate, matchesException, packageName } = require('../../scripts/check-licenses');

describe('isAllowed (SPDX expressions)', () => {
  it.each(['MIT', 'ISC', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'BlueOak-1.0.0', 'CC0-1.0', 'MIT-0', 'CC-BY-4.0'])(
    'allows %s',
    (licence) => {
      expect(isAllowed(licence)).toBe(true);
    }
  );

  it.each(['GPL-2.0', 'GPL-3.0-only', 'AGPL-3.0', 'LGPL-2.1', 'MPL-2.0', 'CC-BY-3.0', 'UNKNOWN', 'UNLICENSED', 'MIT*'])(
    'rejects %s',
    (licence) => {
      expect(isAllowed(licence)).toBe(false);
    }
  );

  it('OR is satisfied by either side', () => {
    expect(isAllowed('(BSD-3-Clause OR GPL-2.0)')).toBe(true);
    expect(isAllowed('(GPL-2.0 OR MIT)')).toBe(true);
    expect(isAllowed('(GPL-2.0 OR AGPL-3.0)')).toBe(false);
  });

  it('AND needs both sides', () => {
    expect(isAllowed('(MIT AND Apache-2.0)')).toBe(true);
    expect(isAllowed('(MIT AND CC-BY-3.0)')).toBe(false);
  });

  it('AND binds tighter than OR, and parentheses group', () => {
    expect(isAllowed('GPL-2.0 AND MIT OR ISC')).toBe(true); // (GPL AND MIT) OR ISC
    expect(isAllowed('GPL-2.0 AND (MIT OR ISC)')).toBe(false);
  });

  it('rejects empty, missing and malformed input instead of allowing it', () => {
    expect(isAllowed('')).toBe(false);
    expect(isAllowed(undefined as never)).toBe(false);
    expect(isAllowed('MIT OR')).toBe(false);
    expect(isAllowed('(MIT')).toBe(false);
    expect(isAllowed('MIT ISC')).toBe(false);
  });
});

describe('evaluate', () => {
  const packages = {
    'good@1.0.0': { licenses: 'MIT' },
    '@scope/dual@2.0.0': { licenses: '(MIT OR GPL-2.0)' },
    'copyleft@1.2.3': { licenses: 'GPL-3.0-only' },
    'lightningcss-linux-x64-gnu@1.33.0': { licenses: 'MPL-2.0' },
  };

  it('reports packages outside the allow-list, naming the package and its licence', () => {
    const { violations } = evaluate(packages, {});
    expect(violations).toEqual(['copyleft@1.2.3: GPL-3.0-only', 'lightningcss-linux-x64-gnu@1.33.0: MPL-2.0']);
  });

  it('an exception, exact or by prefix, clears a package and is reported as used', () => {
    const result = evaluate(packages, {
      'copyleft': { reason: 'x' },
      'lightningcss*': { reason: 'y' },
    });
    expect(result.violations).toEqual([]);
    expect(result.used.sort()).toEqual(['copyleft', 'lightningcss*']);
    expect(result.unusedExceptions).toEqual([]);
  });

  it('flags an exception that matches nothing installed', () => {
    const { unusedExceptions } = evaluate(packages, { 'gone-package': { reason: 'z' }, 'copyleft': { reason: 'x' } });
    expect(unusedExceptions).toEqual(['gone-package']);
  });

  it('an exact exception does not clear a package that merely starts with the same text', () => {
    const { violations } = evaluate({ 'copyleft-extra@1.0.0': { licenses: 'GPL-3.0-only' } }, { copyleft: { reason: 'x' } });
    expect(violations).toEqual(['copyleft-extra@1.0.0: GPL-3.0-only']);
  });

  it('accepts a list of licences as an OR', () => {
    expect(evaluate({ 'multi@1.0.0': { licenses: ['GPL-2.0', 'MIT'] } }).violations).toEqual([]);
    expect(evaluate({ 'multi@1.0.0': { licenses: ['GPL-2.0', 'AGPL-3.0'] } }).violations).toHaveLength(1);
  });
});

describe('helpers', () => {
  it('packageName strips the version, also for scoped packages', () => {
    expect(packageName('left-pad@1.3.0')).toBe('left-pad');
    expect(packageName('@babel/core@7.0.0')).toBe('@babel/core');
  });

  it('matchesException supports a trailing * prefix only', () => {
    expect(matchesException('lightningcss-win32-x64-msvc', 'lightningcss*')).toBe(true);
    expect(matchesException('lightningcss', 'lightningcss')).toBe(true);
    expect(matchesException('lightningcss-extra', 'lightningcss')).toBe(false);
  });
});
