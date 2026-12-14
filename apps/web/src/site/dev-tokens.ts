import { cssVar, cssVarName, locales, themes, tokens, type TokenName } from '@anypdf/tokens';

/**
 * Data for the /dev/tokens/ page (P1-26). Everything is derived from the token build, so a token added
 * to packages/tokens/src shows up here with no change to the page.
 *
 * Previews are live: each one reads its token's custom property through `--preview` (set per token by
 * the generated /dev/tokens.css), so a theme or locale cascade changes what it shows. The CSP forbids
 * style="" attributes (ADR-0001 §6), which is why the per-token rules live in a stylesheet.
 */

/** How a token is previewed. `value` shows the value only (durations, z-index, breakpoints…). */
export type PreviewKind =
  | 'color'
  | 'font-family'
  | 'font-size'
  | 'font-weight'
  | 'line-height'
  | 'letter-spacing'
  | 'radius'
  | 'border-width'
  | 'shadow'
  | 'length'
  | 'pattern'
  | 'value';

export interface TokenRow {
  name: TokenName;
  property: string;
  value: string;
  kind: PreviewKind;
}

const COLOR_VALUE = /^(#|rgb|hsl|oklch)/;
const LENGTH_VALUE = /^(-?[\d.]+(rem|px|em)|clamp\()/;

export function previewKind(name: string, value: string | number): PreviewKind {
  const v = String(value);
  if (name.startsWith('pattern.')) return 'pattern';
  if (COLOR_VALUE.test(v)) return 'color';
  if (/^font\.(family\.|heading$|body$|code$)|\.family$/.test(name)) return 'font-family';
  if (/^font\.size\.|^text\..+\.size$/.test(name)) return 'font-size';
  if (/(^font\.weight\.|\.weight$)/.test(name)) return 'font-weight';
  if (/(^font\.line-height\.|\.line-height$)/.test(name)) return 'line-height';
  if (/(^font\.letter-spacing\.|\.letter-spacing$)/.test(name)) return 'letter-spacing';
  if (/(^radius\.|\.radius$)/.test(name)) return 'radius';
  if (/(^border\.width\.|border-width$|ring\.width$|thickness)/.test(name)) return 'border-width';
  if (/(^shadow\.|\.shadow$)/.test(name)) return 'shadow';
  if (/^(duration|easing|z|breakpoint)\./.test(name)) return 'value';
  if (LENGTH_VALUE.test(v)) return 'length';
  return 'value';
}

function row(name: TokenName, value: string | number): TokenRow {
  return { name, property: cssVarName(name), value: String(value), kind: previewKind(name, value) };
}

const entries = Object.entries(tokens) as [TokenName, string | number][];

/** Every token in the build, grouped by its first path segment (`color`, `font`, `space`, …). */
export function tokenGroups(): { group: string; rows: TokenRow[] }[] {
  const groups = new Map<string, TokenRow[]>();
  for (const [name, value] of entries) {
    const group = name.split('.')[0] ?? name;
    groups.set(group, [...(groups.get(group) ?? []), row(name, value)]);
  }
  return [...groups].map(([group, rows]) => ({ group, rows }));
}

/** The semantic and component colour roles in each theme, with that theme's resolved values. */
export function themeTables(): { theme: string; rows: TokenRow[] }[] {
  const names = new Set<TokenName>(
    Object.values(themes).flatMap((t) => Object.keys(t) as TokenName[]),
  );
  const light = [...names].map((name) => row(name, tokens[name]));
  const others = Object.entries(themes).map(([theme, values]) => ({
    theme,
    rows: [...names].map((name) =>
      row(name, (values as Record<string, string>)[name] ?? tokens[name]),
    ),
  }));
  return [{ theme: 'light', rows: light }, ...others];
}

/** Typography roles (`text.<role>.*`). */
export const TEXT_ROLES: readonly string[] = [
  ...new Set(
    entries.flatMap(([name]) => {
      const m = /^text\.([^.]+)\.family$/.exec(name);
      return m?.[1] ? [m[1]] : [];
    }),
  ),
];

/** Locale overrides: each locale's `lang` and the tokens it changes, with its resolved values. */
export function localeTables(): { lang: string; rows: TokenRow[] }[] {
  return Object.entries(locales).map(([lang, values]) => ({
    lang,
    rows: (Object.entries(values) as [TokenName, string][]).map(([name, value]) =>
      row(name, value),
    ),
  }));
}

/** CSS property for each part of a typography role (as in packages/tokens/scripts/build.mjs). */
const ROLE_PARTS: Record<string, string> = {
  family: 'font-family',
  size: 'font-size',
  weight: 'font-weight',
  'line-height': 'line-height',
  'letter-spacing': 'letter-spacing',
  transform: 'text-transform',
};

/**
 * The stylesheet served at /dev/tokens.css: one `--preview` rule per token, and one rule per typography
 * role that applies all of its parts. Only var() references, never a literal value.
 */
export function devTokensCss(): string {
  const lines = ['/* Generated from @anypdf/tokens for /dev/tokens/ (P1-26). */'];
  for (const [name] of entries) {
    lines.push(`[data-token="${name}"] { --preview: ${cssVar(name)}; }`);
  }
  for (const role of TEXT_ROLES) {
    const declarations = Object.entries(ROLE_PARTS)
      .filter(([part]) => `text.${role}.${part}` in tokens)
      .map(([part, property]) => `${property}: var(--text-${role}-${part});`);
    lines.push(`[data-role="${role}"] { ${declarations.join(' ')} }`);
  }
  return `${lines.join('\n')}\n`;
}
