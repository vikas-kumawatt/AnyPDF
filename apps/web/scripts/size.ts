/**
 * `pnpm size`: checks the built site in dist/ against the budgets in Development.md §10 (PRD §6.1).
 * Run after `pnpm build`. Exits 1 if any budget is exceeded.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { listFiles } from './lib/files.ts';
import { DEV_PAGE, precacheEntries } from './lib/precache.ts';
import { BUDGETS, KiB, hasIsland, jsClosure, pageJsEntries, preloadedFonts } from './lib/size.ts';
import { findInline } from './lib/csp.ts';
import { inlineBootScript } from '../src/site/theme-script.ts';
import { SW_URL } from '../src/pwa/config.ts';

const DIST = join(import.meta.dirname, '..', 'dist');
const APP_PAGE = /^[^/]+\/(workspace|viewer|workflows|settings)\/index\.html$/;

const files = listFiles(DIST);
const gzCache = new Map<string, number>();
const read = (url: string) => readFileSync(join(DIST, url), 'utf8');
const gz = (url: string): number => {
  let size = gzCache.get(url);
  if (size === undefined) {
    size = gzipSync(readFileSync(join(DIST, url)), { level: 9 }).length;
    gzCache.set(url, size);
  }
  return size;
};
const kib = (n: number) => `${(n / KiB).toFixed(1)} KiB`;

// The boot scripts are allowed on every page, byte for byte: the theme (P1-02) and the service worker
// registration (P1-04). Any other inline script on a public page fails the budget.
const bootScript = (name: string) =>
  inlineBootScript(readFileSync(join(import.meta.dirname, '..', 'src', 'site', name), 'utf8'));
const BOOT_SCRIPTS = [
  { file: 'theme-boot.js', text: bootScript('theme-boot.js'), budget: BUDGETS.themeBootScriptGzip },
  { file: 'pwa-boot.js', text: bootScript('pwa-boot.js'), budget: BUDGETS.pwaBootScriptGzip },
];
const ALLOWED_INLINE = new Set(BOOT_SCRIPTS.map((b) => b.text));

// The root language chooser's script (P1-29) is allowed on /index.html only, byte for byte, with the
// same size budget.
const ROOT_BOOT = inlineBootScript(
  readFileSync(join(import.meta.dirname, '..', 'src', 'site', 'root-boot.js'), 'utf8'),
);

const failures: string[] = [];
const bootGzip = BOOT_SCRIPTS.map((b) => {
  const bytes = gzipSync(b.text, { level: 9 }).length;
  if (bytes > b.budget)
    failures.push(`boot script src/site/${b.file} ${kib(bytes)} > ${kib(b.budget)}`);
  return `${b.file} ${kib(bytes)}`;
});
const rootBootGzip = gzipSync(ROOT_BOOT, { level: 9 }).length;
if (rootBootGzip > BUDGETS.themeBootScriptGzip) {
  failures.push(
    `root boot script ${kib(rootBootGzip)} > ${kib(BUDGETS.themeBootScriptGzip)} (src/site/root-boot.js)`,
  );
}
const worst = { tool: { page: '', bytes: 0 }, app: { page: '', bytes: 0 } };
let publicNoJs = 0;
let devPages = 0;

for (const page of files.filter((f) => f.endsWith('.html'))) {
  const html = read(page);
  const closure = jsClosure(pageJsEntries(html), (url) => read(url));
  const bytes = closure.reduce((sum, url) => sum + gz(url), 0);
  const inlineScripts = findInline(html)
    .scripts.filter((s) => !ALLOWED_INLINE.has(s))
    .filter((s) => !(page === 'index.html' && s === ROOT_BOOT)).length;

  if (DEV_PAGE.test(page)) {
    // Developer pages (/dev/tokens/, the /dev/ui/ catalogue) are not part of the product budgets.
    devPages++;
  } else if (APP_PAGE.test(page)) {
    if (bytes > worst.app.bytes) worst.app = { page, bytes };
    if (bytes > BUDGETS.appRouteGzip)
      failures.push(`${page}: app route JS ${kib(bytes)} > ${kib(BUDGETS.appRouteGzip)}`);
  } else if (hasIsland(html)) {
    if (bytes > worst.tool.bytes) worst.tool = { page, bytes };
    if (bytes > BUDGETS.toolIslandGzip)
      failures.push(`${page}: island JS ${kib(bytes)} > ${kib(BUDGETS.toolIslandGzip)}`);
  } else {
    publicNoJs++;
    if (bytes > BUDGETS.publicPageJs || inlineScripts > 0) {
      failures.push(
        `${page}: a public page without islands loads JS (${kib(bytes)}, ${String(inlineScripts)} inline script(s))`,
      );
    }
  }

  const fonts = preloadedFonts(html);
  if (fonts.length > BUDGETS.preloadedFontsPerPage) {
    failures.push(
      `${page}: ${String(fonts.length)} preloaded fonts > ${String(BUDGETS.preloadedFontsPerPage)}`,
    );
  }
  for (const font of fonts) {
    const size = readFileSync(join(DIST, font)).length;
    if (size > BUDGETS.preloadedFontBytes)
      failures.push(
        `${page}: preloaded font ${font} is ${kib(size)} > ${kib(BUDGETS.preloadedFontBytes)}`,
      );
  }
}

// The offline copy: every URL the service worker precaches (scripts/lib/precache.ts), plus sw.js itself.
const swFile = SW_URL.slice(1);
if (!files.includes(swFile)) failures.push(`dist/${swFile} is missing (run pnpm build)`);
const entries = precacheEntries(files, (f) => readFileSync(join(DIST, f)));
const precache =
  entries.reduce((sum, e) => sum + gz(e.file), 0) + (files.includes(swFile) ? gz(swFile) : 0);
if (precache > BUDGETS.precacheGzip)
  failures.push(`precache ${kib(precache)} > ${kib(BUDGETS.precacheGzip)}`);
const fontBytes = entries
  .filter((e) => e.file.endsWith('.woff2'))
  .reduce((sum, e) => sum + gz(e.file), 0);

// Every served file, engines included (dist/engines/, P1-08), must fit Cloudflare's per-file limit.
for (const file of files) {
  const bytes = statSync(join(DIST, file)).size;
  if (bytes > BUDGETS.servedFileBytes)
    failures.push(
      `${file} is ${kib(bytes)} > ${kib(BUDGETS.servedFileBytes)} (Cloudflare Pages limit)`,
    );
}
// Engines load on demand and are not precached (still-open.md §6: P1-04 decides); reported only.
const engines = files.filter((f) => f.startsWith('engines/'));
const enginesGzip = engines.reduce((sum, f) => sum + gz(f), 0);

console.log(
  `size: public pages with no script file: ${String(publicNoJs)} (inline boot scripts, gzip: ${bootGzip.join(', ')}; root chooser ${kib(rootBootGzip)} on / only)`,
);
console.log(
  `size: largest tool-island page: ${kib(worst.tool.bytes)} gzip (${worst.tool.page || 'none'}), budget ${kib(BUDGETS.toolIslandGzip)}`,
);
console.log(
  `size: largest app route: ${kib(worst.app.bytes)} gzip (${worst.app.page || 'none'}), budget ${kib(BUDGETS.appRouteGzip)}`,
);
console.log(`size: developer pages (/dev/, not budgeted): ${String(devPages)}`);
console.log(
  `size: precache (${String(entries.length)} URLs + sw.js): ${kib(precache)} gzip, of which fonts ${kib(fontBytes)}; budget ${kib(BUDGETS.precacheGzip)}`,
);

console.log(
  `size: dist/engines (on demand, not in the precache): ${String(engines.length)} files, ${kib(enginesGzip)} gzip`,
);

if (failures.length > 0) {
  for (const f of failures) console.error(`size: FAIL ${f}`);
  process.exit(1);
}
console.log('size: all budgets met');
