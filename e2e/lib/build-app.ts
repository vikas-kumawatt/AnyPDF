/**
 * Builds apps/web against another token build, for the P1-26 acceptance test (e2e/tokens.spec.ts).
 * Run with cwd = apps/web: node e2e/lib/build-app.ts <tokens build dir> <out dir> <cache dir>
 *
 * Uses Astro's build API. The inline config is merged with apps/web/astro.config.ts; the only change
 * is that `@anypdf/tokens` and its CSS files resolve to the given token build instead of
 * packages/tokens/build. Runs in its own process because Astro resolves its prerender entry from the
 * working directory.
 */
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [tokensOut, outDir, cacheDir] = process.argv.slice(2).map((p) => resolve(p));
if (!tokensOut || !outDir || !cacheDir) {
  console.error('usage: node e2e/lib/build-app.ts <tokens build dir> <out dir> <cache dir>');
  process.exit(2);
}

const root = process.cwd();
const require = createRequire(join(root, 'package.json'));
const { build } = (await import(pathToFileURL(require.resolve('astro')).href)) as {
  build: (config: Record<string, unknown>) => Promise<void>;
};

process.env['ASTRO_TELEMETRY_DISABLED'] = '1';
await build({
  root,
  outDir,
  cacheDir: join(cacheDir, 'astro'),
  logLevel: 'error',
  vite: {
    cacheDir: join(cacheDir, 'vite'),
    resolve: {
      alias: [
        {
          find: /^@anypdf\/tokens\/(tokens|theme|fonts)\.css$/,
          replacement: `${tokensOut}/$1.css`,
        },
        { find: /^@anypdf\/tokens$/, replacement: `${tokensOut}/tokens.ts` },
      ],
    },
  },
});
