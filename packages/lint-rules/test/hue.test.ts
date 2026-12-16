import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { colourLiterals, hueFailures, type TokenSet } from '../src/hue.ts';
import { REPO } from '../src/shared.ts';

/**
 * P1-28 hue (monochrome) test, ADR-0007 §3 point 6: every UI colour token resolves to a neutral grey
 * in every theme and locale; `output.*` (user content) is exempt. The e2e counterpart is the
 * computed-style check in e2e/ui.spec.ts.
 */
interface TokenBuild {
  tokens: TokenSet;
  themes: Record<string, TokenSet>;
  locales: Record<string, TokenSet>;
}

const build = JSON.parse(
  readFileSync(join(REPO, 'packages', 'tokens', 'build', 'tokens.json'), 'utf8'),
) as TokenBuild;

const sets: Record<string, TokenSet> = {
  base: build.tokens,
  ...Object.fromEntries(Object.entries(build.themes).map(([k, v]) => [`theme ${k}`, v])),
  ...Object.fromEntries(Object.entries(build.locales).map(([k, v]) => [`locale ${k}`, v])),
};

describe('hue test over the token build', () => {
  it('every UI colour token is a neutral grey in every theme and locale', () => {
    expect(hueFailures(sets)).toEqual([]);
  });

  it('actually reads colours: the build has hex, rgb() and shadow colours to check', () => {
    const all = Object.values(sets).flatMap((set) =>
      Object.values(set).flatMap((v) => (typeof v === 'string' ? colourLiterals(v) : [])),
    );
    expect(all.length).toBeGreaterThan(100);
    expect(all.some((c) => c.literal.startsWith('rgb('))).toBe(true);
    expect(all.some((c) => c.literal.startsWith('#'))).toBe(true);
  });
});

describe('hue test failing fixtures', () => {
  it('fails a colour with a hue in any token, theme or format', () => {
    const fixture: Record<string, TokenSet> = {
      base: {
        'color.action': '#0047FF',
        'button.bg': 'oklch(60% 0.15 250)',
        'shadow.md': '0 4px 12px -2px rgb(0 40 80 / 16%)',
        'pattern.hatch': 'repeating-linear-gradient(45deg, red 0 1px, transparent 1px 6px)',
        'status.border': 'hsl(120 40% 50%)',
        'color.text': '#0F0F0F',
      },
      'theme dark': { 'color.focus-ring': 'rgb(255, 200, 0)', 'color.bg': '#0f0f0f' },
    };
    expect(hueFailures(fixture)).toEqual([
      'color.action: #0047FF (base)',
      'button.bg: oklch(60% 0.15 250) (base)',
      'shadow.md: rgb(0 40 80 / 16%) (base)',
      'pattern.hatch: red (base)',
      'status.border: hsl(120 40% 50%) (base)',
      'color.focus-ring: rgb(255, 200, 0) (theme dark)',
    ]);
  });

  it('passes greys, alpha greys and keywords in every format', () => {
    const greys = [
      '#fff',
      '#8C8C8C',
      '#0000007A',
      'rgb(0 0 0 / 48%)',
      'rgba(255, 255, 255, 0.5)',
      'rgb(50% 50% 50%)',
      'hsl(0 0% 40%)',
      'oklch(70% 0 0)',
      'lab(50% 0 0)',
      'color(srgb 0.5 0.5 0.5)',
      'currentColor',
      'transparent',
      'gray',
      'repeating-linear-gradient(45deg, currentColor 0 1px, transparent 1px 6px)',
    ];
    expect(
      hueFailures({ base: Object.fromEntries(greys.map((v, i) => [`t.${String(i)}`, v])) }),
    ).toEqual([]);
  });

  it('exempts output.* (user content) and nothing else', () => {
    expect(
      hueFailures({
        base: {
          'output.annotation.default': '#FFDD00',
          'output.watermark.colour': 'rgb(200 0 0 / 30%)',
          'color.output-preview': '#FFDD00',
          'button.output': '#FFDD00',
        },
      }),
    ).toEqual(['color.output-preview: #FFDD00 (base)', 'button.output: #FFDD00 (base)']);
  });
});
