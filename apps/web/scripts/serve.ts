/**
 * Serves apps/web/dist like Cloudflare Pages does, for e2e tests and local checks: index.html for
 * directory URLs, a 308 to the slash form for directory URLs without one, the nearest 404.html up the tree for misses, and the
 * response headers from dist/_headers (scripts/lib/headers.ts). Dev-only; never deployed.
 * Usage: pnpm preview [port], or node scripts/serve.ts [port] [dir]   (default 4321 and apps/web/dist,
 * binds 127.0.0.1). e2e/pwa.spec.ts serves a copy of dist from another directory, so it can stop the
 * server (network off) and change sw.js (a new version) without touching the shared preview.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { headersFor, parseHeaders } from './lib/headers.ts';

const DIST = process.argv[3] ?? join(import.meta.dirname, '..', 'dist');
const PORT = Number(process.argv[2] ?? process.env['PORT'] ?? 4321);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};

if (!existsSync(join(DIST, '_headers'))) {
  console.error('preview: dist/_headers not found. Run `pnpm build` first.');
  process.exit(1);
}
const rules = parseHeaders(readFileSync(join(DIST, '_headers'), 'utf8'));

/** The nearest 404.html walking up from the request path, as Cloudflare Pages does (Inferred). */
function notFound(safe: string): { file: string; status: number } {
  const parts = safe.split('/').filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const file = join(DIST, ...parts.slice(0, i), '404.html');
    if (existsSync(file)) return { file, status: 404 };
  }
  return { file: join(DIST, '404.html'), status: 404 };
}

function resolveFile(pathname: string): { file: string; status: number } | { redirect: string } {
  const safe = normalize(decodeURIComponent(pathname)).split(sep).join('/');
  if (safe.includes('..')) return { file: join(DIST, '404.html'), status: 404 };
  const candidate = join(DIST, safe);
  if (existsSync(candidate) && statSync(candidate).isDirectory()) {
    if (!pathname.endsWith('/')) return { redirect: `${pathname}/` };
    const index = join(candidate, 'index.html');
    if (existsSync(index)) return { file: index, status: 200 };
  } else if (existsSync(candidate) && !safe.split('/').pop()?.startsWith('_')) {
    return { file: candidate, status: 200 };
  }
  return notFound(safe);
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const resolved = resolveFile(url.pathname);
  for (const [name, value] of headersFor(rules, url.pathname)) res.setHeader(name, value);
  if ('redirect' in resolved) {
    res.writeHead(308, { location: resolved.redirect + url.search });
    res.end();
    return;
  }
  res.setHeader('content-type', TYPES[extname(resolved.file)] ?? 'application/octet-stream');
  res.writeHead(resolved.status);
  res.end(req.method === 'HEAD' ? undefined : readFileSync(resolved.file));
}).listen(PORT, '127.0.0.1', () => {
  console.log(`preview: http://127.0.0.1:${String(PORT)}/ (dist with _headers)`);
});
