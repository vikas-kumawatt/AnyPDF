// @ts-check
import anypdf from '@anypdf/lint-rules/eslint';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import astro from 'eslint-plugin-astro';
import i18next from 'eslint-plugin-i18next';
import tailwindcss from 'eslint-plugin-tailwindcss';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Network APIs are banned in product code: AnyPDF never sends files anywhere (PRD §1.1).
 * The only exception is the pack loader, which fetches same-origin engine packs (architecture §7).
 */
const NETWORK_BAN_MESSAGE =
  'AnyPDF must not make network calls. Only packages/storage/src/packs/** may load same-origin packs (Development.md §1, rule 4).';

const bannedNetworkGlobals = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'WebTransport',
].map((name) => ({ name, message: NETWORK_BAN_MESSAGE }));

/**
 * No literal user-visible strings in UI code (Development.md §4.2, PRD §6.5): JSX text must come
 * from `t()`; so must user-visible attributes (VISIBLE_ATTRIBUTES below). Applies to .tsx and .astro files in the apps, packages/ui and packages/tool-kit.
 */
const NO_LITERAL_STRING = [
  'error',
  {
    mode: 'jsx-text-only',
    words: {
      // Defaults (numbers, symbols, ALL-CAPS identifiers) plus the brand name, which is never translated.
      exclude: ['[0-9!-/:-@[-`{-~·–—…]+', '[A-Z_-]+', 'AnyPDF'],
    },
    message: 'User-visible text must come from t() (Development.md §4.2)',
  },
];

/** Attributes people see or hear. A literal with letters in one fails like literal JSX text. */
const VISIBLE_ATTRIBUTES =
  '/^(alt|title|placeholder|label|aria-label|aria-description|aria-placeholder|aria-roledescription|aria-valuetext)$/';

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/.astro/**',
      'test-results/**',
      'playwright-report/**',
      // Checksummed benchmark inputs (some are source files on purpose) and local caches.
      'bench/corpus/**',
      'bench/results/**',
      'bench/.cache/**',
      'wasm/release/**',
      // Throwaway engine-spike code (P0-03): measurement scripts, never imported by product packages.
      'spikes/**',
      // Code that breaks the token rules on purpose; packages/lint-rules/test lints it.
      'packages/lint-rules/test/fixtures/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.worker },
      parserOptions: {
        projectService: { allowDefaultProject: ['*.js'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-restricted-globals': ['error', ...bannedNetworkGlobals],
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'fetch', message: NETWORK_BAN_MESSAGE },
        { object: 'globalThis', property: 'fetch', message: NETWORK_BAN_MESSAGE },
        { object: 'self', property: 'fetch', message: NETWORK_BAN_MESSAGE },
        { object: 'navigator', property: 'sendBeacon', message: NETWORK_BAN_MESSAGE },
      ],
      'no-eval': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // Astro components: template and frontmatter. Type-aware rules need a TS program, which the
    // Astro parser doesn't give typescript-eslint, so they are off here; `astro sync && tsc` and the
    // build cover types.
    files: ['**/*.astro'],
    extends: [astro.configs['flat/recommended'], tseslint.configs.disableTypeChecked],
  },
  {
    // Inline scripts (P1-02 theme boot, P1-04 service worker registration, P1-29 root chooser, P1-16 drop guard): plain
    // ES2019, inlined as text, outside any TS project. The core rules and the network ban still apply.
    files: [
      'apps/web/src/site/theme-boot.js',
      'apps/web/src/site/pwa-boot.js',
      'apps/web/src/site/root-boot.js',
      'apps/web/src/intake/early-drop.js',
    ],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { sourceType: 'script', parserOptions: { projectService: false } },
  },
  {
    files: [
      'apps/*/src/**/*.{tsx,astro}',
      'packages/ui/**/*.{tsx,astro}',
      'packages/tool-kit/**/*.{tsx,astro}',
    ],
    plugins: { i18next },
    rules: {
      'i18next/no-literal-string': NO_LITERAL_STRING,
      'no-restricted-syntax': [
        'error',
        {
          selector: `JSXAttribute[name.name=${VISIBLE_ATTRIBUTES}] > Literal[value=/\\p{L}/u]`,
          message: 'User-visible text must come from t() (Development.md §4.2)',
        },
      ],
    },
  },
  {
    // Design tokens only (P1-28, design.md §2.1, ADR-0007 §3 point 6): shipped UI and site code.
    // What each rule blocks and its failing fixture: packages/lint-rules/README.md. The token package
    // is where the values live; tests compare token values; lint-rules describes them in messages.
    files: ['apps/*/src/**/*.{ts,tsx,astro}', 'packages/*/src/**/*.{ts,tsx}'],
    ignores: ['packages/tokens/**', 'packages/lint-rules/**', '**/*.test.{ts,tsx}'],
    plugins: { anypdf, tailwindcss },
    settings: {
      tailwindcss: {
        cssConfigPath: 'apps/web/src/styles/base.css',
        attributes: ['class', 'className', 'class:list'],
      },
    },
    rules: {
      'anypdf/no-raw-design-values': 'error',
      'anypdf/token-only': 'error',
      'anypdf/no-physical-css': 'error',
      // text-[14px], bg-[#000], font-['X']: only token utilities exist (theme reset, P1-26).
      'tailwindcss/no-arbitrary-value': 'error',
    },
  },
  {
    // The one place allowed to fetch: same-origin engine/model packs.
    files: ['packages/storage/src/packs/**/*.ts'],
    rules: { 'no-restricted-globals': 'off', 'no-restricted-properties': 'off' },
  },
  {
    // Node-side config and build scripts are not product code.
    files: [
      '*.config.{js,ts}',
      'tools-cli/**/*.{js,ts}',
      'bench/**/*.ts',
      'apps/*/*.config.ts',
      'apps/web/scripts/**/*.ts',
      'packages/*/scripts/**/*.ts',
    ],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Every e2e spec uses e2e/fixtures.ts, whose `test` carries the zero cross-origin requests guard
    // (P1-05). Types may still come from Playwright.
    files: ['e2e/**/*.ts'],
    ignores: ['e2e/fixtures.ts', 'e2e/lib/**'],
    rules: {
      // Playwright fixtures must destructure their first argument, even when they use none.
      'no-empty-pattern': ['error', { allowObjectPatternsAsParameters: true }],
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              message:
                "Import test and expect from './fixtures.ts' so the origin guard runs (P1-05).",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    // The guard's own proof makes off-origin requests on purpose, from the browser, to a local server.
    files: ['e2e/origin-guard.spec.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    // Dev-only font fetcher for the benchmark corpus (pinned commit, sha256-checked). Never shipped.
    files: ['bench/src/corpus/fonts.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
);
