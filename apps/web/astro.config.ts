import { fileURLToPath } from 'node:url';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { readBuildInfo } from './scripts/lib/build-info.ts';
import { enginesIntegration } from './scripts/lib/engines.ts';
import { securityHeadersDev } from './scripts/lib/dev-headers.ts';
import { SITE_ORIGIN } from './src/site/site-config.ts';

/**
 * AnyPDF site build (ADR-0001 §3).
 * - Static output only: the deployable is a folder of files on Cloudflare Pages.
 * - build.format 'directory' + trailingSlash 'always': every page is /{locale}/…/index.html, and every
 *   URL ends in a slash (ADR-0008 §3 point 1).
 * - build.inlineStylesheets 'never': the CSP has style-src 'self' (no inline styles, ADR-0001 §6).
 * - scripts/postbuild.ts then hashes the inline scripts Astro emits into the CSP in dist/_headers.
 * - Core engines (PDFium) are served under /engines/ with content-hashed names, outside dist/_astro
 *   (scripts/lib/engines.ts, architecture §7). Workers are ES modules: they load the engine glue
 *   with a dynamic import() at run time.
 * - The dev server sends the production security headers from public/_headers, with the dev-only CSP
 *   relaxations listed in scripts/lib/dev-headers.ts (P1-05). The plugin is `apply: 'serve'`, so it
 *   never runs in a build.
 * - `__ANYPDF_BUILD__` (the app version and commit) is compiled in for the diagnostics panel
 *   (scripts/lib/build-info.ts, P1-23).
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
  integrations: [react(), enginesIntegration()],
  vite: {
    plugins: [
      tailwindcss(),
      securityHeadersDev(fileURLToPath(new URL('./public/_headers', import.meta.url))),
    ],
    worker: { format: 'es' },
    define: { __ANYPDF_BUILD__: JSON.stringify(readBuildInfo()) },
  },
  devToolbar: { enabled: false },
  // Link prefetching is off: public pages ship no JavaScript (Development.md §10).
  prefetch: false,
});
