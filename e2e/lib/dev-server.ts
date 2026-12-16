/**
 * Starts `astro dev` for apps/web through Astro's API, for e2e/dev-headers.spec.ts (P1-05).
 * Run with cwd = apps/web: node ../../e2e/lib/dev-server.ts <port> <cache dir>
 * Prints "ready <origin>" on stdout once the server listens, and stops on SIGTERM.
 *
 * Uses the API rather than the `astro dev` command, which can detach into a background process, and a
 * child process because Astro resolves its entry points from the working directory (memory.md,
 * 2026-12-14, "Building the Astro app against other tokens"). Separate cache directories keep it from
 * touching the build's.
 */
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [portArg, cacheArg] = process.argv.slice(2);
if (!portArg || !cacheArg) {
  console.error('usage: node e2e/lib/dev-server.ts <port> <cache dir>');
  process.exit(2);
}
const cacheDir = resolve(cacheArg);
const root = process.cwd();
const require = createRequire(join(root, 'package.json'));
const { dev } = (await import(pathToFileURL(require.resolve('astro')).href)) as {
  dev: (config: Record<string, unknown>) => Promise<{ stop: () => Promise<void> }>;
};

process.env['ASTRO_TELEMETRY_DISABLED'] = '1';
const server = await dev({
  root,
  cacheDir: join(cacheDir, 'astro'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: Number(portArg) },
  vite: { cacheDir: join(cacheDir, 'vite'), server: { strictPort: true } },
});
console.log(`ready http://127.0.0.1:${portArg}`);
process.on('SIGTERM', () => {
  void server.stop().then(() => process.exit(0));
});
