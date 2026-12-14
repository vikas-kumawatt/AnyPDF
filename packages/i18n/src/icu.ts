import {
  TYPE,
  createLiteralElement,
  parse,
  type MessageFormatElement,
} from '@formatjs/icu-messageformat-parser';
import { printAST } from '@formatjs/icu-messageformat-parser/printer.js';

/**
 * ICU MessageFormat helpers for build-time code (pseudo-locales, `i18n:check`). Never imported by
 * islands: the parser is already inside intl-messageformat, but these walkers are not needed there.
 */
export { createLiteralElement, parse, TYPE, type MessageFormatElement };

/**
 * Prints an AST back to ICU syntax. The printer's typings declare their own copy of the `TYPE` enum,
 * so the (identical) AST type is cast once here.
 */
export function print(ast: readonly MessageFormatElement[]): string {
  return printAST(ast as unknown as Parameters<typeof printAST>[0]);
}

/** An argument used by a message, with the ICU type it is used as (`argument`, `number`, `plural`…). */
export interface ArgumentUse {
  readonly name: string;
  readonly type: string;
}

const TYPE_NAMES: Record<number, string> = {
  [TYPE.argument]: 'argument',
  [TYPE.number]: 'number',
  [TYPE.date]: 'date',
  [TYPE.time]: 'time',
  [TYPE.select]: 'select',
  [TYPE.plural]: 'plural',
  [TYPE.tag]: 'tag',
};

/** Every argument (and rich-text tag) a message uses, sorted, as `name:type`. */
export function argumentsOf(ast: readonly MessageFormatElement[]): string[] {
  const out = new Set<string>();
  const walk = (els: readonly MessageFormatElement[]): void => {
    for (const el of els) {
      if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
      out.add(`${el.value}:${TYPE_NAMES[el.type] ?? 'unknown'}`);
      if (el.type === TYPE.select || el.type === TYPE.plural)
        for (const opt of Object.values(el.options)) walk(opt.value);
      if (el.type === TYPE.tag) walk(el.children);
    }
  };
  walk(ast);
  return [...out].sort();
}

/** Plural elements of a message: the argument name and the selectors it defines. */
export function pluralsOf(
  ast: readonly MessageFormatElement[],
): { name: string; ordinal: boolean; selectors: string[] }[] {
  const out: { name: string; ordinal: boolean; selectors: string[] }[] = [];
  const walk = (els: readonly MessageFormatElement[]): void => {
    for (const el of els) {
      if (el.type === TYPE.plural)
        out.push({
          name: el.value,
          ordinal: el.pluralType === 'ordinal',
          selectors: Object.keys(el.options),
        });
      if (el.type === TYPE.select || el.type === TYPE.plural)
        for (const opt of Object.values(el.options)) walk(opt.value);
      if (el.type === TYPE.tag) walk(el.children);
    }
  };
  walk(ast);
  return out;
}

/** Returns a copy of the AST with every literal run passed through `map`. */
export function mapLiterals(
  ast: readonly MessageFormatElement[],
  map: (text: string) => string,
): MessageFormatElement[] {
  return ast.map((el): MessageFormatElement => {
    if (el.type === TYPE.literal) return { ...el, value: map(el.value) };
    if (el.type === TYPE.select || el.type === TYPE.plural) {
      const options = Object.fromEntries(
        Object.entries(el.options).map(([k, opt]) => [
          k,
          { ...opt, value: mapLiterals(opt.value, map) },
        ]),
      );
      return { ...el, options };
    }
    if (el.type === TYPE.tag) return { ...el, children: mapLiterals(el.children, map) };
    return el;
  });
}
