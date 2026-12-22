import { getLocaleByCode, type LocaleInfo } from '@anypdf/i18n';
import { describe, expect, it } from 'vitest';
import {
  ContentError,
  MIN_TOOL_WORDS,
  countWords,
  guidesForTool,
  resolveContent,
  toolOf,
  toolsByCategory,
  type RawCollections,
  type RawEntry,
} from './content.ts';
import {
  toolSchema,
  type FaqContent,
  type GuideContent,
  type ToolContent,
} from './content-schema.ts';

const en = getLocaleByCode('en');
const es = getLocaleByCode('es');
const enXA = getLocaleByCode('en-XA');
const complete = (l: LocaleInfo): LocaleInfo => ({ ...l, translation: 'complete' });

/** Synthetic copy: enough words for a tool page, no real data. */
const words = (n: number, seed: string) =>
  Array.from({ length: n }, (_, i) => `${seed}${String(i)}`).join(' ');

function tool(
  id: string,
  category: ToolContent['category'],
  related: string[],
  copy = 100,
): ToolContent {
  return {
    tool: id,
    category,
    name: `Tool ${id}`,
    title: `Tool ${id} in your browser`,
    description: `${words(22, 'd')} description.`,
    lead: `Lead for ${id}.`,
    steps: [1, 2, 3].map((n) => ({ name: `Step ${String(n)}`, text: words(copy / 4, 's') })),
    features: [1, 2, 3].map((n) => ({ name: `Feature ${String(n)}`, text: words(copy / 4, 'f') })),
    tips: [words(copy / 4, 't'), words(copy / 4, 't')],
    faq: [1, 2, 3, 4].map((n) => ({
      question: `Question ${String(n)}?`,
      answer: words(copy / 4, 'a'),
    })),
    related,
    privacy: "Files don't leave your device.",
  };
}

const faq: FaqContent = {
  description: words(14, 'x'),
  lead: 'Answers.',
  groups: [{ heading: 'Privacy', items: [{ question: 'Uploaded?', answer: 'No.' }] }],
};
const guide: GuideContent = {
  title: 'A guide title',
  description: words(14, 'g'),
  heading: 'A guide',
  lead: 'Lead.',
  tools: ['OPT-01'],
  updated: new Date('2026-12-21'),
};

const entry = <T>(id: string, data: T): RawEntry<T> => ({ id, data });

function collections(extra: Partial<RawCollections> = {}): RawCollections {
  return {
    tools: [
      entry('en/ORG-01', tool('ORG-01', 'organize', ['OPT-01'])),
      entry('en/OPT-01', tool('OPT-01', 'optimize', ['ORG-01'])),
    ],
    formats: [],
    guides: [entry('en/shrink-a-pdf', guide)],
    faq: [entry('en/site', faq)],
    comparisons: [],
    ...extra,
  };
}

const TOOL_IDS = ['ORG-01', 'OPT-01'];
const problemsOf = (fn: () => unknown): readonly string[] => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ContentError) return e.problems;
    throw e;
  }
  return [];
};

describe('resolveContent', () => {
  it('gives the source locale its own entries, in file order', () => {
    const { byLocale, warnings } = resolveContent(collections(), [en], 'en', TOOL_IDS);
    const content = byLocale.get('en');
    expect(content?.tools.map((t) => [t.key, t.fallback])).toEqual([
      ['ORG-01', false],
      ['OPT-01', false],
    ]);
    expect(content?.faq?.entryId).toBe('en/site');
    expect(warnings).toEqual([]);
  });

  it('falls back to English for a pending locale, with one warning', () => {
    const own = tool('ORG-01', 'organize', ['OPT-01']);
    const raw = collections({
      tools: [...collections().tools, entry('es/ORG-01', { ...own, name: 'Unir PDF' })],
    });
    const { byLocale, warnings } = resolveContent(raw, [en, es], 'en', TOOL_IDS);
    const spanish = byLocale.get('es');
    expect(spanish && toolOf(spanish, 'ORG-01').data.name).toBe('Unir PDF');
    expect(spanish && toolOf(spanish, 'OPT-01')).toMatchObject({
      fallback: true,
      entryId: 'en/OPT-01',
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^es: 3 entries fall back to en \(translation pending\): tools\/OPT-01, faq\/site, guides\/shrink-a-pdf$/,
    );
  });

  it('fails the build when a complete locale lacks an entry (acceptance)', () => {
    const problems = problemsOf(() =>
      resolveContent(collections(), [en, complete(es)], 'en', TOOL_IDS),
    );
    expect(problems).toEqual([
      'tools/es/ORG-01: missing; es is marked translation "complete" in locales.json',
      'tools/es/OPT-01: missing; es is marked translation "complete" in locales.json',
      'faq/es/site: missing; es is marked translation "complete" in locales.json',
      'guides/es/shrink-a-pdf: missing; es is marked translation "complete" in locales.json',
    ]);
  });

  it('fails when the source locale misses a tool that has a slug, or has one without', () => {
    const raw = collections({
      tools: [entry('en/ORG-01', tool('ORG-01', 'organize', ['ORG-01']))],
    });
    expect(problemsOf(() => resolveContent(raw, [en], 'en', TOOL_IDS))).toEqual([
      'tools/en/OPT-01: missing (the tool has a slug in slugs/en.json)',
      'tools/en/ORG-01: lists itself in related',
      'guides/en/shrink-a-pdf: tool OPT-01 has no tool page',
    ]);
    const extra = collections({
      tools: [...collections().tools, entry('en/SEC-01', tool('SEC-01', 'security', ['ORG-01']))],
    });
    expect(problemsOf(() => resolveContent(extra, [en], 'en', TOOL_IDS))).toEqual([
      'tools/en/SEC-01: no slug for SEC-01 in packages/i18n/slugs/en.json',
    ]);
  });

  it('checks file names, locales, references and the FAQ', () => {
    const raw = collections({
      tools: [
        entry('en/ORG-01', tool('ORG-01', 'organize', ['OPT-01'])),
        entry('en/OPT-01', tool('OPT-01', 'optimize', ['ORG-09'])),
        entry('en/opt-01', tool('OPT-01', 'optimize', ['ORG-01'])),
        entry('xx/ORG-01', tool('ORG-01', 'organize', ['OPT-01'])),
        entry('es/ORG-01', tool('ORG-01', 'edit', ['OPT-01'])),
      ],
      guides: [
        entry('en/Bad_Name', { ...guide, tools: ['ORG-09'] }),
        entry('es/only-in-es', guide),
      ],
      faq: [entry('en-XA/site', faq)],
    });
    const problems = problemsOf(() => resolveContent(raw, [en, es, enXA], 'en', TOOL_IDS));
    expect(problems).toEqual(
      expect.arrayContaining([
        'tools/en/opt-01: the file must be named OPT-01',
        'tools/xx/ORG-01: "xx" is not a locale this build renders (locales.json code)',
        'tools/en/OPT-01: related tool ORG-09 has no tool page',
        'tools/es/ORG-01: category edit differs from en (organize)',
        'guides/en/Bad_Name: file names are lowercase ASCII words joined by hyphens',
        'guides/en/Bad_Name: tool ORG-09 has no tool page',
        'guides/es/only-in-es: no en entry with this name; the source locale decides which pages exist',
        'faq/en-XA/site: en-XA is generated from English; it has no content files',
        'faq/en/site: missing',
      ]),
    );
  });

  it('publishes no page for a draft tool entry (P1-24), in any locale', () => {
    const draft: ToolContent = { ...tool('ORG-07', 'organize', ['ORG-01'], 8), draft: true };
    const raw = collections({
      tools: [...collections().tools, entry('en/ORG-07', draft)],
    });
    const ids = [...TOOL_IDS, 'ORG-07'];
    // Thin placeholder copy is fine while it is a draft, even in a complete locale's fallback.
    const { byLocale, drafts, warnings } = resolveContent(raw, [en, es, enXA], 'en', ids);
    for (const code of ['en', 'es', 'en-XA'])
      expect(byLocale.get(code)?.tools.map((t) => t.key)).toEqual(['ORG-01', 'OPT-01']);
    expect(drafts).toEqual(['ORG-07']);
    expect(warnings).toContain('draft, not published in any locale: ORG-07');
    expect(problemsOf(() => resolveContent(raw, [en, complete(es)], 'en', ids))).not.toContain(
      expect.stringMatching(/ORG-07/),
    );
  });

  it('refuses links to a draft, and a draft flag outside the source locale', () => {
    const draft: ToolContent = { ...tool('ORG-07', 'organize', ['ORG-01']), draft: true };
    const raw = collections({
      tools: [
        entry('en/ORG-01', tool('ORG-01', 'organize', ['ORG-07'])),
        entry('en/OPT-01', tool('OPT-01', 'optimize', ['ORG-01'])),
        entry('en/ORG-07', draft),
        entry('es/ORG-07', draft),
      ],
      guides: [entry('en/shrink-a-pdf', { ...guide, tools: ['ORG-07'] })],
    });
    expect(problemsOf(() => resolveContent(raw, [en, es], 'en', [...TOOL_IDS, 'ORG-07']))).toEqual([
      'tools/en/ORG-01: related tool ORG-07 is a draft, with no page yet',
      'tools/es/ORG-07: only the en entry can be a draft; remove draft from this one',
      'guides/en/shrink-a-pdf: tool ORG-07 is a draft, with no page yet',
    ]);
  });

  it('accepts draft: true only, in the schema', () => {
    const base = tool('ORG-07', 'organize', ['ORG-01']);
    expect(toolSchema.safeParse({ ...base, draft: true }).success).toBe(true);
    expect(toolSchema.safeParse({ ...base, draft: false }).success).toBe(false);
  });

  it(`needs ${String(MIN_TOOL_WORDS)} words per tool page in complete locales only`, () => {
    const thin = collections({
      tools: [
        entry('en/ORG-01', tool('ORG-01', 'organize', ['OPT-01'], 8)),
        entry('en/OPT-01', tool('OPT-01', 'optimize', ['ORG-01'])),
      ],
    });
    const [problem] = problemsOf(() => resolveContent(thin, [en], 'en', TOOL_IDS));
    expect(problem).toMatch(/^tools\/en\/ORG-01: \d+ words; a tool page needs at least 300/);
  });

  it('pseudo-localises text for generated locales and leaves IDs alone', () => {
    const { byLocale } = resolveContent(collections(), [en, enXA], 'en', TOOL_IDS);
    const pseudo = byLocale.get('en-XA');
    const merge = pseudo && toolOf(pseudo, 'ORG-01');
    expect(merge?.fallback).toBe(true);
    expect(merge?.data.name).toMatch(/^\[Ťööö.*\]$/);
    expect(merge?.data.privacy).toContain('ð');
    expect(merge?.data).toMatchObject({
      tool: 'ORG-01',
      category: 'organize',
      related: ['OPT-01'],
    });
    expect(pseudo?.guides[0]?.data.updated).toEqual(guide.updated);
  });
});

describe('content helpers', () => {
  const content = resolveContent(collections(), [en], 'en', TOOL_IDS).byLocale.get('en');
  if (!content) throw new Error('no content');

  it('groups tools by category in category order', () => {
    expect(toolsByCategory(content).map((g) => [g.category, g.tools.map((t) => t.key)])).toEqual([
      ['organize', ['ORG-01']],
      ['optimize', ['OPT-01']],
    ]);
  });

  it('finds the guides that cover a tool', () => {
    expect(guidesForTool(content, 'OPT-01').map((g) => g.key)).toEqual(['shrink-a-pdf']);
    expect(guidesForTool(content, 'ORG-01')).toEqual([]);
  });

  it('counts words in scripts without spaces', () => {
    expect(countWords('Merge two PDFs, then compress.', 'en')).toBe(5);
    expect(countWords('PDFを結合します', 'ja')).toBeGreaterThan(1);
  });
});

describe('toolSchema', () => {
  it('rejects descriptions over 155 characters and FAQs outside 4–6', () => {
    const base = tool('ORG-01', 'organize', ['OPT-01']);
    expect(toolSchema.safeParse(base).success).toBe(true);
    expect(toolSchema.safeParse({ ...base, description: 'x'.repeat(156) }).success).toBe(false);
    expect(toolSchema.safeParse({ ...base, faq: base.faq.slice(0, 3) }).success).toBe(false);
    expect(toolSchema.safeParse({ ...base, steps: base.steps.slice(0, 2) }).success).toBe(false);
    expect(toolSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });
});
