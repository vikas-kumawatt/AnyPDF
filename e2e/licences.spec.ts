import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SERVED_ENGINES } from '../apps/web/scripts/lib/engines.ts';
import { servedPacks } from '../apps/web/scripts/lib/packs.ts';
import { shippedNpmPackages } from '../apps/web/scripts/lib/third-party.ts';
import { expect, test } from './fixtures.ts';

/**
 * P1-18 acceptance: "the licences page lists all bundled third-party notices". The built page and
 * /third-party-licenses.txt are compared with the sources of what ships, read here independently:
 * the npm packages the site depends on (the same walk the build uses; the unit test
 * apps/web/scripts/lib/third-party.test.ts checks it against the licence gate's package list), the
 * font manifest, the engine manifest and the served packs.
 */
const ROOT = join(import.meta.dirname, '..');
const fontsDir = join(ROOT, 'packages', 'tokens', 'fonts');
const fonts = (
  JSON.parse(readFileSync(join(fontsDir, 'manifest.json'), 'utf8')) as {
    families: { id: string; family: string; licence: { spdx: string; version: string } }[];
  }
).families;
const engines = (
  JSON.parse(readFileSync(join(ROOT, 'wasm', 'manifest.json'), 'utf8')) as {
    engines: Record<string, { version: string; licence: { spdx: string } }>;
  }
).engines;

function expectedKeys(): string[] {
  return [
    'anypdf',
    ...SERVED_ENGINES.map((e) => `engine:${e.engine}`),
    ...fonts.map((f) => `font:${f.id}`),
    ...servedPacks().flatMap((p) =>
      p.manifest.licences.map((l) => `pack:${p.manifest.id}:${l.name}`),
    ),
    ...shippedNpmPackages().map((p) => `npm:${p.name}@${p.version}`),
  ];
}

test('the licences page lists every component the build ships', async ({ page, request }) => {
  await page.goto('/en/licenses/');
  const keys = await page
    .locator('[data-licence-entry]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-licence-entry') ?? ''));
  expect(keys.sort()).toEqual(expectedKeys().sort());

  for (const f of fonts) {
    const entry = page.locator(`[data-licence-entry="font:${f.id}"]`);
    await expect(entry.locator('h3')).toHaveText(f.family);
    await expect(entry.locator('[data-licence-spdx]')).toHaveText(f.licence.spdx);
    const ofl = readFileSync(join(fontsDir, 'licences', `${f.id}.OFL.txt`), 'utf8').trim();
    expect(await entry.locator('[data-licence-text] pre').textContent()).toBe(ofl);
  }
  for (const { engine } of SERVED_ENGINES) {
    const entry = page.locator(`[data-licence-entry="engine:${engine}"]`);
    await expect(entry.locator('[data-licence-spdx]')).toHaveText(
      engines[engine]?.licence.spdx ?? '',
    );
    // The licence files served with the engine are linked and served.
    for (const href of await entry
      .locator('dd a[href^="/engines/"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))) {
      expect((await request.get(href)).status(), href).toBe(200);
    }
  }

  const text = await (await request.get('/third-party-licenses.txt')).text();
  for (const f of fonts) {
    expect(text).toContain(`${f.family} ${f.licence.version}`);
    expect(text).toContain(
      readFileSync(join(fontsDir, 'licences', `${f.id}.OFL.txt`), 'utf8').trim(),
    );
  }
  for (const p of shippedNpmPackages()) expect(text).toContain(`${p.name} ${p.version}`);
  for (const { engine } of SERVED_ENGINES)
    expect(text).toContain(`${engine} ${engines[engine]?.version ?? ''}`);
});

test('Settings and the footer link to the licences', async ({ page }) => {
  await page.goto('/fr/settings/');
  await expect(page.locator('[data-licences-page]')).toHaveAttribute('href', '/fr/licenses/');
  await expect(page.locator('[data-licences-text]')).toHaveAttribute(
    'href',
    '/third-party-licenses.txt',
  );
  await page.locator('[data-licences-page]').click();
  await expect(page.locator('[data-licence-entry="anypdf"]')).toBeVisible();
});
