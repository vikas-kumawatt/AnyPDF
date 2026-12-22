/**
 * Content collections per locale (P1-31): which entry each locale's pages use, and the build failure
 * when a locale that must be complete isn't (phase.md P1-31 acceptance, ADR-0008 §3 point 7).
 *
 * Pure functions of the collection entries, so they run in unit tests; `content-store.ts` feeds them
 * from `astro:content` during the build.
 *
 * Rules, by the locale's `translation` status in `packages/i18n/locales.json`:
 * - `source` (EN) and `complete`: every entry the source locale has must exist in the locale too, and
 *   every tool page must carry ≥ 300 words (PRD §6.7). Anything missing throws `ContentError`, which
 *   fails `astro build`.
 * - `pending`: missing entries fall back to English, with one warning per locale.
 * - `generated` (pseudo-locales): every entry is the English one through `pseudoText`, so overflow
 *   tests see long and right-to-left content. Markdown bodies stay English.
 * The source locale decides which pages exist: a translation can't add a tool, guide or format page.
 *
 * A source tool entry with `draft: true` (`pnpm new:tool`, P1-24) counts as the tool's entry, but no
 * locale publishes it: it is left out of every `tools` list (so it gets no page, home or footer link)
 * and needs no word count. A published entry, guide or format page may not point at a draft.
 */
import type { LocaleInfo } from '@anypdf/i18n';
import { pseudoKindOf, pseudoText, type PseudoKind } from '@anypdf/i18n/catalogues';
import {
  CATEGORIES,
  type Category,
  type ComparisonContent,
  type FaqContent,
  type FormatContent,
  type GuideContent,
  type ToolContent,
} from './content-schema.ts';

/** An entry as Astro's glob loader gives it: `id` is `{locale code}/{key}` (content.config.ts). */
export interface RawEntry<T> {
  readonly id: string;
  readonly data: T;
}

export interface RawCollections {
  readonly tools: readonly RawEntry<ToolContent>[];
  readonly formats: readonly RawEntry<FormatContent>[];
  readonly guides: readonly RawEntry<GuideContent>[];
  readonly faq: readonly RawEntry<FaqContent>[];
  readonly comparisons: readonly RawEntry<ComparisonContent>[];
}

export type CollectionName = keyof RawCollections;

/** The entry a page in one locale shows. */
export interface Resolved<T> {
  /** Tool ID, `{from}-to-{to}`, guide or comparison slug, or `site` for the FAQ. */
  readonly key: string;
  /** The entry the data came from (`en/ORG-01` when it fell back); `render()` needs it for Markdown. */
  readonly entryId: string;
  readonly data: T;
  /** True when the locale had no entry of its own and shows the English one (pending or pseudo). */
  readonly fallback: boolean;
}

export interface LocaleContent {
  readonly locale: LocaleInfo;
  /** In the source locale's order (file name order). */
  readonly tools: readonly Resolved<ToolContent>[];
  readonly formats: readonly Resolved<FormatContent>[];
  readonly guides: readonly Resolved<GuideContent>[];
  readonly faq: Resolved<FaqContent> | undefined;
  readonly comparisons: readonly Resolved<ComparisonContent>[];
}

export interface ResolvedContent {
  readonly byLocale: ReadonlyMap<string, LocaleContent>;
  /** Tool IDs whose source entry is a draft: they have no page in any locale. */
  readonly drafts: readonly string[];
  /** One line per `pending` locale that falls back somewhere, and one for drafts. */
  readonly warnings: readonly string[];
}

/** Every problem found, so one build run lists them all. */
export class ContentError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(
      `Content collections (src/content/, P1-31): ${String(problems.length)} problem(s)\n` +
        problems.map((p) => `  - ${p}`).join('\n'),
    );
    this.name = 'ContentError';
    this.problems = problems;
  }
}

/** PRD §6.7: at least this many words of copy on each tool page, per locale. */
export const MIN_TOOL_WORDS = 300;

const COLLECTIONS: readonly CollectionName[] = ['tools', 'formats', 'guides', 'faq', 'comparisons'];
const KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Fields that hold IDs, enums or dates, not text: pseudo-locales leave them alone. */
const NOT_TEXT = new Set([
  'draft',
  'tool',
  'category',
  'related',
  'tools',
  'from',
  'to',
  'updated',
  'legalReview',
]);

function splitId(id: string): { code: string; key: string } | undefined {
  const slash = id.indexOf('/');
  if (slash <= 0 || id.indexOf('/', slash + 1) !== -1) return undefined;
  return { code: id.slice(0, slash), key: id.slice(slash + 1) };
}

/** Deep copy with every string passed through `pseudoText`, except the fields in `NOT_TEXT`. */
function pseudo<T>(value: T, kind: PseudoKind): T {
  if (typeof value === 'string') return pseudoText(value, kind) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => pseudo(v, kind)) as T;
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      out[k] = NOT_TEXT.has(k) ? v : pseudo(v, kind);
    return out as T;
  }
  return value;
}

/** Words in a text, for any script (CJK has no spaces): `Intl.Segmenter` word segments. */
export function countWords(text: string, locale: string): number {
  let n = 0;
  for (const seg of new Intl.Segmenter(locale, { granularity: 'word' }).segment(text))
    if (seg.isWordLike === true) n++;
  return n;
}

/** All the copy a tool page shows from its entry (H1, lead, steps, features, tips, FAQ, privacy). */
export function toolPageText(tool: ToolContent): string {
  return [
    tool.name,
    tool.lead,
    ...tool.steps.flatMap((s) => [s.name, s.text]),
    ...tool.features.flatMap((f) => [f.name, f.text]),
    ...tool.tips,
    ...tool.faq.flatMap((f) => [f.question, f.answer]),
    tool.privacy,
  ].join('\n');
}

/** The key an entry must have, from its own data, where the data names it. */
function expectedKey(name: CollectionName, data: unknown): string | undefined {
  if (name === 'tools') return (data as ToolContent).tool;
  if (name === 'formats') {
    const f = data as FormatContent;
    return `${f.from}-to-${f.to}`;
  }
  if (name === 'faq') return 'site';
  return undefined;
}

/**
 * Resolves every collection for every locale the build renders.
 * @param toolIds Tools that have a slug (`packages/i18n/slugs/en.json`): each needs a tool page.
 * @throws ContentError listing every problem.
 */
export function resolveContent(
  raw: RawCollections,
  locales: readonly LocaleInfo[],
  sourceCode: string,
  toolIds: readonly string[],
): ResolvedContent {
  const problems: string[] = [];
  const warnings: string[] = [];
  const known = new Map(locales.map((l) => [l.code, l]));

  // collection → locale code → key → entry
  const index = new Map<CollectionName, Map<string, Map<string, RawEntry<unknown>>>>();
  for (const name of COLLECTIONS) {
    const byLocale = new Map<string, Map<string, RawEntry<unknown>>>();
    for (const entry of raw[name] as readonly RawEntry<unknown>[]) {
      const where = `${name}/${entry.id}`;
      const parts = splitId(entry.id);
      if (!parts) {
        problems.push(`${where}: put the file in src/content/${name}/{locale}/`);
        continue;
      }
      const locale = known.get(parts.code);
      if (!locale) {
        problems.push(
          `${where}: "${parts.code}" is not a locale this build renders (locales.json code)`,
        );
        continue;
      }
      if (locale.translation === 'generated') {
        problems.push(`${where}: ${parts.code} is generated from English; it has no content files`);
        continue;
      }
      const want = expectedKey(name, entry.data);
      if (want !== undefined && want !== parts.key)
        problems.push(`${where}: the file must be named ${want}`);
      else if (name !== 'tools' && !KEY_PATTERN.test(parts.key))
        problems.push(`${where}: file names are lowercase ASCII words joined by hyphens`);
      let keys = byLocale.get(parts.code);
      if (!keys) byLocale.set(parts.code, (keys = new Map<string, RawEntry<unknown>>()));
      keys.set(parts.key, entry);
    }
    index.set(name, byLocale);
  }

  const entriesOf = (name: CollectionName, code: string) =>
    index.get(name)?.get(code) ?? new Map<string, RawEntry<unknown>>();
  const source = (name: CollectionName) => entriesOf(name, sourceCode);

  // What the source locale must contain, and what its entries may point at.
  const sourceTools = source('tools') as Map<string, RawEntry<ToolContent>>;
  for (const id of toolIds)
    if (!sourceTools.has(id))
      problems.push(
        `tools/${sourceCode}/${id}: missing (the tool has a slug in slugs/${sourceCode}.json)`,
      );
  for (const id of sourceTools.keys())
    if (!toolIds.includes(id))
      problems.push(
        `tools/${sourceCode}/${id}: no slug for ${id} in packages/i18n/slugs/${sourceCode}.json`,
      );
  if (!source('faq').has('site')) problems.push(`faq/${sourceCode}/site: missing`);

  const drafts = [...sourceTools.values()]
    .filter((e) => e.data.draft === true)
    .map((e) => e.data.tool);
  const isDraft = (id: string) => drafts.includes(id);
  const hasTool = (id: string) => sourceTools.has(id) && !isDraft(id);
  const missingTool = (id: string) =>
    isDraft(id) ? `tool ${id} is a draft, with no page yet` : `tool ${id} has no tool page`;
  for (const name of COLLECTIONS) {
    for (const [code, keys] of index.get(name) ?? []) {
      for (const [key, entry] of keys) {
        const where = `${name}/${code}/${key}`;
        if (code !== sourceCode && !source(name).has(key))
          problems.push(
            `${where}: no ${sourceCode} entry with this name; the source locale decides which pages exist`,
          );
        if (name === 'tools') {
          const tool = entry.data as ToolContent;
          // A draft's own links are checked when it is published.
          if (!isDraft(key))
            for (const id of tool.related) {
              if (id === tool.tool) problems.push(`${where}: lists itself in related`);
              else if (!hasTool(id)) problems.push(`${where}: related ${missingTool(id)}`);
            }
          if (code !== sourceCode && tool.draft === true)
            problems.push(
              `${where}: only the ${sourceCode} entry can be a draft; remove draft from this one`,
            );
          const own = sourceTools.get(key)?.data;
          if (own && own.category !== tool.category)
            problems.push(
              `${where}: category ${tool.category} differs from ${sourceCode} (${own.category})`,
            );
        }
        if (name === 'formats') {
          const id = (entry.data as FormatContent).tool;
          if (!hasTool(id)) problems.push(`${where}: ${missingTool(id)}`);
        }
        if (name === 'guides')
          for (const id of (entry.data as GuideContent).tools)
            if (!hasTool(id)) problems.push(`${where}: ${missingTool(id)}`);
      }
    }
  }

  const byLocale = new Map<string, LocaleContent>();
  for (const locale of locales) {
    const kind = pseudoKindOf(locale.code);
    const mustBeComplete = locale.translation === 'source' || locale.translation === 'complete';
    const fellBack: string[] = [];

    const resolve = <T>(name: CollectionName): Resolved<T>[] => {
      const own = entriesOf(name, locale.code);
      const out: Resolved<T>[] = [];
      for (const [key, en] of source(name)) {
        if (name === 'tools' && isDraft(key)) continue;
        const mine = kind === undefined ? own.get(key) : undefined;
        if (mine) {
          out.push({ key, entryId: mine.id, data: mine.data as T, fallback: false });
          continue;
        }
        if (mustBeComplete) {
          problems.push(
            `${name}/${locale.code}/${key}: missing; ${locale.code} is marked translation "${locale.translation}" in locales.json`,
          );
          continue;
        }
        if (kind === undefined) fellBack.push(`${name}/${key}`);
        const data = kind === undefined ? (en.data as T) : pseudo(en.data as T, kind);
        out.push({ key, entryId: en.id, data, fallback: true });
      }
      return out;
    };

    const tools = resolve<ToolContent>('tools');
    if (mustBeComplete)
      for (const t of tools) {
        const words = countWords(toolPageText(t.data), locale.code);
        if (words < MIN_TOOL_WORDS)
          problems.push(
            `tools/${locale.code}/${t.key}: ${String(words)} words; a tool page needs at least ${String(MIN_TOOL_WORDS)} (PRD §6.7)`,
          );
      }
    const faq = resolve<FaqContent>('faq');
    byLocale.set(locale.code, {
      locale,
      tools,
      formats: resolve<FormatContent>('formats'),
      guides: resolve<GuideContent>('guides'),
      faq: faq[0],
      comparisons: resolve<ComparisonContent>('comparisons'),
    });
    if (fellBack.length > 0)
      warnings.push(
        `${locale.code}: ${String(fellBack.length)} entr${fellBack.length === 1 ? 'y falls' : 'ies fall'} back to ${sourceCode} (translation ${locale.translation}): ${fellBack.join(', ')}`,
      );
  }

  if (drafts.length > 0)
    warnings.push(
      `draft${drafts.length === 1 ? '' : 's'}, not published in any locale: ${drafts.join(', ')}`,
    );
  if (problems.length > 0) throw new ContentError(problems);
  return { byLocale, drafts, warnings };
}

/** A tool's resolved entry in one locale. */
export function toolOf(content: LocaleContent, toolId: string): Resolved<ToolContent> {
  const found = content.tools.find((t) => t.key === toolId);
  if (!found) throw new Error(`No ${content.locale.code} content for tool ${toolId}`);
  return found;
}

/** Tools grouped by category, in `CATEGORIES` order, empty categories left out (home, footer). */
export function toolsByCategory(
  content: LocaleContent,
): { category: Category; tools: Resolved<ToolContent>[] }[] {
  return CATEGORIES.map((category) => ({
    category,
    tools: content.tools.filter((t) => t.data.category === category),
  })).filter((group) => group.tools.length > 0);
}

/** Guides that cover a tool (guide ↔ tool links, PRD §6.7). */
export function guidesForTool(
  content: LocaleContent,
  toolId: string,
): readonly Resolved<GuideContent>[] {
  return content.guides.filter((g) => g.data.tools.includes(toolId));
}
