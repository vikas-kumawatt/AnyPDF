import { fileURLToPath } from 'node:url';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { readBuildInfo } from './scripts/lib/build-info.ts';
import { enginesIntegration } from './scripts/lib/engines.ts';
import { securityHeadersDev } from './scripts/lib/dev-headers.ts';
import { thirdPartyVitePlugin } from './scripts/lib/third-party.ts';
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
 * - Asset names never start with "_": Astro names a page's CSS after its file (`[tool].astro` gives
 *   `_tool_.css`), and Cloudflare Pages' special files (`_headers`, `_redirects`) are why the preview
 *   server (scripts/serve.ts) refuses such names. `assetFileNames` strips the leading underscores.
 * - `virtual:anypdf/third-party` holds every third-party notice the build ships, collected from the
 *   installed packages, the engine and font manifests and the served packs (scripts/lib/third-party.ts,
 *   P1-18): the licences page and /third-party-licenses.txt render it.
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
      thirdPartyVitePlugin(),
    ],
    worker: {
      format: 'es',
      rolldownOptions: {
        output: {
          // What a worker shares with its lazy chunks (the tools worker and its pdf-lib chunk share
          // engine-api and fflate) goes into a chunk of its own. Left in the worker's entry, the
          // lazy chunk imports the entry by URL, and WebKit evaluates the entry a second time: a
          // second `exposeJobWorker` answers jobs with "not initialised" and a second `EngineError`
          // class breaks `instanceof` (P1-13). postbuild fails if a chunk imports a worker entry.
          codeSplitting: {
            groups: [
              {
                name: 'worker-deps',
                test: /[\\/]packages[\\/]engine-api[\\/]|[\\/]node_modules[\\/]fflate[\\/]/,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
    },
    build: {
      rolldownOptions: {
        output: {
          // Astro's own rule (strip its `@_@` page marker), plus: no leading underscores.
          assetFileNames: (asset) => {
            const raw = (asset.names[0] ?? '').split('@_@')[0] ?? '';
            const dot = raw.lastIndexOf('.');
            const name = (dot > 0 ? raw.slice(0, dot) : raw).replace(/^_+/, '') || 'asset';
            return `_astro/${name}.[hash][extname]`;
          },
        },
      },
    },
    define: { __ANYPDF_BUILD__: JSON.stringify(readBuildInfo()) },
  },
  devToolbar: { enabled: false },
  // Link prefetching is off: public pages ship no JavaScript (Development.md §10).
  prefetch: false,
});
