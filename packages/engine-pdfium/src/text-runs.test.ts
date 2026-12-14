import type { Rect } from '@anypdf/engine-api';
import { describe, expect, it } from 'vitest';
import {
  buildPageText,
  cleanFontName,
  isDroppedCodePoint,
  strongDirection,
  type RawChar,
} from './text-runs';

const view = { width: 200, height: 100 };

/** Characters of `s` laid out left to right on line `line`, 5 pt wide, all in one font. */
function line(s: string, lineIndex = 0, font = 'Noto', size = 10): RawChar[] {
  return Array.from(s).map((ch, i) => ({
    codePoint: ch.codePointAt(0) ?? 0,
    generated: false,
    box: { x: 10 + i * 5, y: 10 + lineIndex * 12, width: 5, height: 10 } satisfies Rect,
    fontName: font,
    fontSize: size,
  }));
}
const generated = (cp: number): RawChar => ({ codePoint: cp, generated: true, box: undefined });

describe('buildPageText', () => {
  it('joins lines with \\n and drops the generated \\r', () => {
    const page = buildPageText(
      [...line('Hello'), generated(0x0d), generated(0x0a), ...line('world', 1)],
      view,
    );
    expect(page.text).toBe('Hello\nworld');
    expect(page.runs.map((r) => r.text)).toEqual(['Hello', 'world']);
    expect(page.runs[1]?.box).toEqual({ x: 10, y: 22, width: 25, height: 10 });
  });

  it('drops C0 controls (unmapped CIDs) with their boxes, keeping one box per code point', () => {
    const chars = line('a\u0002b\u0000c');
    const page = buildPageText(chars, view);
    expect(page.text).toBe('abc');
    expect(page.runs[0]?.text).toBe('abc');
    expect(page.runs[0]?.chars).toHaveLength(3);
  });

  it('gives a generated space a zero-width box after the previous character', () => {
    const chars = [
      ...line('ab'),
      generated(0x20),
      ...line('cd', 0).map((c, i) => ({
        ...c,
        box: { x: 30 + i * 5, y: 10, width: 5, height: 10 },
      })),
    ];
    const run = buildPageText(chars, view).runs[0];
    expect(run?.text).toBe('ab cd');
    expect(run?.chars?.[2]).toEqual({ x: 20, y: 10, width: 0, height: 10 });
  });

  it('splits runs on font, size and direction changes, never on spaces', () => {
    const chars = [...line('ab '), ...line('cd', 0, 'Noto-Bold'), ...line('e', 0, 'Noto-Bold', 12)];
    expect(buildPageText(chars, view).runs.map((r) => [r.text, r.fontName, r.fontSize])).toEqual([
      ['ab ', 'Noto', 10],
      ['cd', 'Noto-Bold', 10],
      ['e', 'Noto-Bold', 12],
    ]);
    const mixed = buildPageText(line('abc שלום 12'), view).runs;
    expect(mixed.map((r) => [r.text, r.direction])).toEqual([
      ['abc ', 'ltr'],
      ['שלום 12', 'rtl'],
    ]);
  });

  it('returns nothing for whitespace-only input and clamps boxes to the page', () => {
    expect(buildPageText(line('   '), view)).toEqual({ text: '', runs: [] });
    const far = line('x').map((c) => ({ ...c, box: { x: 195, y: 95, width: 10, height: 10 } }));
    expect(buildPageText(far, view).runs[0]?.box).toEqual({ x: 195, y: 95, width: 5, height: 5 });
  });
});

describe('character helpers', () => {
  it('drops controls, surrogates and noncharacters but keeps tab and newline', () => {
    expect([0x00, 0x02, 0x1f, 0xd800, 0xfffe, 0xffff].every(isDroppedCodePoint)).toBe(true);
    expect([0x09, 0x0a, 0x20, 0x41, 0x1f600].some(isDroppedCodePoint)).toBe(false);
  });

  it('classifies strong directions', () => {
    expect(strongDirection(0x05d0)).toBe('rtl'); // Hebrew alef
    expect(strongDirection(0x0627)).toBe('rtl'); // Arabic alef
    expect(strongDirection(0x41)).toBe('ltr');
    expect(strongDirection(0x65e5)).toBe('ltr'); // CJK
    expect(strongDirection(0x31)).toBeUndefined(); // digit
    expect(strongDirection(0x2c)).toBeUndefined(); // comma
  });

  it('strips subset tags from font names', () => {
    expect(cleanFontName('BHOVCK+NotoSerif-Regular')).toBe('NotoSerif-Regular');
    expect(cleanFontName('Helvetica')).toBe('Helvetica');
    expect(cleanFontName('')).toBeUndefined();
  });
});
