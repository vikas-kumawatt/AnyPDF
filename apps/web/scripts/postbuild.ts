/**
 * Post-build step (ADR-0001 §4, architecture §8), run by `pnpm build` after `astro build`:
 * 1. Finds every inline <script> and <style> in dist/**\/*.html and adds their sha256 hashes to
 *    script-src and style-src in dist/_headers. 'unsafe-inline' is never added.
 * 2. Fails the build on any style="" attribute: the CSP has no 'unsafe-hashes', so keep `style` props
 *    out of server-rendered markup (ADR-0001 §6 question 1).
 * 3. Fails if the CSP line exceeds Cloudflare's 2,000-character line limit.
 * 4. Moves each localised 404 page from dist/{locale}/404/index.html to dist/{locale}/404.html, where
 *    Cloudflare Pages looks for the nearest 404 page (P1-19).
 * 5. Writes the synthetic developer test pack to dist/packs/dev-test/ (P1-07, scripts/lib/test-pack.ts),
 *    which /dev/packs/ and e2e/packs.spec.ts install.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { addSources, cspHash, findInline } from './lib/csp.ts';
import { listFiles } from './lib/files.ts';
import { buildTestPack } from './lib/test-pack.ts';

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
  const updated = `${indent}Content-Security-Policy: ${csp}`;
  if (updated.length > MAX_LINE) {
    problems.push(
      `CSP line is ${String(updated.length)} characters; Cloudflare allows ${String(MAX_LINE)}. Reduce the number of distinct inline scripts.`,
    );
  }
  lines[i] = updated;
}

if (problems.length > 0) {
  for (const p of problems) console.error(`postbuild: ${p}`);
  process.exit(1);
}

writeFileSync(headersPath, lines.join('\n'));

const testPack = buildTestPack();
rmSync(join(DIST, 'packs', testPack.manifest.id), { recursive: true, force: true });
for (const [path, data] of testPack.served) {
  const target = join(DIST, 'packs', path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
}

console.log(
  `postbuild: ${String(htmlFiles.length)} HTML files; ${String(scriptHashes.size)} inline script hash(es) and ${String(styleHashes.size)} inline style hash(es) written to dist/_headers`,
);
