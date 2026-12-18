import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

import { filesInScope, format, inScope, scan, scanText } from '../src/guard.ts';

/**
 * P1-28 acceptance for the CI grep guard (`pnpm lint:tokens`): `fixtures/guard/` is a small
 * repository tree with font names and colour literals in and out of scope.
 */
const TREE = join(import.meta.dirname, 'fixtures', 'guard');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : [relative(TREE, join(dir, e.name)).split(sep).join('/')],
  );
}

describe('CI grep guard (src/guard.ts)', () => {
  const files = walk(TREE).filter(inScope);

  it('scans shipped source only', () => {
    expect(files.sort()).toEqual([
      'apps/site/src/page.astro',
      'packages/widget/src/chart.ts',
      'packages/widget/src/icon.svg',
      'packages/widget/src/widget.css',
    ]);
  });

  it('fails on every font name and colour literal in scope', () => {
    const found = scan(files, TREE).map((f) => `${f.file}:${String(f.line)} ${f.kind} ${f.match}`);
    expect(found.sort()).toEqual([
      'apps/site/src/page.astro:2 font name Playfair',
      'packages/widget/src/chart.ts:1 colour literal oklch(',
      'packages/widget/src/chart.ts:2 font name Instrument',
      'packages/widget/src/chart.ts:3 font name AnyPDF Display',
      'packages/widget/src/icon.svg:1 colour literal rgb(',
      'packages/widget/src/widget.css:2 colour literal #12ab34',
    ]);
    expect(format(scan(files, TREE))).toMatch(/only packages\/tokens may contain it/);
  });

  it('does not mistake anchors, entities or the brand name for design values', () => {
    expect(scanText('x.astro', '<a href="#main">AnyPDF &#123; #fade-in</a>')).toEqual([]);
  });

  it('passes on the repository', () => {
    expect(format(scan(filesInScope()))).toBe('');
  });
});
