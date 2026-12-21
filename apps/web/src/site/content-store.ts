/**
 * The content collections, resolved once per build (P1-31). Build time only: `astro:content` exists
 * only inside Astro. Pages and layouts call `localeContent(locale)`; the first call loads and checks
 * every collection for every locale the build renders, so a missing entry fails the build whichever
 * page asks first (`ContentError`, src/site/content.ts).
 */
import { SOURCE_LOCALE, type LocaleInfo } from '@anypdf/i18n';
import { slugs } from '@anypdf/i18n/catalogues';
import { getCollection } from 'astro:content';
import type {
  ComparisonContent,
  FaqContent,
  FormatContent,
  GuideContent,
  ToolContent,
} from './content-schema.ts';
import {
  resolveContent,
  type LocaleContent,
  type RawEntry,
  type ResolvedContent,
} from './content.ts';
import { siteLocales } from './locales.ts';

let loaded: Promise<ResolvedContent> | undefined;

async function load(): Promise<ResolvedContent> {
  // Astro has validated `data` against the collection's schema (src/content.config.ts).
  const [tools, formats, guides, faq, comparisons] = await Promise.all([
    getCollection('tools') as Promise<RawEntry<ToolContent>[]>,
    getCollection('formats') as Promise<RawEntry<FormatContent>[]>,
    getCollection('guides') as Promise<RawEntry<GuideContent>[]>,
    getCollection('faq') as Promise<RawEntry<FaqContent>[]>,
    getCollection('comparisons') as Promise<RawEntry<ComparisonContent>[]>,
  ]);
  const resolved = resolveContent(
    { tools, formats, guides, faq, comparisons },
    siteLocales(),
    SOURCE_LOCALE,
    slugs.toolIds,
  );
  for (const warning of resolved.warnings) console.warn(`[content] ${warning}`);
  return resolved;
}

/** Every collection resolved for every locale the build renders. */
export function siteContent(): Promise<ResolvedContent> {
  loaded ??= load();
  return loaded;
}

/** One locale's content: its own entries, or English where it falls back. */
export async function localeContent(locale: LocaleInfo): Promise<LocaleContent> {
  const content = (await siteContent()).byLocale.get(locale.code);
  if (!content) throw new Error(`No content resolved for ${locale.code}`);
  return content;
}
