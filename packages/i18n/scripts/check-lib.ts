import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildAllCatalogues } from '../src/catalogue.ts';
import { argumentsOf, parse, pluralsOf, type MessageFormatElement } from '../src/icu.ts';
import { pluralCategories } from '../src/intl.ts';
import { NAMESPACES, flatten, isNamespace, type MessageTree, type Messages } from '../src/keys.ts';
import { LOCALES, SOURCE_LOCALE, validateLocales } from '../src/locales.ts';
import { RESERVED_SEGMENTS, validateSlugs, type SlugFile } from '../src/slugs.ts';

/**
 * `pnpm i18n:check` (ADR-0008 §3 point 8.4, Development.md §4.2). Errors fail CI; warnings are
 * printed. Checks:
 * - locales.json rules (codes, segments, hreflang, statuses);
 * - catalogue files: known locale and namespace, string leaves only, every message parses as ICU;
 * - each translation against English: no unknown keys, the same arguments with the same types,
 *   plural branches for every category the locale needs (and `other`);
 * - missing keys: an error for `complete` locales, a warning for `pending` ones (English fallback);
 * - slugs: ASCII, not reserved, unique per locale, no file for English-slug locales;
 * - pseudo-locales generate from English.
 */
export interface CheckResult {
  readonly errors: string[];
  readonly warnings: string[];
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function isTree(value: unknown): value is MessageTree {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((v) => typeof v === 'string' || isTree(v));
}

export function checkI18n(root: string): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  errors.push(...validateLocales(LOCALES, SOURCE_LOCALE));

  // ── Catalogue files ────────────────────────────────────────────────────
  const files = new Map<string, Messages>();
  const localesDir = join(root, 'locales');
  for (const code of readdirSync(localesDir)) {
    if (!statSync(join(localesDir, code)).isDirectory()) continue;
    const locale = LOCALES.find((l) => l.code === code);
    if (!locale) {
      errors.push(`locales/${code}/: not a locale in locales.json (codes are case-sensitive)`);
      continue;
    }
    if (locale.translation === 'generated') {
      errors.push(`locales/${code}/: pseudo-locales are generated from English; delete the folder`);
      continue;
    }
    const messages: Messages = {};
    for (const name of readdirSync(join(localesDir, code))) {
      const ns = name.replace(/\.json$/, '');
      const where = `locales/${code}/${name}`;
      if (!name.endsWith('.json') || !isNamespace(ns)) {
        errors.push(`${where}: unknown namespace (expected one of ${NAMESPACES.join(', ')})`);
        continue;
      }
      const tree = readJson(join(localesDir, code, name));
      if (!isTree(tree)) {
        errors.push(`${where}: must be an object whose leaves are strings`);
        continue;
      }
      messages[ns] = tree;
    }
    files.set(code, messages);
  }

  const source = files.get(SOURCE_LOCALE);
  for (const ns of NAMESPACES)
    if (!source?.[ns]) errors.push(`locales/${SOURCE_LOCALE}/${ns}.json: missing`);
  if (!source) return { errors, warnings };

  const parsed = (where: string, message: string): MessageFormatElement[] | undefined => {
    try {
      return parse(message, { requiresOtherClause: true });
    } catch (e) {
      errors.push(`${where}: invalid ICU message: ${(e as Error).message}`);
      return undefined;
    }
  };

  const checkPlurals = (where: string, code: string, ast: MessageFormatElement[]): void => {
    for (const p of pluralsOf(ast)) {
      const needed = pluralCategories(code, p.ordinal ? 'ordinal' : 'cardinal');
      const exact = p.selectors.filter((s) => s.startsWith('='));
      const named = p.selectors.filter((s) => !s.startsWith('='));
      // `=0`/`=1` may stand in for `zero`/`one` only where the rule maps exactly to that number.
      const missing = needed.filter(
        (c) => !named.includes(c) && !(c === 'zero' && exact.includes('=0')),
      );
      if (missing.length > 0)
        errors.push(`${where}: plural {${p.name}} lacks ${missing.join(', ')} for ${code}`);
      const extra = named.filter((s) => !(needed as string[]).includes(s));
      if (extra.length > 0)
        warnings.push(`${where}: plural {${p.name}} has ${extra.join(', ')}, unused in ${code}`);
    }
  };

  const sourceArgs = new Map<string, string[]>();
  for (const ns of NAMESPACES) {
    for (const [key, message] of flatten(source[ns] ?? {})) {
      const where = `${SOURCE_LOCALE} ${ns}.${key}`;
      const ast = parsed(where, message);
      if (!ast) continue;
      sourceArgs.set(`${ns}.${key}`, argumentsOf(ast));
      checkPlurals(where, SOURCE_LOCALE, ast);
    }
  }

  for (const [code, messages] of files) {
    if (code === SOURCE_LOCALE) continue;
    const locale = LOCALES.find((l) => l.code === code);
    if (!locale) continue;
    let missing = 0;
    let total = 0;
    for (const ns of NAMESPACES) {
      const own = flatten(messages[ns] ?? {});
      for (const [key, message] of own) {
        const full = `${ns}.${key}`;
        const where = `${code} ${full}`;
        const expected = sourceArgs.get(full);
        if (!expected) {
          errors.push(`${where}: not in the English catalogue (remove it or add it to English)`);
          continue;
        }
        const ast = parsed(where, message);
        if (!ast) continue;
        const args = argumentsOf(ast);
        if (args.join() !== expected.join())
          errors.push(
            `${where}: arguments ${args.join(' ')} differ from English ${expected.join(' ')}`,
          );
        checkPlurals(where, code, ast);
      }
      for (const full of sourceArgs.keys()) {
        if (!full.startsWith(`${ns}.`)) continue;
        total++;
        if (!own.has(full.slice(ns.length + 1))) {
          missing++;
          if (locale.translation === 'complete')
            errors.push(`${code} ${full}: missing translation`);
        }
      }
    }
    if (locale.translation === 'pending' && missing > 0)
      warnings.push(
        `${code}: ${String(missing)} of ${String(total)} messages fall back to English`,
      );
  }

  for (const l of LOCALES) {
    if (l.translation === 'complete' && !files.has(l.code))
      errors.push(`${l.code}: translation is "complete" but locales/${l.code}/ doesn't exist`);
    if (l.translation === 'pending' && !files.has(l.code))
      warnings.push(`${l.code}: no translations yet, every message falls back to English`);
  }

  // ── Pseudo-locales and fallback build ─────────────────────────────────
  if (errors.length === 0) {
    try {
      buildAllCatalogues(files);
    } catch (e) {
      errors.push(`building catalogues: ${(e as Error).message}`);
    }
  }

  // ── Slugs ─────────────────────────────────────────────────────────────
  const slugFiles = new Map<string, SlugFile>();
  for (const name of readdirSync(join(root, 'slugs'))) {
    const code = name.replace(/\.json$/, '');
    const data = readJson(join(root, 'slugs', name));
    if (
      typeof data !== 'object' ||
      data === null ||
      !Object.values(data).every((v) => typeof v === 'string')
    ) {
      errors.push(`slugs/${name}: must map tool IDs to strings`);
      continue;
    }
    slugFiles.set(code, data as SlugFile);
  }
  errors.push(...validateSlugs(slugFiles, RESERVED_SEGMENTS));

  return { errors, warnings };
}
