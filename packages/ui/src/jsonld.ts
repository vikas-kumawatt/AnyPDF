/**
 * Structured data that matches what the components show (design.md §10: the markup must match the
 * visible content). Render the result in a `<script type="application/ld+json">` from the Astro page
 * with `jsonLdScript()`; never build it in an island (Trusted Types blocks script text set from JS).
 */
import type { FaqItem, HowToStep } from './components/Content.tsx';
import type { Crumb } from './components/Navigation.tsx';

export type JsonLd = Record<string, unknown>;

const CONTEXT = 'https://schema.org';

export function faqJsonLd(items: readonly FaqItem[]): JsonLd {
  return {
    '@context': CONTEXT,
    '@type': 'FAQPage',
    mainEntity: items.map((i) => ({
      '@type': 'Question',
      name: i.question,
      acceptedAnswer: { '@type': 'Answer', text: i.answer },
    })),
  };
}

export function howToJsonLd(name: string, steps: readonly HowToStep[]): JsonLd {
  return {
    '@context': CONTEXT,
    '@type': 'HowTo',
    name,
    step: steps.map((s, i) => ({
      '@type': 'HowToStep',
      position: i + 1,
      name: s.name,
      text: s.text,
    })),
  };
}

/** `origin` turns the crumbs' paths into the absolute URLs Google expects. */
export function breadcrumbJsonLd(items: readonly Crumb[], origin: string): JsonLd {
  return {
    '@context': CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: new URL(c.href, origin).href,
    })),
  };
}

/** JSON for a `<script type="application/ld+json">`, with `<` escaped so text can't close the tag. */
export function jsonLdScript(data: JsonLd): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c');
}
