/**
 * What the token guards treat as a raw design value (P1-28, ADR-0007 §3 point 6, design.md §2.1).
 * One definition shared by the ESLint rules, the Stylelint rules and the CI grep guard. Font names
 * and token names are read from the token build, never written here, so this package names no font.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TOKENS = join(REPO, 'packages', 'tokens');

// ---------------------------------------------------------------------------------------------
// Tokens

let customProperties: Set<string> | undefined;

/** Every custom property the token build defines (`--color-text`, `--space-4`, …). */
export function tokenCustomProperties(): Set<string> {
  customProperties ??= new Set(
    Array.from(
      readFileSync(join(TOKENS, 'build', 'tokens.css'), 'utf8').matchAll(/^\s*(--[\w-]+)\s*:/gm),
      (m) => m[1] ?? '',
    ),
  );
  return customProperties;
}

/**
 * Primitive tokens that components must not use (ADR-0007 §3 point 2, design.md §2.2). Colours come
 * from semantic or component roles, never the grey ramp or the alpha scrims; type comes from the
 * `text.*` roles, `font.heading/body/code` or a component token, never the raw family, size, line
 * height or tracking scales. The spacing, radius, border-width, weight, duration, easing, z-index
 * and size scales are the documented utility scales (`p-4`, `rounded-md`, `font-bold`), so they are
 * allowed (packages/tokens/README.md, "Utilities").
 */
export const PRIMITIVE_TOKEN =
  /^(?:color\.(?:gray|alpha)\.|font\.(?:family|size|line-height|letter-spacing)\.)/;
export const PRIMITIVE_PROPERTY =
  /^--(?:color-(?:gray|alpha)-|font-(?:family|size|line-height|letter-spacing)-)/;

/** Token names whose colour is user content, not UI chrome, so the hue test skips them (design.md §2.5). */
export const USER_CONTENT_TOKEN = /^output\./;

// ---------------------------------------------------------------------------------------------
// Font names

const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
]);

interface FontManifest {
  families: {
    family: string;
    token?: string;
    rename?: unknown;
    licence: { reservedFontNames?: string[] };
  }[];
  fallbackFonts: Record<string, Record<string, { local?: string[] } | string>>;
}

interface TokenBuild {
  tokens: Record<string, string | number>;
  themes: Record<string, Record<string, string | number>>;
  locales: Record<string, Record<string, string | number>>;
}

let fontNames: string[] | undefined;

/**
 * Every font family the project knows, longest first: the families in every `font.*` token stack
 * (all locales), the families in the font manifest, the upstream name of a renamed family (its
 * Reserved Font Name) and the local fonts the fallback faces alias. Generic families are excluded.
 */
export function knownFontNames(): string[] {
  if (fontNames) return fontNames;
  const build = JSON.parse(
    readFileSync(join(TOKENS, 'build', 'tokens.json'), 'utf8'),
  ) as TokenBuild;
  const manifest = JSON.parse(
    readFileSync(join(TOKENS, 'fonts', 'manifest.json'), 'utf8'),
  ) as FontManifest;
  const names = new Set<string>();
  for (const set of [
    build.tokens,
    ...Object.values(build.themes),
    ...Object.values(build.locales),
  ]) {
    for (const [name, value] of Object.entries(set)) {
      if (!/^font\.(?:family\.|heading$|body$|code$)/.test(name) || typeof value !== 'string')
        continue;
      for (const part of value.split(',')) {
        const family = part.trim().replace(/^['"]|['"]$/g, '');
        if (family && !GENERIC_FAMILIES.has(family) && !family.startsWith('var('))
          names.add(family);
      }
    }
  }
  for (const f of manifest.families) {
    names.add(f.family);
    // A renamed family's reserved name is its upstream name. An RFN that only
    // appears in a copyright notice ("Source" for Noto Sans SC) is not a family name.
    if (f.rename) for (const rfn of f.licence.reservedFontNames ?? []) names.add(rfn);
  }
  for (const kind of Object.values(manifest.fallbackFonts)) {
    for (const weight of Object.values(kind)) {
      if (typeof weight === 'object') for (const local of weight.local ?? []) names.add(local);
    }
  }
  fontNames = [...names].sort((a, b) => b.length - a.length);
  return fontNames;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The first word of the name and upstream name of each design family (the ones a `font.family.*`
 * token is built from, `token` in the manifest), except the project's own brand word. ADR-0007 §3
 * point 6 greps for these stems so that any spelling of the family is caught.
 */
export function designFamilyStems(): string[] {
  const manifest = JSON.parse(
    readFileSync(join(TOKENS, 'fonts', 'manifest.json'), 'utf8'),
  ) as FontManifest;
  const stems = new Set<string>();
  for (const f of manifest.families) {
    if (!f.token) continue;
    for (const name of [f.family, ...(f.rename ? (f.licence.reservedFontNames ?? []) : [])]) {
      const stem = name.split(' ')[0];
      if (stem && stem !== 'AnyPDF') stems.add(stem);
    }
  }
  return [...stems];
}

/** Matches any known font name as whole words, in any case (CSS family names are case-insensitive). */
export function fontNamePattern(): RegExp {
  return new RegExp(`(?<![\\w-])(?:${knownFontNames().map(escape).join('|')})(?![\\w-])`, 'i');
}

// ---------------------------------------------------------------------------------------------
// Colours

/** `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`, not an HTML entity (`&#123;`) or part of a word. */
export const HEX_COLOUR = /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i;
/** CSS colour functions. `color(` and `color-mix(` are left to the linters, which see only strings. */
export const COLOUR_FUNCTION = /(?<![\w.-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
const COLOUR_FUNCTION_IN_STRING =
  /(?<![\w.-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;

/** CSS named colours (CSS Color 4 §6.1), all of which have a hue except the greys. */
export const NAMED_COLOURS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet ' +
    'brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan ' +
    'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue ' +
    'darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey ' +
    'dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray ' +
    'green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush ' +
    'lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray ' +
    'lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon ' +
    'mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin ' +
    'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen ' +
    'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
    'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna ' +
    'silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
    'tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(' '),
);

/** A colour literal inside a JS string: hex or a colour function (named colours are too common as words). */
export function hasColourLiteral(text: string): boolean {
  return HEX_COLOUR.test(text) || COLOUR_FUNCTION_IN_STRING.test(text);
}

// ---------------------------------------------------------------------------------------------
// Lengths and Tailwind utilities in JS strings

/** A non-zero px or rem length, the lengths `no-raw-design-values` rejects in style values. */
export const PX_REM = /(?<![\w.-])-?(?:\d*\.)?\d+(?:px|rem)(?![\w-])/;

/**
 * Tailwind utilities that still compile to a raw value after the theme reset (memory.md
 * 2026-12-14 "Tailwind v4 on tokens"): bare numeric z-index, duration and delay (`z-10`,
 * `duration-150`) and delay (`delay-75`). Variants (`md:`, `hover:`) and `-` are allowed in front.
 */
export const RAW_UTILITY = /(?:^|\s)(?:[\w-]+:)*-?(?:z|duration|delay)-\d+(?=\s|$)/;

// ---------------------------------------------------------------------------------------------
// Physical (left/right) CSS. P1-19 wrote these for eslint.config.js and stylelint.config.js; they
// live here now so the Stylelint config and the ESLint rule share one definition.

/** Physical properties: use the logical form (design.md §9, Development.md §4.2). */
export const PHYSICAL_PROPERTIES = [
  /^(margin|padding|border|scroll-margin|scroll-padding)-(left|right)(-|$)/,
  /^(left|right)$/,
  /^border-(top|bottom)-(left|right)-radius$/,
];
/** Properties whose `left`/`right` value has a logical `start`/`end`. */
export const PHYSICAL_VALUE_PROPERTIES = /^(float|clear|text-align|caption-side|resize)$/;
/** Physical left/right Tailwind utilities in class names. */
export const PHYSICAL_CLASS =
  /(^|\s)-?(m[lr]|p[lr]|left|right|border-[lr]|rounded-[lr]|rounded-(tl|tr|bl|br)|text-left|text-right|float-left|float-right|scroll-m[lr]|scroll-p[lr])(-|\s|$)/;
/** Physical properties set from script: `el.style.marginLeft`, `style.setProperty('margin-left', …)`. */
export function isPhysicalProperty(name: string): boolean {
  const kebab = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return PHYSICAL_PROPERTIES.some((re) => re.test(kebab));
}
