import { LOCALES, SOURCE_LOCALE, getLocaleByCode } from './locales.ts';

/**
 * Localised tool slugs (ADR-0008 §3 point 2): `slugs/{code}.json` maps tool ID → slug. The English
 * map is the source and lists every tool. A locale with `slugs: "localised"` may override any of them;
 * a tool it doesn't list keeps the English slug. A locale with `slugs: "english"` has no file
 * (ADR-0008 §6 question 1). Renaming a published slug needs a `redirects.json` entry (P1-29).
 */
export type SlugFile = Readonly<Record<string, string>>;
export type SlugFiles = ReadonlyMap<string, SlugFile>;

/**
 * First path segments under `/{locale}/` that are not tool slugs (design.md §3). apps/web's route list
 * must match this (its routes test checks).
 */
export const RESERVED_SEGMENTS: readonly string[] = [
  'convert',
  'guides',
  'compare',
  'workspace',
  'viewer',
  'workflows',
  'settings',
  'privacy',
  'about',
  'faq',
  'benchmarks',
  'licenses',
  // Localised 404 pages are served from /{locale}/404.html.
  '404',
  // The offline fallback page the service worker serves (P1-04).
  'offline',
];

/** Lowercase ASCII words joined by single hyphens (ADR-0008 §3 point 1). */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseSlugPath(path: string): string | undefined {
  return /slugs\/([^/]+)\.json$/.exec(path)?.[1];
}

export function groupSlugFiles(files: Readonly<Record<string, SlugFile>>): SlugFiles {
  const out = new Map<string, SlugFile>();
  for (const [path, file] of Object.entries(files)) {
    const code = parseSlugPath(path);
    if (!code) throw new Error(`Unexpected slug file: ${path}`);
    out.set(code, file);
  }
  return out;
}

export interface SlugMaps {
  /** Tool IDs in source order. */
  readonly toolIds: readonly string[];
  /** Tool ID → slug for a locale (complete: English filled in). */
  slugsFor(code: string): ReadonlyMap<string, string>;
  toolSlug(code: string, toolId: string): string;
  /** Tool ID for a slug in a locale, if any. */
  toolIdForSlug(code: string, slug: string): string | undefined;
}

export function buildSlugMaps(files: SlugFiles): SlugMaps {
  const source = files.get(SOURCE_LOCALE);
  if (!source) throw new Error(`Missing slugs/${SOURCE_LOCALE}.json`);
  const toolIds = Object.keys(source);
  const byLocale = new Map<string, Map<string, string>>();
  for (const l of LOCALES) {
    const own = l.slugs === 'localised' ? (files.get(l.code) ?? {}) : {};
    byLocale.set(l.code, new Map(toolIds.map((id) => [id, own[id] ?? source[id] ?? id])));
  }
  const slugsFor = (code: string): ReadonlyMap<string, string> => {
    const map = byLocale.get(getLocaleByCode(code).code);
    if (!map) throw new Error(`No slugs for ${code}`);
    return map;
  };
  return {
    toolIds,
    slugsFor,
    toolSlug(code, toolId) {
      const slug = slugsFor(code).get(toolId);
      if (!slug) throw new Error(`Unknown tool ID: ${toolId}`);
      return slug;
    },
    toolIdForSlug(code, slug) {
      for (const [id, s] of slugsFor(code)) if (s === slug) return id;
      return undefined;
    },
  };
}

/** Checks the slug files. `reserved` are first path segments that aren't tool slugs. */
export function validateSlugs(files: SlugFiles, reserved: readonly string[]): string[] {
  const problems: string[] = [];
  const source = files.get(SOURCE_LOCALE) ?? {};
  for (const [code, file] of files) {
    const locale = LOCALES.find((l) => l.code === code);
    if (!locale) {
      problems.push(`slugs/${code}.json: no such locale in locales.json`);
      continue;
    }
    if (locale.slugs === 'english' && code !== SOURCE_LOCALE)
      problems.push(
        `slugs/${code}.json: ${code} uses English slugs, so it must not have a slug file`,
      );
    for (const [id, slug] of Object.entries(file)) {
      if (!(id in source)) problems.push(`slugs/${code}.json: ${id} is not in slugs/en.json`);
      if (!SLUG_PATTERN.test(slug))
        problems.push(`slugs/${code}.json: "${slug}" must be lowercase ASCII words and hyphens`);
      if (reserved.includes(slug))
        problems.push(`slugs/${code}.json: "${slug}" is a reserved segment`);
    }
  }
  if (problems.length > 0 || !files.has(SOURCE_LOCALE)) return problems;
  const maps = buildSlugMaps(files);
  for (const l of LOCALES) {
    const seen = new Map<string, string>();
    for (const [id, slug] of maps.slugsFor(l.code)) {
      const other = seen.get(slug);
      if (other) problems.push(`${l.code}: tools ${other} and ${id} share the slug "${slug}"`);
      seen.set(slug, id);
    }
  }
  return problems;
}
