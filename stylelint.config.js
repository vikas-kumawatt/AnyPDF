/**
 * Baseline Stylelint config. Token-only enforcement (no literal colours, fonts, sizes, …)
 * is added in P1-28 once packages/tokens exists (design.md §2.1).
 * @type {import('stylelint').Config}
 */
export default {
  extends: ['stylelint-config-standard'],
  // Build output (minified, generated) is not ours to lint.
  ignoreFiles: ['**/dist/**', '**/node_modules/**'],
};
