/**
 * `pnpm size`: checks the built site in dist/ against the budgets in Development.md §10 (PRD §6.1).
 * Run after `pnpm build`. Exits 1 if any budget is exceeded.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { listFiles } from './lib/files.ts';
import { BUDGETS, KiB, hasIsland, jsClosure, pageJsEntries, preloadedFonts } from './lib/size.ts';
import { findInline } from './lib/csp.ts';
import { inlineBootScript } from '../src/site/theme-script.ts';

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

// The theme boot script (P1-02) is allowed on every page, byte for byte; any other inline script on a
// public page fails the budget.
const THEME_BOOT = inlineBootScript(
  readFileSync(join(import.meta.dirname, '..', 'src', 'site', 'theme-boot.js'), 'utf8'),
);

const failures: string[] = [];
const themeBootGzip = gzipSync(THEME_BOOT, { level: 9 }).length;
if (themeBootGzip > BUDGETS.themeBootScriptGzip) {
  failures.push(
    `theme boot script ${kib(themeBootGzip)} > ${kib(BUDGETS.themeBootScriptGzip)} (src/site/theme-boot.js)`,
  );
}
const worst = { tool: { page: '', bytes: 0 }, app: { page: '', bytes: 0 } };
let publicNoJs = 0;

for (const page of files.filter((f) => f.endsWith('.html'))) {
  const html = read(page);
  const closure = jsClosure(pageJsEntries(html), (url) => read(url));
  const bytes = closure.reduce((sum, url) => sum + gz(url), 0);
  const inlineScripts = findInline(html).scripts.filter((s) => s !== THEME_BOOT).length;

  if (APP_PAGE.test(page)) {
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

const precache = files.filter((f) => f.startsWith('_astro/')).reduce((sum, f) => sum + gz(f), 0);
if (precache > BUDGETS.precacheGzip)
  failures.push(`precache (dist/_astro) ${kib(precache)} > ${kib(BUDGETS.precacheGzip)}`);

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
  `size: public pages with no JS: ${String(publicNoJs)} (theme boot script inline, ${kib(themeBootGzip)} gzip)`,
);
console.log(
  `size: largest tool-island page: ${kib(worst.tool.bytes)} gzip (${worst.tool.page || 'none'}), budget ${kib(BUDGETS.toolIslandGzip)}`,
);
console.log(
  `size: largest app route: ${kib(worst.app.bytes)} gzip (${worst.app.page || 'none'}), budget ${kib(BUDGETS.appRouteGzip)}`,
);
console.log(
  `size: dist/_astro total (precache upper bound): ${kib(precache)} gzip, budget ${kib(BUDGETS.precacheGzip)}`,
);

console.log(
  `size: dist/engines (on demand, not in the precache): ${String(engines.length)} files, ${kib(enginesGzip)} gzip`,
);

if (failures.length > 0) {
  for (const f of failures) console.error(`size: FAIL ${f}`);
  process.exit(1);
}
console.log('size: all budgets met');
