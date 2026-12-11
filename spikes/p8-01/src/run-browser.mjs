// P8-01 spike (d): cold start and warm DOCX -> PDF conversion in Chromium (the preinstalled
// Playwright browser). Usage: node spikes/p8-01/src/run-browser.mjs <LibreOffice output dir> [rounds]
// Each round is a fresh browser context with the HTTP cache disabled, so every round is a cold start.
// Writes results/browser.json and the PDFs of the last round to .cache/wasm/.
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { startServer } from './server.mjs';

const SPIKE = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(SPIKE, '..', '..');
const loDir = process.argv[2];
const rounds = Number(process.argv[3] ?? 3);
if (!loDir) throw new Error('usage: run-browser.mjs <LibreOffice output dir> [rounds]');

const manifest = JSON.parse(readFileSync(join(REPO, 'bench/corpus/manifest.json'), 'utf8'));
const docx = manifest.entries.filter((e) => e.file.endsWith('.docx'));

const { server, origin } = await startServer({ loDir });
const browser = await chromium.launch();
const results = { measured: new Date().toISOString(), label: 'Measured', rounds: [] };
results.machine = {
  note: '4-vCPU cloud container, not the reference laptop',
  cpus: cpus().length,
  cpuModel: cpus()[0]?.model,
  memGiB: +(totalmem() / 2 ** 30).toFixed(1),
  browser: `chromium ${browser.version()}`,
};

for (let r = 0; r < rounds; r++) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(origin + '/spike/index.html');
  const t0 = Date.now();
  const boot = await page.evaluate(() => window.spike.boot());
  boot.wallMs = Date.now() - t0;
  const heapAfterBoot = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const conversions = [];
  // Pass 1 converts each file once (the first one after boot is the "first conversion");
  // pass 2 repeats all of them on the warm instance.
  for (const pass of [1, 2]) {
    for (const f of docx) {
      const name = f.file.split('/').pop();
      const c = await page.evaluate(
        ([n, u]) => window.spike.convert(n, u),
        [name, '/corpus/' + f.file],
      );
      conversions.push({ pass, id: f.id, name, ...c });
      if (!c.ok) console.error(`round ${r} ${name}: ${c.error}`);
    }
  }
  const log = await page.evaluate(() => window.spike.log.slice(-40));
  results.rounds.push({ round: r, boot, heapAfterBoot, conversions, errors, log });
  console.log(
    `round ${r}: ready ${boot.marks.ready.toFixed(0)} ms; ` +
      conversions
        .map((c) => `${c.pass}:${c.name}=${c.ok ? c.totalMs.toFixed(0) : 'FAIL'}`)
        .join(' '),
  );
  await context.close();
}

await browser.close();
server.close();
writeFileSync(join(SPIKE, 'results', 'browser.json'), JSON.stringify(results, null, 1) + '\n');
