import type app from '../locales/en/app.json';
import type common from '../locales/en/common.json';
import type errors from '../locales/en/errors.json';
import type pages from '../locales/en/pages.json';
import type tools from '../locales/en/tools.json';
import type ui from '../locales/en/ui.json';

/**
 * Message keys, typed from the English catalogue (the source, ADR-0008). A key is
 * `{namespace}.{path}`, e.g. `common.nav.home` (Development.md §4.2). A key missing from the English
 * files is a type error at the call site.
 */
export const NAMESPACES = ['common', 'pages', 'tools', 'app', 'ui', 'errors'] as const;
export type Namespace = (typeof NAMESPACES)[number];

export interface SourceCatalogue {
  common: typeof common;
  pages: typeof pages;
  tools: typeof tools;
  app: typeof app;
  ui: typeof ui;
  errors: typeof errors;
}

type Leaves<T, Prefix extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = {
  [N in Namespace]: Leaves<SourceCatalogue[N], `${N}.`>;
}[Namespace];

/** A nested message tree as stored in `locales/{code}/{namespace}.json`. */
export interface MessageTree {
  readonly [key: string]: string | MessageTree;
}

/** One locale's messages, by namespace. */
export type Messages = Partial<Record<Namespace, MessageTree>>;

/** Values for ICU arguments (`{name}`, `{count, plural, …}`). */
export type MessageParams = Readonly<Record<string, string | number | Date>>;

export function isNamespace(value: string): value is Namespace {
  return (NAMESPACES as readonly string[]).includes(value);
}

/** Splits `common.nav.home` into `['common', 'nav.home']`. */
export function splitKey(key: string): [Namespace, string] {
  const dot = key.indexOf('.');
  const ns = dot > 0 ? key.slice(0, dot) : '';
  if (!isNamespace(ns)) throw new Error(`Message key without a known namespace: ${key}`);
  return [ns, key.slice(dot + 1)];
}

/** Flattens a message tree to `path → message`. */
export function flatten(tree: MessageTree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(path, v);
    else for (const [p, m] of flatten(v, path)) out.set(p, m);
  }
  return out;
}

/** Looks a dotted path up in a tree. */
export function lookup(tree: MessageTree | undefined, path: string): string | undefined {
  let node: string | MessageTree | undefined = tree;
  for (const part of path.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}
