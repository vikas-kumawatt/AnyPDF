/**
 * Post-build step (ADR-0001 §4, architecture §8), run by `pnpm build` after `astro build`:
 * 1. Finds every inline <script> and <style> in dist/**\/*.html and adds their sha256 hashes to
 *    script-src and style-src in dist/_headers. 'unsafe-inline' is never added.
 * 2. Fails the build on any style="" attribute: the CSP has no 'unsafe-hashes', so keep `style` props
 *    out of server-rendered markup (ADR-0001 §6 question 1).
 * 3. Fails if the CSP line exceeds Cloudflare's 2,000-character line limit, or if the CSP contains a
 *    source PRD §6.3 rules out ('unsafe-inline', a scheme or wildcard…; assertProductionCsp, P1-05).
 * 4. Moves each localised 404 page from dist/{locale}/404/index.html to dist/{locale}/404.html, where
 *    Cloudflare Pages looks for the nearest 404 page (P1-19).
 * 5. Builds the service worker, dist/sw.js, with the precache list of scripts/lib/precache.ts (P1-04).
 * 6. Fails if a JS chunk imports a worker's entry file (scripts/lib/worker-chunks.ts, P1-13): WebKit
 *    would run that worker twice.
 * 7. Writes the served packs to dist/packs/ (scripts/lib/packs.ts): today the synthetic developer test
 *    pack (P1-07, scripts/lib/test-pack.ts), which /dev/packs/, Settings and e2e/packs.spec.ts install. Packs are never precached (precache.ts picks
 *    pages, their JS and CSS, Latin fonts and root files only).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { addSources, assertProductionCsp, cspHash, findInline } from './lib/csp.ts';
import { listFiles } from './lib/files.ts';
import { precacheEntries } from './lib/precache.ts';
import { buildServiceWorker } from './lib/sw-build.ts';
import { servedPacks } from './lib/packs.ts';
import { importsOfWorkerEntries } from './lib/worker-chunks.ts';
import { launchPath, MANIFEST_URL, offlinePath } from '../src/pwa/config.ts';

const DIST = join(import.meta.dirname, '..', 'dist');
const MAX_LINE = 2000;

for (const file of listFiles(DIST).filter((f) => /^[^/]+\/404\/index\.html$/.test(f))) {
  const dir = join(DIST, file.split('/')[0] ?? '');
  renameSync(join(dir, '404', 'index.html'), join(dir, '404.html'));
  rmSync(join(dir, '404'), { recursive: true });
}
if (!existsSync(join(DIST, '404.html'))) {
  console.error('postbuild: dist/404.html is missing');
  process.exit(1);
}

const scriptHashes = new Set<string>();
const styleHashes = new Set<string>();
const problems: string[] = [];
const htmlFiles = listFiles(DIST).filter((f) => f.endsWith('.html'));

for (const file of htmlFiles) {
  const found = findInline(readFileSync(join(DIST, file), 'utf8'));
  for (const s of found.scripts) scriptHashes.add(cspHash(s));
  for (const s of found.styles) styleHashes.add(cspHash(s));
  for (const tag of found.styleAttributes) {
    problems.push(
      `${file}: style="" attribute is blocked by style-src 'self': ${tag.slice(0, 120)}`,
    );
  }
}

const headersPath = join(DIST, '_headers');
const lines = readFileSync(headersPath, 'utf8').split('\n');
const cspIndexes = lines.flatMap((l, i) => (/^\s+Content-Security-Policy:/.test(l) ? [i] : []));
if (cspIndexes.length !== 1) {
  problems.push(
    `dist/_headers must have exactly one Content-Security-Policy line, found ${String(cspIndexes.length)}`,
  );
} else {
  const i = cspIndexes[0] ?? 0;
  const line = lines[i] ?? '';
  const indent = /^\s+/.exec(line)?.[0] ?? '  ';
  const value = line.slice(line.indexOf(':') + 1).trim();
  let csp = addSources(value, 'script-src', scriptHashes);
  csp = addSources(csp, 'style-src', styleHashes);
  // The dev server's relaxations (scripts/lib/dev-headers.ts) or any other loosening never ship.
  try {
    assertProductionCsp(csp);
  } catch (e) {
    problems.push((e as Error).message);
  }
  const updated = `${indent}Content-Security-Policy: ${csp}`;
  if (updated.length > MAX_LINE) {
    problems.push(
      `CSP line is ${String(updated.length)} characters; Cloudflare allows ${String(MAX_LINE)}. Reduce the number of distinct inline scripts.`,
    );
  }
  lines[i] = updated;
}

problems.push(
  ...importsOfWorkerEntries(listFiles(DIST), (f) => readFileSync(join(DIST, f), 'utf8')),
);

if (problems.length > 0) {
  for (const p of problems) console.error(`postbuild: ${p}`);
  process.exit(1);
}

writeFileSync(headersPath, lines.join('\n'));

for (const pack of servedPacks()) {
  rmSync(join(DIST, 'packs', pack.manifest.id), { recursive: true, force: true });
  for (const [path, data] of pack.served) {
    const target = join(DIST, 'packs', path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
}

// The default locale's URL segment: its code in lowercase (locales.json, ADR-0008 §6 question 2).
const { sourceLocale } = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', '..', '..', 'packages', 'i18n', 'locales.json'),
    'utf8',
  ),
) as { sourceLocale: string };
const defaultSegment = sourceLocale.toLowerCase();
const precache = precacheEntries(listFiles(DIST), (f) => readFileSync(join(DIST, f)));
for (const url of ['/', MANIFEST_URL, offlinePath(defaultSegment)]) {
  if (!precache.some((e) => e.url === url)) {
    console.error(`postbuild: ${url} is missing from the precache`);
    process.exit(1);
  }
}
const sw = await buildServiceWorker({
  entry: join(import.meta.dirname, '..', 'src', 'sw', 'sw.ts'),
  precache,
  defaultSegment,
  shareRedirect: launchPath(defaultSegment, 'share'),
});
writeFileSync(join(DIST, 'sw.js'), sw);

console.log(`postbuild: sw.js with ${String(precache.length)} precached URLs`);
console.log(
  `postbuild: ${String(htmlFiles.length)} HTML files; ${String(scriptHashes.size)} inline script hash(es) and ${String(styleHashes.size)} inline style hash(es) written to dist/_headers`,
);
