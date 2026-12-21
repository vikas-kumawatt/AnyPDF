import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { PACKAGE_DIR, firstFamily, nearestLocalFace } from '../scripts/build.mjs';
import { fontPreloads, fontPreloadsFor, locales, tokens } from '../build/tokens.ts';

/**
 * P1-27: the committed font files, their manifest and licences (packages/tokens/fonts). The files
 * themselves are made by `pnpm fonts:build` (Python + fontTools, not run here); `pnpm fonts:check`
 * rebuilds them byte for byte. These checks need only Node.
 */
const fontsDir = join(PACKAGE_DIR, 'fonts');
const repo = join(PACKAGE_DIR, '..', '..');

interface ManifestFamily {
  id: string;
  family: string;
  token?: string;
  pin?: Record<string, number>;
  fallback?: { family: string; weights: number[] };
  licence: {
    spdx: string;
    copyright: string;
    reservedFontNames: string[];
    fileSha256: string;
    modified: boolean;
  };
  faces: { style: string; mode?: string; sha256: string; subsets?: string[] }[];
  rename?: { from: string; to: string };
}
interface BuiltFile {
  file: string;
  family: string;
  familyId: string;
  unicodeRange: string;
  bytes: number;
  sha256: string;
}

const manifest = JSON.parse(readFileSync(join(fontsDir, 'manifest.json'), 'utf8')) as {
  families: ManifestFamily[];
};
const built = JSON.parse(readFileSync(join(fontsDir, 'build.json'), 'utf8')) as {
  files: BuiltFile[];
};
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** 'U+0020-007E, U+00A0' → a membership test. */
function inRange(range: string): (cp: number) => boolean {
  const parts = range.split(',').map((p) => {
    const [lo = '', hi] = p.trim().slice(2).split('-');
    return [parseInt(lo, 16), parseInt(hi ?? lo, 16)] as const;
  });
  return (cp) => parts.some(([lo, hi]) => cp >= lo && cp <= hi);
}

describe('font files', () => {
  it('build.json lists exactly the committed files, with their sha256 and size', () => {
    const onDisk = readdirSync(join(fontsDir, 'files')).sort();
    expect(built.files.map((f) => f.file).sort()).toEqual(onDisk);
    for (const f of built.files) {
      const data = readFileSync(join(fontsDir, 'files', f.file));
      expect(data.length, f.file).toBe(f.bytes);
      expect(sha256(data), f.file).toBe(f.sha256);
      expect(data.subarray(0, 4).toString('latin1'), f.file).toBe('wOF2');
    }
  });

  it('no file is small enough for Vite to inline as a data: URL (blocked by font-src self)', () => {
    // Vite's default build.assetsInlineLimit is 4096 bytes.
    for (const f of built.files) expect(f.bytes, f.file).toBeGreaterThan(4096);
  });

  it('every family ships its OFL text, verbatim from the pinned source', () => {
    for (const family of manifest.families) {
      expect(family.licence.spdx).toBe('OFL-1.1');
      const text = readFileSync(join(fontsDir, 'licences', `${family.id}.OFL.txt`));
      expect(sha256(text), family.id).toBe(family.licence.fileSha256);
      expect(text.toString('utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
    }
    expect(readdirSync(join(fontsDir, 'licences')).length).toBe(manifest.families.length);
  });

  it('a family named by a Reserved Font Name is served whole and unpinned (licence register F7)', () => {
    for (const family of manifest.families) {
      if (!family.licence.reservedFontNames.some((rfn) => family.family.includes(rfn))) continue;
      expect(family.pin, family.id).toBeUndefined();
      expect(family.licence.modified, family.id).toBe(false);
      for (const face of family.faces)
        expect(face.mode, `${family.id} ${face.style}`).toBe('whole');
    }
  });

  it('a modified family never carries a Reserved Font Name (OFL §3, licence register F7)', () => {
    // Playfair Display is subset, so it is renamed (`rename`); Noto Sans SC reserves "Source", which
    // its own name doesn't contain. fonts.py checks the built files' name tables (`pnpm fonts:check`).
    expect(manifest.families.find((f) => f.id === 'playfair-display')?.rename?.to).toBe(
      'AnyPDF Display',
    );
    for (const family of manifest.families) {
      if (family.licence.reservedFontNames.length === 0 || !family.licence.modified) continue;
      for (const rfn of family.licence.reservedFontNames) {
        expect(family.family, family.id).not.toContain(rfn);
        if (family.rename) expect(family.rename.to, family.id).not.toContain(rfn);
      }
      for (const f of built.files.filter((b) => b.familyId === family.id))
        expect(f.family, f.file).toBe(family.family);
    }
  });

  it('modified families say so', () => {
    for (const family of manifest.families) {
      const modified = Boolean(family.pin) || family.faces.some((f) => f.mode !== 'whole');
      expect(family.licence.modified, family.id).toBe(modified);
    }
  });
});

describe('font tokens', () => {
  it('each web font is followed by its size-adjusted fallback face in its token', () => {
    for (const family of manifest.families) {
      if (!family.token || !family.fallback) continue;
      const stack = String(tokens[family.token as keyof typeof tokens]);
      expect(stack).toContain(`'${family.family}', '${family.fallback.family}'`);
    }
  });

  it('every weight a text role uses has its own fallback face, sized to the web font at that weight', () => {
    // Without one, 600 text matched the 700 face, sized for bold, and ran wider than the web font
    // (P1-31). The brand icon's 900 is drawn by tools-cli in the web font only.
    const used = new Set(
      Object.entries(tokens)
        .filter(([name]) => /^(text|status|ui)\./.test(name) && /weight$/.test(name))
        .map(([, value]) => Number(value)),
    );
    expect(used.size).toBeGreaterThan(1);
    for (const family of manifest.families) {
      if (!family.fallback) continue;
      for (const weight of used) expect(family.fallback.weights, family.id).toContain(weight);
    }
    const css = readFileSync(join(PACKAGE_DIR, 'build', 'fonts.css'), 'utf8');
    for (const family of manifest.families.filter((f) => f.fallback))
      for (const weight of family.fallback?.weights ?? [])
        expect(css).toMatch(
          new RegExp(
            `font-family: '${family.fallback?.family ?? ''}';\\n  font-style: normal;\\n  font-weight: ${String(weight)};`,
          ),
        );
  });

  it('a fallback weight without its own local face aliases the nearest one', () => {
    const faces = { '400': { avgWidth: 0.4 }, '700': { avgWidth: 0.5 } } as unknown as Parameters<
      typeof nearestLocalFace
    >[0];
    expect(nearestLocalFace(faces, 400)?.avgWidth).toBe(0.4);
    expect(nearestLocalFace(faces, 500)?.avgWidth).toBe(0.4);
    expect(nearestLocalFace(faces, 600)?.avgWidth).toBe(0.5);
    expect(nearestLocalFace(faces, 900)?.avgWidth).toBe(0.5);
    expect(nearestLocalFace(undefined, 400)).toBeUndefined();
  });

  it('the v1.0 script locales put a bundled Noto family first', () => {
    const shipped = new Set(manifest.families.map((f) => f.family));
    for (const locale of ['ar', 'hi', 'zh', 'ja'] as const) {
      for (const role of ['font.heading', 'font.body'] as const) {
        const family = firstFamily((locales[locale] as Record<string, string>)[role]);
        expect(shipped.has(family), `${locale} ${role}: ${family}`).toBe(true);
      }
    }
  });

  it('preloads only the Latin heading and body subsets, and nothing for other scripts', () => {
    expect(fontPreloads.default).toEqual([
      'playfair-display-normal-latin.woff2',
      'instrument-sans-normal-latin.woff2',
    ]);
    // Arabic and Devanagari fonts are over the 60 KiB preload budget (Development.md §10), so they load
    // on demand behind their size-adjusted fallbacks.
    expect(fontPreloadsFor('ar')).toEqual([]);
    expect(fontPreloadsFor('hi')).toEqual([]);
    expect(fontPreloadsFor('en')).toEqual(fontPreloads.default);
    expect(fontPreloadsFor('pt-BR')).toEqual(fontPreloads.default);
    expect(fontPreloadsFor('ar')).toEqual(fontPreloads.ar);
    expect(fontPreloadsFor('zh-Hans')).toEqual([]);
    expect(fontPreloadsFor('ja')).toEqual([]);
    for (const list of Object.values(fontPreloads))
      for (const file of list) expect(built.files.some((f) => f.file === file)).toBe(true);
  });

  it('keeps every preloaded file within the 60 KiB preload budget (Development.md §10)', () => {
    for (const list of Object.values(fontPreloads))
      for (const file of list) {
        const entry = built.files.find((f) => f.file === file);
        expect(entry?.bytes, file).toBeLessThanOrEqual(60 * 1024);
      }
  });
});

describe('coverage', () => {
  it('the bundled Latin faces cover every character of the English UI catalogue', () => {
    const dir = join(repo, 'packages/i18n/locales/en');
    const text = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readFileSync(join(dir, f), 'utf8'))
      .join('');
    for (const familyId of ['instrument-sans', 'playfair-display']) {
      const tests = built.files
        .filter((f) => f.familyId === familyId && f.file.includes('-normal'))
        .map((f) => inRange(f.unicodeRange));
      const missing = [...new Set(text)].filter((c) => {
        const cp = c.codePointAt(0) ?? 0;
        return cp >= 0x20 && !tests.some((t) => t(cp));
      });
      expect(missing, familyId).toEqual([]);
    }
  });
});
