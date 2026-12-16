/**
 * Stylelint plugin `anypdf/token-only` (P1-28, design.md §2.1). Works with
 * `scale-unlimited/declaration-strict-value` (stylelint.config.js), which requires a `var()` or a
 * keyword for the single-value properties in STRICT_PROPERTIES. This rule covers what that one can't:
 *  1. every `var(--x)` names a token custom property (or one declared in the same file, or allowed
 *     in the options), and never a colour or typography primitive;
 *  2. no colour literal (hex, named colour, colour function) in any declaration;
 *  3. no literal length, time or bare number in the design properties, including shorthands, lists,
 *     `var()` fallbacks and function arguments (`border: 1px solid`, `margin: 0 12px`,
 *     `transition: opacity 0.2s ease`, `calc(100% - 3px)`), and no literal font family.
 * Allowed: `0`, percentages, `fr`, angles, unitless multipliers inside calc()/min()/max()/clamp(),
 * and keywords. Structural literals in other properties (inline-size: 1px for visually-hidden,
 * grid-template-columns: repeat(3, …), transform: rotate(180deg)) are not design values.
 */
import stylelint from 'stylelint';
import type { Rule, RuleBase } from 'stylelint';
import valueParser from 'postcss-value-parser';
import type { Node as ValueNode } from 'postcss-value-parser';

import { HEX_COLOUR, NAMED_COLOURS, PRIMITIVE_PROPERTY, tokenCustomProperties } from './shared.ts';

const {
  createPlugin,
  utils: { report, ruleMessages, validateOptions },
} = stylelint;

export const ruleName = 'anypdf/token-only';

/** Single-value properties that declaration-strict-value checks (stylelint.config.js). */
export const STRICT_PROPERTIES = [
  '/color$/',
  'fill',
  'stroke',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'z-index',
  'box-shadow',
  'text-shadow',
  'transition-duration',
  'transition-timing-function',
  'animation-duration',
  'animation-timing-function',
];

/** Keywords declaration-strict-value accepts. Everything else must be a var() or function. */
export const STRICT_KEYWORDS = [
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'currentcolor',
  'currentColor',
  'transparent',
  'none',
  'normal',
  'auto',
  '0',
];

/** Properties whose values are design values (design.md §2.1), checked word by word here. */
const DESIGN_PROPERTY =
  /^(?:color|background(?:-color|-image)?|border(?:-.+)?|outline(?:-.+)?|fill|stroke(?:-width)?|font(?:-family|-size|-weight)?|line-height|letter-spacing|word-spacing|margin(?:-.+)?|padding(?:-.+)?|gap|row-gap|column-gap|inset(?:-.+)?|top|bottom|box-shadow|text-shadow|transition(?:-.+)?|animation(?:-duration|-delay|-timing-function)?|z-index|text-decoration(?:-thickness|-color)?|text-underline-offset|accent-color|caret-color|column-rule(?:-.+)?|scroll-(?:margin|padding)(?:-.+)?)$/i;

const LENGTH_OR_TIME =
  /^[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?(px|rem|em|ex|ch|cap|ic|lh|rlh|vw|vh|vi|vb|vmin|vmax|[sdl]v[whib]|[sdl]vmin|[sdl]vmax|cq[whib]|cqmin|cqmax|cm|mm|q|in|pt|pc|ms|s)$/i;
const BARE_NUMBER = /^[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?$/;
const ZERO = /^[+-]?0*\.?0+(?:[a-z%]+)?$/i;
const MATH_FUNCTIONS = /^(?:calc|min|max|clamp)$/i;
const COLOUR_FUNCTIONS = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)$/i;
const EASING_FUNCTIONS = /^(?:cubic-bezier|steps|linear)$/i;
/** Keyword values that name a design value directly. */
const RAW_KEYWORDS =
  /^(?:bold|bolder|lighter|thin|medium|thick|x?x-small|small|large|x{1,3}-large|smaller|larger|ease|ease-in|ease-out|ease-in-out|step-start|step-end)$/i;
const FONT_KEYWORDS = /^(?:inherit|initial|unset|revert|revert-layer)$/i;

export const messages = ruleMessages(ruleName, {
  unknownVar: (name: string) =>
    `${name} is not a design token: add it to packages/tokens/src, declare it in this file, or use an existing token`,
  primitive: (name: string) =>
    `Primitive token ${name}: use a semantic or component token (--color-text, --button-bg, --text-h1-size…) (ADR-0007 §3 point 2)`,
  colour: (value: string) =>
    `Colour literal "${value}": use a colour token, var(--color-…) (design.md §2.1)`,
  literal: (value: string, prop: string) =>
    `Literal "${value}" in ${prop}: use a token, var(--…) (design.md §2.1)`,
  font: (value: string) => `Literal font family "${value}": use var(--font-heading/body/code)`,
});

interface Options {
  /** Custom properties that are set from elsewhere (a generated stylesheet, the CSSOM). */
  allow?: string[];
}

function isDesignProperty(prop: string): boolean {
  return DESIGN_PROPERTY.test(prop);
}

const ruleFunction: RuleBase<boolean, Options | undefined> =
  (primary, secondary) => (root, result) => {
    if (
      !validateOptions(
        result,
        ruleName,
        { actual: primary },
        {
          actual: secondary,
          possible: { allow: [(v: unknown) => typeof v === 'string'] },
          optional: true,
        },
      )
    )
      return;

    const known = tokenCustomProperties();
    const local = new Set(secondary?.allow ?? []);
    root.walkDecls((decl) => {
      if (decl.prop.startsWith('--')) local.add(decl.prop);
    });

    root.walkDecls((decl) => {
      const prop = decl.prop.toLowerCase();
      const custom = prop.startsWith('--');
      const design = custom || isDesignProperty(prop);
      const fontFamily = prop === 'font-family' || prop === 'font';
      const problem = (message: string, word: string): void => {
        report({ ruleName, result, node: decl, message, word });
      };

      const walk = (nodes: ValueNode[], inMath: boolean): void => {
        for (const node of nodes) {
          if (node.type === 'function') {
            const fn = node.value.toLowerCase();
            if (fn === 'var') {
              const name = node.nodes.at(0)?.value ?? '';
              const fallback = node.nodes.slice(2);
              if (!local.has(name) && !known.has(name)) problem(messages.unknownVar(name), name);
              else if (PRIMITIVE_PROPERTY.test(name)) problem(messages.primitive(name), name);
              walk(fallback, inMath);
            } else if (COLOUR_FUNCTIONS.test(fn)) {
              problem(messages.colour(valueParser.stringify(node)), node.value);
            } else if (design && EASING_FUNCTIONS.test(fn)) {
              problem(messages.literal(valueParser.stringify(node), prop), node.value);
            } else if (fn === 'url') {
              // A url() is not a design value.
            } else {
              walk(node.nodes, inMath || MATH_FUNCTIONS.test(fn));
            }
            continue;
          }
          if (node.type === 'string') {
            if (fontFamily) problem(messages.font(node.value), node.value);
            continue;
          }
          if (node.type !== 'word') continue;
          const word = node.value;
          if (HEX_COLOUR.test(word) || NAMED_COLOURS.has(word.toLowerCase())) {
            problem(messages.colour(word), word);
            continue;
          }
          if (!design || ZERO.test(word)) continue;
          if (LENGTH_OR_TIME.test(word) || (BARE_NUMBER.test(word) && !inMath)) {
            problem(messages.literal(word, prop), word);
          } else if (!custom && RAW_KEYWORDS.test(word)) {
            problem(messages.literal(word, prop), word);
          } else if (prop === 'font-family' && !FONT_KEYWORDS.test(word)) {
            problem(messages.font(word), word);
          }
        }
      };

      const parsed = valueParser(decl.value);
      // A single bare word in a STRICT_PROPERTIES property is reported by declaration-strict-value.
      const single = parsed.nodes.length === 1 && parsed.nodes[0]?.type === 'word';
      if (single && isStrict(prop)) return;
      walk(parsed.nodes, false);
    });
  };

const STRICT_PATTERNS = STRICT_PROPERTIES.map((p) =>
  p.startsWith('/') ? new RegExp(p.slice(1, -1)) : new RegExp(`^${p}$`),
);

function isStrict(prop: string): boolean {
  return STRICT_PATTERNS.some((re) => re.test(prop));
}

const rule = Object.assign(ruleFunction, {
  ruleName,
  messages,
  meta: { url: 'https://github.com/vikas-kumawatt/AnyPDF/tree/main/packages/lint-rules' },
}) as unknown as Rule;

export default createPlugin(ruleName, rule);
