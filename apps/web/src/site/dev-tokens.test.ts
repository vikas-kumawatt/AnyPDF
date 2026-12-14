import { tokens } from '@anypdf/tokens';
import { describe, expect, it } from 'vitest';
import {
  TEXT_ROLES,
  devTokensCss,
  localeTables,
  previewKind,
  themeTables,
  tokenGroups,
} from './dev-tokens.ts';

describe('/dev/tokens/ data', () => {
  const names = Object.keys(tokens);

  it('lists every token exactly once', () => {
    const listed = tokenGroups().flatMap((g) => g.rows.map((r) => r.name));
    expect(listed).toEqual(names);
  });

  it('gives every token a --preview rule and every role a rule, with var() references only', () => {
    const css = devTokensCss();
    for (const name of names) expect(css).toContain(`[data-token="${name}"]`);
    for (const role of TEXT_ROLES) expect(css).toContain(`[data-role="${role}"]`);
    expect(TEXT_ROLES).toContain('h1');
    // No literal colour or length: every value is a custom property.
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|\d(px|rem)\b|rgb\(/i);
  });

  it('shows the light theme first and every themed and locale override', () => {
    const themes = themeTables();
    expect(themes.map((t) => t.theme)).toEqual(['light', 'dark']);
    expect(themes[1]?.rows.find((r) => r.name === 'color.bg')?.value).not.toBe(
      themes[0]?.rows.find((r) => r.name === 'color.bg')?.value,
    );
    expect(localeTables().map((l) => l.lang)).toContain('ar');
  });

  it('picks a preview for each kind of token', () => {
    expect(previewKind('color.bg', '#FFFFFF')).toBe('color');
    expect(previewKind('font.heading', "'Playfair Display', serif")).toBe('font-family');
    expect(previewKind('text.h1.size', 'clamp(1rem, 1vw, 2rem)')).toBe('font-size');
    expect(previewKind('space.4', '1rem')).toBe('length');
    expect(previewKind('card.radius', '0.75rem')).toBe('radius');
    expect(previewKind('shadow.sm', '0 1px 2px 0 rgb(0 0 0 / 8%)')).toBe('shadow');
    expect(previewKind('pattern.hatch', 'repeating-linear-gradient(…)')).toBe('pattern');
    expect(previewKind('z.modal', 400)).toBe('value');
    expect(previewKind('breakpoint.sm', '640px')).toBe('value');
  });
});
