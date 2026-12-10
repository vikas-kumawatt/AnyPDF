/**
 * Fetches the OFL fonts the corpus generators embed (as glyph subsets) into bench/.cache/fonts,
 * pinned to one google/fonts commit and checked by sha256 (bench/corpus/fonts.lock.json).
 *
 *   pnpm bench:fonts            # fetch missing fonts, verify all
 *   pnpm bench:fonts --update   # record the sha256 of newly listed fonts in the lock file
 *
 * Dev tooling only: this is the one bench file allowed to use the network (eslint.config.js).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { BENCH_DIR } from '../gen/util.ts';

export const FONT_CACHE = join(BENCH_DIR, '.cache', 'fonts');
const LOCK_PATH = join(BENCH_DIR, 'corpus', 'fonts.lock.json');

/** Font keys used by the generators, mapped to their path under ofl/ in google/fonts. */
export const FONT_FILES = {
  sans: 'notosans/NotoSans[wdth,wght].ttf',
  serif: 'notoserif/NotoSerif[wdth,wght].ttf',
  mono: 'notosansmono/NotoSansMono[wdth,wght].ttf',
  arabic: 'notosansarabic/NotoSansArabic[wdth,wght].ttf',
  hebrew: 'notosanshebrew/NotoSansHebrew[wdth,wght].ttf',
  devanagari: 'notosansdevanagari/NotoSansDevanagari[wdth,wght].ttf',
  sc: 'notosanssc/NotoSansSC[wght].ttf',
  jp: 'notosansjp/NotoSansJP[wght].ttf',
  kr: 'notosanskr/NotoSansKR[wght].ttf',
} as const;

export type FontKey = keyof typeof FONT_FILES;

interface FontLock {
  source: string;
  commit: string;
  fonts: Record<string, { path: string; sha256: string; bytes: number }>;
}

function readLock(): FontLock {
  return JSON.parse(readFileSync(LOCK_PATH, 'utf8')) as FontLock;
}

export function fontPath(key: FontKey): string {
  return join(FONT_CACHE, FONT_FILES[key].replace('/', '__'));
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** Throws if a font is missing or its checksum does not match the lock file. */
export function assertFontsReady(keys: readonly FontKey[] = Object.keys(FONT_FILES) as FontKey[]) {
  const lock = readLock();
  for (const key of keys) {
    const p = fontPath(key);
    if (!existsSync(p)) throw new Error(`Font ${key} missing: run \`pnpm bench:fonts\` first.`);
    const want = lock.fonts[key]?.sha256;
    const got = sha256(readFileSync(p));
    if (want !== got) throw new Error(`Font ${key}: sha256 ${got} does not match the lock file.`);
  }
}

async function main() {
  const update = process.argv.includes('--update');
  const lock = readLock();
  mkdirSync(FONT_CACHE, { recursive: true });
  let failed = false;
  for (const [key, path] of Object.entries(FONT_FILES)) {
    const dest = fontPath(key as FontKey);
    if (!existsSync(dest)) {
      const url = lock.source + path.replace('[', '%5B').replace(']', '%5D');
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${String(res.status)}`);
      writeFileSync(dest, new Uint8Array(await res.arrayBuffer()));
      console.log(`fetched ${key} (${path})`);
    }
    const bytes = readFileSync(dest);
    const got = sha256(bytes);
    const entry = lock.fonts[key];
    if (!entry || update) {
      lock.fonts[key] = { path, sha256: got, bytes: bytes.length };
    } else if (entry.sha256 !== got) {
      console.error(`sha256 mismatch for ${key}: ${got}, lock says ${entry.sha256}`);
      failed = true;
    }
  }
  if (update) writeFileSync(LOCK_PATH, JSON.stringify(lock, null, 2) + '\n');
  if (failed) process.exit(1);
  console.log(`fonts ok (${String(Object.keys(FONT_FILES).length)}) in ${FONT_CACHE}`);
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) await main();
