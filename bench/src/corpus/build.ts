/**
 * Builds the benchmark corpus from the generator specs and writes bench/corpus/manifest.json.
 *
 *   pnpm bench:corpus                  # all committed files (needs fonts and Chromium)
 *   pnpm bench:corpus --large          # also the large on-demand files (gitignored)
 *   pnpm bench:corpus --only damaged   # ids or categories containing this text
 *   pnpm bench:corpus --no-browser     # skip Chromium specs, keep their existing entries
 *
 * `--only` may select any subset: files it does not select keep their previous manifest entry,
 * and on-demand files that are not built here (or were never built) are left alone.
 * Fonts (`pnpm bench:fonts`) are checked before anything is built, and only when a selected spec
 * needs them.
 *
 * Specs whose output does not depend on Chromium are deterministic: the same generator code
 * gives the same bytes. Chromium-made files depend on the Chromium version, so they are
 * committed and their manifest entry records the version.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { assertFontsReady } from './fonts.ts';
import { launchBrowser } from './browser.ts';
import { ALL_SPECS } from './sets/index.ts';
import { scanForPersonalData } from './pii.ts';
import {
  CATEGORIES,
  type BrowserLike,
  type Manifest,
  type ManifestEntry,
  type Spec,
} from './types.ts';
import { CORPUS_DIR, sha256 } from '../gen/util.ts';

export const FILES_DIR = join(CORPUS_DIR, 'files');
export const TRUTH_DIR = join(CORPUS_DIR, 'truth');
export const MANIFEST_PATH = join(CORPUS_DIR, 'manifest.json');
export const CORPUS_VERSION = 'v0';

export function readManifest(): Manifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;
}

function licenceFor(contains: string[] | undefined): string {
  return contains?.some((c) => c.includes('OFL-1.1')) ? 'Apache-2.0 AND OFL-1.1' : 'Apache-2.0';
}

async function main() {
  const args = process.argv.slice(2);
  const large = args.includes('--large');
  const noBrowser = args.includes('--no-browser');
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? args[onlyIdx + 1] : undefined;
  if (onlyIdx >= 0 && (!only || only.startsWith('--')))
    fail('--only needs a value: an id or category, or part of one.');

  const old = existsSync(MANIFEST_PATH) ? readManifest() : undefined;
  const oldById = new Map(old?.entries.map((e) => [e.id, e]) ?? []);
  const ids = new Set<string>();
  for (const s of ALL_SPECS) {
    if (ids.has(s.id)) throw new Error(`duplicate spec id ${s.id}`);
    ids.add(s.id);
  }

  let browser: (BrowserLike & { close(): Promise<void> }) | undefined;
  const ctx = {
    browser: async () => (browser ??= await launchBrowser()),
  };

  const entries: ManifestEntry[] = [];
  const selected = (s: Spec) =>
    (!only || s.id.includes(only) || s.category.includes(only)) &&
    (s.storage !== 'generated' || large) &&
    !(s.browser && noBrowser);
  const toBuild = ALL_SPECS.filter(selected);
  if (!toBuild.length)
    fail(
      `nothing to build${only ? ` for --only ${only}` : ''}${large ? '' : ' (on-demand files need --large)'}.`,
    );
  // Fail before writing anything, not halfway through the build.
  if (toBuild.some((s) => s.fonts !== false)) {
    try {
      assertFontsReady();
    } catch (e) {
      fail((e as Error).message);
    }
  }

  for (const spec of ALL_SPECS) {
    const prev = oldById.get(spec.id);
    if (!selected(spec)) {
      if (prev) entries.push(prev);
      else if (spec.storage === 'generated') entries.push(placeholder(spec));
      else console.warn(`skipped ${spec.id} and it has no previous entry`);
      continue;
    }
    const t0 = performance.now();
    const built = await spec.build(ctx);
    const path = join(FILES_DIR, spec.file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, built.bytes);
    let truthRel: string | undefined;
    if (built.truth) {
      truthRel = `${spec.id}.json`;
      writeFileSync(join(TRUTH_DIR, truthRel), JSON.stringify(built.truth, null, 1) + '\n');
    } else rmSync(join(TRUTH_DIR, `${spec.id}.json`), { force: true });
    const tool =
      built.tool ?? (spec.browser ? `chromium ${browser?.version ?? '?'}` : 'anypdf-bench-writer');
    entries.push(entryFor(spec, built.bytes, truthRel, tool, built.contains, built.pages));
    const ms = (performance.now() - t0).toFixed(0);
    console.log(`${spec.id.padEnd(44)} ${String(built.bytes.length).padStart(10)} B  ${ms} ms`);
  }
  await browser?.close();

  const pii = scanForPersonalData(entries, FILES_DIR, TRUTH_DIR);
  if (pii.length) {
    for (const f of pii) console.error(`personal-data check: ${f}`);
    process.exit(1);
  }

  entries.sort((a, b) => a.id.localeCompare(b.id));
  const counts: Record<string, number> = { total: entries.length };
  for (const c of CATEGORIES) counts[c] = entries.filter((e) => e.category === c).length;
  const manifest: Manifest = {
    $comment: [
      'AnyPDF benchmark corpus manifest (P0-07). Generated by `pnpm bench:corpus`; do not edit by hand.',
      'Every file is synthetic, generated by the code under bench/src. None contains personal data, PHI or customer documents (Development.md §8).',
      'storage "generated" files are large and deterministic: build them with `pnpm bench:corpus --large`; their sha256 is checked.',
      'Licence: generated files are Apache-2.0 like the repository; files that embed font subsets also carry OFL-1.1 (see provenance.contains).',
    ],
    version: 1,
    corpus: CORPUS_VERSION,
    // Unchanged entries keep the old date, so a rebuild with no changes leaves the manifest identical.
    generated:
      old && JSON.stringify(old.entries) === JSON.stringify(entries)
        ? old.generated
        : new Date().toISOString().slice(0, 10),
    counts,
    entries,
  };
  writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`manifest: ${String(entries.length)} entries`);
}

function fail(message: string): never {
  console.error(`bench:corpus: ${message}`);
  process.exit(1);
}

function entryFor(
  spec: Spec,
  bytes: Uint8Array,
  truth: string | undefined,
  tool: string,
  contains: string[] | undefined,
  pages: number | undefined,
): ManifestEntry {
  const expect = spec.expect ? { ...spec.expect } : undefined;
  if (expect && pages !== undefined && expect.pages === undefined && expect.opens)
    expect.pages = pages;
  const e: ManifestEntry = {
    id: spec.id,
    file: spec.file,
    format: spec.file.split('.').pop() ?? '',
    category: spec.category,
    purposes: spec.purposes,
    tags: spec.tags,
    description: spec.description,
    storage: spec.storage ?? 'committed',
    bytes: bytes.length,
    sha256: sha256(bytes),
    provenance: {
      origin: 'synthetic',
      generator: spec.generator,
      tool,
      licence: licenceFor(contains),
      personalData: 'none',
    },
  };
  if (spec.lang) e.lang = spec.lang;
  if (spec.script) e.script = spec.script;
  if (expect) e.expect = expect;
  if (truth) e.truth = truth;
  if (contains?.length) e.provenance.contains = contains;
  return e;
}

function placeholder(spec: Spec): ManifestEntry {
  return {
    ...entryFor(spec, new Uint8Array(0), undefined, 'anypdf-bench-writer', undefined, undefined),
    bytes: 0,
    sha256: '',
  };
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) await main();
