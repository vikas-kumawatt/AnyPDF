import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { SITE_ORIGIN } from './src/site/site-config.ts';

/**
 * AnyPDF site build (ADR-0001 §3).
 * - Static output only: the deployable is a folder of files on Cloudflare Pages.
 * - build.format 'directory' + trailingSlash 'always': every page is /{locale}/…/index.html, and every
 *   URL ends in a slash (ADR-0008 §3 point 1).
 * - build.inlineStylesheets 'never': the CSP has style-src 'self' (no inline styles, ADR-0001 §6).
 * - scripts/postbuild.ts then hashes the inline scripts Astro emits into the CSP in dist/_headers.
 * - Tailwind v4 through its Vite plugin: src/styles/base.css imports it, then the design tokens
 *   (@anypdf/tokens, P1-26), so every utility and every value comes from the token build.
 */
export default defineConfig({
  // Placeholder until D-03 decides the domain; the one place to change it is src/site/site-config.ts.
  site: SITE_ORIGIN,
  output: 'static',
  trailingSlash: 'always',
  build: {
    format: 'directory',
    inlineStylesheets: 'never',
  },
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
  devToolbar: { enabled: false },
  // Link prefetching is off: public pages ship no JavaScript (Development.md §10).
  prefetch: false,
});
