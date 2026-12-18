import { join } from 'node:path';
import { build, type Rolldown } from 'vite';
import type { PrecacheEntry } from './precache.ts';

/**
 * Bundles src/sw/sw.ts into one classic script (an IIFE: no module service worker, no importScripts)
 * with the precache list and the worker's settings compiled in (P1-04, ADR-0009 §3).
 * Workbox's development logging is removed by defining NODE_ENV as production.
 */
export async function buildServiceWorker(options: {
  entry: string;
  precache: readonly PrecacheEntry[];
  defaultSegment: string;
  shareRedirect: string;
}): Promise<string> {
  const manifest = options.precache.map(({ url, revision }) => ({ url, revision }));
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
      'self.__WB_MANIFEST': JSON.stringify(manifest),
      'self.__ANYPDF_SW__': JSON.stringify({
        defaultSegment: options.defaultSegment,
        shareRedirect: options.shareRedirect,
      }),
    },
    build: {
      write: false,
      emptyOutDir: false,
      outDir: join(options.entry, '..', '.sw-out'),
      minify: true,
      sourcemap: false,
      target: 'es2022',
      lib: { entry: options.entry, formats: ['iife'], name: 'anypdfSw', fileName: () => 'sw.js' },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
  const chunk = outputs
    .flatMap((o) => o.output)
    .find((o): o is Rolldown.OutputChunk => o.type === 'chunk');
  if (!chunk) throw new Error('sw-build: no output chunk');
  if (chunk.code.includes('__WB_MANIFEST') || chunk.code.includes('__ANYPDF_SW__'))
    throw new Error('sw-build: a build-time value was not injected');
  return chunk.code;
}
