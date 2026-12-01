/**
 * Babel plugin used only by Jest (see jest.config.js). Turns `import('x')` into
 * `Promise.resolve().then(() => require('x'))`.
 *
 * Why: Jest cannot run a native dynamic import without node's --experimental-vm-modules, which loads a
 * second copy of every module outside the test mocks. App code that opens the database lazily with
 * `await import('../database/connection')` (app/_layout.tsx) could therefore never be tested. With
 * this plugin the import resolves through Jest's own module registry, so the mocks apply, and the
 * app's own code stays exactly as it is. It is not part of any app build.
 */
module.exports = function dynamicImportToRequire({ types: t }) {
  return {
    name: 'jest-dynamic-import-to-require',
    visitor: {
      CallExpression(path) {
        if (!t.isImport(path.node.callee)) return;
        const resolved = t.callExpression(t.memberExpression(t.identifier('Promise'), t.identifier('resolve')), []);
        const load = t.arrowFunctionExpression([], t.callExpression(t.identifier('require'), path.node.arguments));
        path.replaceWith(t.callExpression(t.memberExpression(resolved, t.identifier('then')), [load]));
      },
    },
  };
};
