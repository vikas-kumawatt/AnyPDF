import { NAMESPACES, flatten, type MessageTree, type Messages, type Namespace } from './keys.ts';
import { LOCALES, SOURCE_LOCALE, getLocaleByCode, type LocaleInfo } from './locales.ts';
import { pseudoKindOf, pseudoTree } from './pseudo.ts';

/**
 * Builds each locale's complete message set from the files in `locales/{code}/{namespace}.json`.
 * Pure: the caller supplies the files (Vite's `import.meta.glob` in `catalogues.ts`, `node:fs` in
 * `scripts/check.ts`), so the same rules run in the build and in the check.
 */

/** Raw files: locale code → namespace → tree. */
export type CatalogueFiles = ReadonlyMap<string, Messages>;

/** Parses a path such as `../locales/pt-BR/common.json` into its locale and namespace. */
export function parseCataloguePath(path: string): { code: string; ns: string } | undefined {
  const m = /locales\/([^/]+)\/([^/]+)\.json$/.exec(path);
  return m?.[1] && m[2] ? { code: m[1], ns: m[2] } : undefined;
}

/** Groups `{path: tree}` (as from `import.meta.glob`) into `CatalogueFiles`. */
export function groupCatalogueFiles(files: Readonly<Record<string, MessageTree>>): CatalogueFiles {
  const out = new Map<string, Record<string, MessageTree>>();
  for (const [path, tree] of Object.entries(files)) {
    const parsed = parseCataloguePath(path);
    if (!parsed) throw new Error(`Unexpected catalogue file: ${path}`);
    const entry = out.get(parsed.code) ?? {};
    entry[parsed.ns] = tree;
    out.set(parsed.code, entry);
  }
  return out;
}

/** Deep-merges `over` onto `base`, keeping only keys that exist in `base` (the source). */
function overlay(base: MessageTree, over: MessageTree | undefined): MessageTree {
  if (!over) return base;
  const out: Record<string, string | MessageTree> = {};
  for (const [k, v] of Object.entries(base)) {
    const o = over[k];
    if (typeof v === 'string') out[k] = typeof o === 'string' ? o : v;
    else out[k] = overlay(v, typeof o === 'object' ? o : undefined);
  }
  return out;
}

export interface LocaleCatalogue {
  readonly locale: LocaleInfo;
  readonly messages: Required<Messages>;
  /** Keys that fell back to English. */
  readonly fallbackKeys: readonly string[];
  readonly totalKeys: number;
}

/**
 * The complete messages for one locale: English as the base, the locale's own strings over it, or
 * the generated pseudo-locale. Keys that the locale lacks fall back to English (PRD §6.5); for a
 * `complete` locale `i18n:check` turns that into an error.
 */
export function buildLocaleCatalogue(files: CatalogueFiles, code: string): LocaleCatalogue {
  const locale = getLocaleByCode(code);
  const source = files.get(SOURCE_LOCALE) ?? {};
  const own = files.get(code) ?? {};
  const pseudo = pseudoKindOf(code);
  const messages = {} as Record<Namespace, MessageTree>;
  const fallbackKeys: string[] = [];
  let totalKeys = 0;
  for (const ns of NAMESPACES) {
    const base = source[ns];
    if (!base) throw new Error(`Missing source catalogue locales/${SOURCE_LOCALE}/${ns}.json`);
    const merged = pseudo ? pseudoTree(base, pseudo) : overlay(base, own[ns]);
    messages[ns] = merged;
    const ownFlat = own[ns] ? flatten(own[ns]) : new Map<string, string>();
    for (const key of flatten(base).keys()) {
      totalKeys++;
      if (!pseudo && code !== SOURCE_LOCALE && !ownFlat.has(key)) fallbackKeys.push(`${ns}.${key}`);
    }
  }
  return { locale, messages, fallbackKeys, totalKeys };
}

/** Builds every locale's catalogue. */
export function buildAllCatalogues(files: CatalogueFiles): Map<string, LocaleCatalogue> {
  return new Map(LOCALES.map((l) => [l.code, buildLocaleCatalogue(files, l.code)]));
}

/** Picks namespaces out of a locale's messages (what an island receives as a prop). */
export function pickNamespaces(
  messages: Required<Messages>,
  namespaces: readonly Namespace[],
): Messages {
  const out: Messages = {};
  for (const ns of namespaces) out[ns] = messages[ns];
  return out;
}
