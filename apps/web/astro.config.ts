import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

/**
 * AnyPDF site build (ADR-0001 §3).
 * - Static output only: the deployable is a folder of files on Cloudflare Pages.
 * - build.format 'directory' + trailingSlash 'always': every page is /{locale}/…/index.html, and every
 *   URL ends in a slash (ADR-0008 §3 point 1).
 * - build.inlineStylesheets 'never': the CSP has style-src 'self' (no inline styles, ADR-0001 §6).
 * - scripts/postbuild.ts then hashes the inline scripts Astro emits into the CSP in dist/_headers.
 */
export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: {
    format: 'directory',
    inlineStylesheets: 'never',
  },
  integrations: [react()],
  devToolbar: { enabled: false },
  // Link prefetching is off: public pages ship no JavaScript (Development.md §10).
  prefetch: false,
});
