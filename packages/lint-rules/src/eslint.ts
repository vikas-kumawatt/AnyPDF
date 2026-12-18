/**
 * ESLint plugin `anypdf` (P1-28): design-token rules for TS, TSX and Astro code. Registered in
 * eslint.config.js; README.md lists what each rule blocks and its failing fixture.
 */
import type { ESLint, Rule } from 'eslint';

import {
  PHYSICAL_CLASS,
  PRIMITIVE_PROPERTY,
  PRIMITIVE_TOKEN,
  PX_REM,
  RAW_UTILITY,
  fontNamePattern,
  hasColourLiteral,
  isPhysicalProperty,
  tokenCustomProperties,
} from './shared.ts';

/** The parts of an ESTree/JSX node these rules read. JSX node types aren't in ESLint's own typings. */
interface AnyNode {
  type: string;
  parent?: AnyNode;
  value?: unknown;
  name?: AnyNode | string;
  object?: AnyNode;
  property?: AnyNode;
  computed?: boolean;
  key?: AnyNode;
  callee?: AnyNode;
  arguments?: AnyNode[];
  left?: AnyNode;
}

const CLASS_ATTRIBUTES = /^(class|className|class:list)$/;

/** The JSX attribute a node sits in, if any. */
function jsxAttribute(node: AnyNode): string | undefined {
  for (let n = node.parent; n; n = n.parent) {
    if (n.type === 'JSXAttribute') {
      const name = n.name;
      return typeof name === 'object' && typeof name.name === 'string' ? name.name : undefined;
    }
    if (n.type === 'JSXElement' || n.type === 'Program') return undefined;
  }
  return undefined;
}

function propertyName(node: AnyNode | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === 'Identifier' && typeof node.name === 'string') return node.name;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  return undefined;
}

/** `x.style` */
function isStyleObject(node: AnyNode | undefined): boolean {
  return node?.type === 'MemberExpression' && propertyName(node.property) === 'style';
}

/**
 * Where a string ends up as a CSS value: inside a `style` attribute, assigned to `el.style.*` or
 * `el.style.cssText`, or passed to `el.style.setProperty(name, value)`.
 */
function isStyleValue(node: AnyNode): boolean {
  if (jsxAttribute(node) === 'style') return true;
  // A template chunk sits in its TemplateLiteral.
  const value = node.type === 'TemplateElement' ? (node.parent ?? node) : node;
  const parent = value.parent;
  if (parent?.type === 'AssignmentExpression' && parent.left?.type === 'MemberExpression') {
    return isStyleObject(parent.left.object) || isStyleObject(parent.left);
  }
  if (parent?.type === 'CallExpression' && parent.callee?.type === 'MemberExpression') {
    return (
      propertyName(parent.callee.property) === 'setProperty' && isStyleObject(parent.callee.object)
    );
  }
  return false;
}

/** The text of a string literal or template chunk, or undefined. */
function stringOf(node: AnyNode): string | undefined {
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateElement') {
    const v = node.value as { cooked?: string | null; raw: string } | undefined;
    return v?.cooked ?? v?.raw;
  }
  return undefined;
}

/** Calls each visitor for every string literal and template chunk. */
function onStrings(check: (node: AnyNode, text: string) => void): Rule.RuleListener {
  const visit = (node: unknown): void => {
    const n = node as AnyNode;
    const text = stringOf(n);
    if (text !== undefined) check(n, text);
  };
  return { Literal: visit, TemplateElement: visit };
}

function report(context: Rule.RuleContext, node: AnyNode, message: string): void {
  context.report({ node: node as unknown as Rule.Node, message });
}

const noRawDesignValues: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'No colour literals, known font names, px/rem style values or raw Tailwind numbers: use a design token (design.md §2.1).',
    },
    schema: [],
  },
  create(context) {
    const fonts = fontNamePattern();
    return onStrings((node, text) => {
      if (hasColourLiteral(text)) {
        report(
          context,
          node,
          'Colour literal: use a colour token (cssVar(…), a utility such as bg-surface, or a new token in packages/tokens) (design.md §2.1)',
        );
      }
      const font = fonts.exec(text);
      if (font) {
        report(
          context,
          node,
          `Font name "${font[0]}": use font.heading, font.body or font.code (font-heading, var(--font-body)) (design.md §2.1)`,
        );
      }
      if (isStyleValue(node) && PX_REM.test(text)) {
        report(
          context,
          node,
          'px/rem value in a style: use a size or space token (cssVar(…)) (design.md §2.1)',
        );
      }
      const attribute = jsxAttribute(node);
      if (attribute && CLASS_ATTRIBUTES.test(attribute)) {
        const raw = RAW_UTILITY.exec(text);
        if (raw) {
          report(
            context,
            node,
            `"${raw[0].trim()}" compiles to a raw number: use the token utility (z-modal, duration-fast) (memory.md 2026-12-14)`,
          );
        }
      }
    });
  },
};

const TOKEN_FUNCTIONS = new Set(['cssVar', 'cssVarName', 'readToken']);

const tokenOnly: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'var(--…) must name a token, and components use semantic or component tokens, never primitives (ADR-0007 §3 point 2).',
    },
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options[0] ?? {}) as { allow?: string[] };
    const allow = new Set(options.allow ?? []);
    const known = tokenCustomProperties();
    const primitive = (what: string): string =>
      `Primitive token ${what}: use a semantic or component token (color.text, button.bg, text.h1…) (ADR-0007 §3 point 2)`;
    return {
      ...onStrings((node, text) => {
        for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) {
          const name = m[1] ?? '';
          // `var(--text-${role}-size)`: the name continues in the next template chunk.
          const tail = (node.value as { tail?: boolean } | undefined)?.tail;
          if (node.type === 'TemplateElement' && !tail && m.index + m[0].length === text.length)
            continue;
          if (allow.has(name)) continue;
          if (!known.has(name)) {
            report(
              context,
              node,
              `${name} is not a design token: add it to packages/tokens/src or use an existing one`,
            );
          } else if (PRIMITIVE_PROPERTY.test(name)) {
            report(context, node, primitive(name));
          }
        }
      }),
      CallExpression(node) {
        const call = node as unknown as AnyNode;
        const callee = call.callee;
        const fn =
          callee?.type === 'Identifier' ? propertyName(callee) : propertyName(callee?.property);
        if (!fn || !TOKEN_FUNCTIONS.has(fn)) return;
        const arg = call.arguments?.[0];
        if (
          arg?.type === 'Literal' &&
          typeof arg.value === 'string' &&
          PRIMITIVE_TOKEN.test(arg.value)
        )
          report(context, arg, primitive(arg.value));
      },
    };
  },
};

const LOGICAL_MESSAGE =
  'Use logical utilities (ms-*, me-*, ps-*, pe-*, start-*, end-*) (Development.md §4.2)';

const noPhysicalCss: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Logical CSS only: no physical left/right utilities in class names or physical properties set from script (design.md §9).',
    },
    schema: [],
  },
  create(context) {
    const physicalProperty = (node: AnyNode, name: string): void => {
      report(
        context,
        node,
        `Physical property "${name}": use the logical form (marginInlineStart, insetInlineEnd…) (design.md §9)`,
      );
    };
    return {
      ...onStrings((node, text) => {
        const attribute = jsxAttribute(node);
        if (attribute && CLASS_ATTRIBUTES.test(attribute) && PHYSICAL_CLASS.test(text)) {
          report(context, node, LOGICAL_MESSAGE);
        }
        // style.setProperty('margin-left', …)
        const parent = node.parent;
        if (
          parent?.type === 'CallExpression' &&
          parent.arguments?.[0] === node &&
          isStyleValue(node) &&
          isPhysicalProperty(text)
        ) {
          physicalProperty(node, text);
        }
      }),
      // el.style.marginLeft = …
      MemberExpression(node) {
        const member = node as unknown as AnyNode;
        const name = member.computed ? undefined : propertyName(member.property);
        if (name && isStyleObject(member.object) && isPhysicalProperty(name)) {
          physicalProperty(member, name);
        }
      },
      // style={{ marginLeft: … }}
      Property(node) {
        const prop = node as unknown as AnyNode;
        const name = propertyName(prop.key);
        if (name && jsxAttribute(prop) === 'style' && isPhysicalProperty(name)) {
          physicalProperty(prop, name);
        }
      },
    };
  },
};

const plugin: ESLint.Plugin = {
  meta: { name: '@anypdf/lint-rules' },
  rules: {
    'no-raw-design-values': noRawDesignValues,
    'token-only': tokenOnly,
    'no-physical-css': noPhysicalCss,
  },
};

export default plugin;
