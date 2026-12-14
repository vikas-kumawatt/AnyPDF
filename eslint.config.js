// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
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
    // Dev-only font fetcher for the benchmark corpus (pinned commit, sha256-checked). Never shipped.
    files: ['bench/src/corpus/fonts.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
);
