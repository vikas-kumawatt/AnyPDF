import { describe, expect, it } from 'vitest';

import { themes, tokens, type TokenName } from '../build/tokens.ts';
import {
  CONTRAST_PAIRS,
  EXEMPT_ROLES,
  contrastRatio,
  failures,
  measurePairs,
  parseColour,
} from './contrast.ts';

/** Resolved value of a semantic colour role in a theme (light is the base set). */
function colourIn(theme: 'light' | 'dark') {
  return (role: string): string => {
    const name = `color.${role}` as TokenName;
    const overrides: Partial<Record<TokenName, string | number>> =
      theme === 'dark' ? themes.dark : {};
    const value = overrides[name] ?? tokens[name];
    if (typeof value !== 'string') throw new Error(`No colour token ${name}`);
    return value;
  };
}

const ROLES = Object.keys(tokens)
  .filter((n) => /^color\.(?!gray\.|alpha\.)/.test(n))
  .map((n) => n.slice('color.'.length));

describe('WCAG 2.2 contrast helpers', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBe(1);
    // #767676 on white is the classic smallest grey that passes 4.5:1.
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('rgb(118, 118, 118)', 'rgb(255 255 255)')).toBeCloseTo(4.54, 2);
  });

  it('refuses translucent colours instead of guessing what is under them', () => {
    expect(() => parseColour('rgb(0 0 0 / 48%)')).toThrow(/translucent/);
    expect(parseColour('#fff')).toEqual([255, 255, 255]);
  });
});

describe.each(['light', 'dark'] as const)('%s theme contrast (WCAG 2.2 AA)', (theme) => {
  const results = measurePairs(colourIn(theme));

  it('every semantic text and boundary pair passes', () => {
    expect(failures(results)).toEqual([]);
  });

  it('measures every pair it claims to', () => {
    expect(results.length).toBe(CONTRAST_PAIRS.reduce((n, p) => n + p.on.length, 0));
  });
});

describe('contrast test failing fixture (P1-28)', () => {
  it('fails a pair below its minimum: the pre-P1-02 border-strong (gray.400)', () => {
    const light = colourIn('light');
    const before = (role: string): string =>
      role === 'border-strong' ? tokens['color.gray.400'] : light(role);
    expect(failures(measurePairs(before))).toEqual([
      'border-strong on bg: 2.10:1, needs 3:1',
      'border-strong on surface: 2.01:1, needs 3:1',
      'border-strong on surface-raised: 2.10:1, needs 3:1',
      'border-strong on surface-sunken: 1.87:1, needs 3:1',
    ]);
  });
});

describe('contrast coverage', () => {
  it('every semantic colour role is checked or explicitly exempt', () => {
    const covered = new Set<string>([
      ...CONTRAST_PAIRS.flatMap((p) => [p.fg, ...p.on]),
      ...EXEMPT_ROLES,
    ]);
    expect(ROLES.filter((r) => !covered.has(r))).toEqual([]);
    for (const role of covered) expect(ROLES).toContain(role);
  });

  it('every text role is checked on every surface it can sit on', () => {
    for (const role of ROLES.filter((r) => /^text(-|$)/.test(r) && r !== 'text-inverse')) {
      const pair = CONTRAST_PAIRS.find((p) => p.fg === role);
      expect(pair?.on, role).toEqual(expect.arrayContaining(['bg', 'surface', 'surface-raised']));
    }
  });
});
