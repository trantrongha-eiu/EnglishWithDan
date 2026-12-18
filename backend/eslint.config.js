const js = require('@eslint/js');
const globals = require('globals');

// Minimal backend lint config (Phase 11 — CI readiness). Intentionally
// just eslint:recommended + Node/CommonJS globals — no stylistic rules,
// no auto-fixing of pre-existing code. The goal is giving CI a real lint
// step to run, not retroactively enforcing a style guide across a
// codebase that predates this config; see .github/workflows/ci.yml for
// how this is run non-blocking (reports issues without failing the build).
module.exports = [
  {
    // scripts/**/web/preview = copies of student-page browser files kept
    // next to a one-off content job for previewing, not backend code.
    ignores: ['node_modules/**', 'coverage/**', 'tests/**', 'scripts/**/web/preview/**'],
  },
  {
    files: ['**/*.js'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      ...js.configs.recommended.rules,
      // `const { _id, ...rest } = doc` (drop a field) and a leading `_`
      // (`_next`, `_q`) mark a name as unused on purpose — not warnings.
      'no-unused-vars': ['warn', {
        ignoreRestSiblings: true,
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
      }],
      'no-console': 'off',
    },
  },
  {
    // One-off content scripts drive the site with Playwright: the callbacks
    // passed to page.evaluate() run in the browser (document, window…).
    // Page-specific functions are declared per file with /* global */.
    files: ['scripts/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
