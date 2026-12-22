/**
 * Schemas of the content collections (P1-31, PRD §6.7, design.md §7): tool pages, format landing
 * pages, guides, the site FAQ and comparison pages, one entry per locale under
 * `src/content/{collection}/{locale}/`. `src/content.config.ts` registers them; Astro validates every
 * entry against them in `astro sync` and `astro build`, so a missing or malformed field fails the build.
 * Whether a locale has every entry it needs is checked in `content.ts` (`resolveContent`).
 *
 * Plain zod (Astro's copy, zod 4), so unit tests and type-aware lint can use it without `astro:content`.
 */
import { z } from 'astro/zod';

/** Tool categories (PRD §5.1–5.9), in the order the home page and the footer site map list them. */
export const CATEGORIES = [
  'organize',
  'edit',
  'convert-to-pdf',
  'convert-from-pdf',
  'optimize',
  'security',
  'view',
  'ai',
  'automation',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** PRD §6.7: meta description ≤ 155 characters. 70 is a floor against empty or one-word stubs. */
const description = z.string().trim().min(70).max(155);
/**
 * PRD §6.7: `<title>` ≤ 60 characters. BaseLayout adds ` · AnyPDF` (`common.site.titleTemplate`, 9
 * characters with the placeholder brand, D-03), so the page's own title gets 50.
 */
const title = z.string().trim().min(10).max(50);
const text = z.string().trim().min(1);
const toolId = z.string().regex(/^[A-Z]+-\d{2}$/, 'a tool ID from PRD §5, such as ORG-01');

const step = z.object({ name: text.max(60), text });
const faqItem = z.object({ question: text, answer: text });

export const toolSchema = z
  .object({
    /** Tool ID; the file name must be the same ID. */
    tool: toolId,
    category: z.enum(CATEGORIES),
    /** H1 and the link text everywhere the tool is linked (home, footer, related tools). */
    name: text.max(40),
    title,
    description,
    /** One sentence under the H1. Also the tool's line in related-tool lists and llms.txt. */
    lead: text.max(160),
    /** "How it works": exactly three steps (design.md §7). */
    steps: z.array(step).length(3),
    features: z.array(step).min(3).max(8),
    tips: z.array(text).min(2).max(6),
    /** PRD §6.7: 4–6 questions, shown on the page and in its FAQPage JSON-LD. */
    faq: z.array(faqItem).min(4).max(6),
    /** Tool IDs; each needs a tool page. */
    related: z.array(toolId).min(1).max(6),
    /** What happens to the person's files with this tool: must stay accurate and provable (design.md §7). */
    privacy: text,
    /**
     * Placeholder copy (`pnpm new:tool`, P1-24): the build has no page for the tool and lists it
     * nowhere until this line is removed. Only the source locale's entry decides (`content.ts`).
     */
    draft: z.literal(true).optional(),
  })
  .strict();
export type ToolContent = z.infer<typeof toolSchema>;

export const formatSchema = z
  .object({
    /** Lowercase format names as they appear in the URL: `/convert/{from}-to-{to}/`. */
    from: z.string().regex(/^[a-z0-9]+$/),
    to: z.string().regex(/^[a-z0-9]+$/),
    /** The tool the page opens, with the format already chosen (PRD §6.7); it needs a tool page. */
    tool: toolId,
    title,
    description,
    heading: text.max(60),
    lead: text.max(160),
    steps: z.array(step).length(3),
    faq: z.array(faqItem).max(6).default([]),
  })
  .strict();
export type FormatContent = z.infer<typeof formatSchema>;

/** Guides are Markdown: this is their frontmatter; the body is the article. */
export const guideSchema = z
  .object({
    title,
    description,
    /** The guide's H1. */
    heading: text.max(80),
    lead: text.max(200),
    /** Tools the guide covers: linked from the guide, and the guide is linked from their pages. */
    tools: z.array(toolId).min(1),
    /** Last meaningful change, shown on the page and used for `dateModified`. */
    updated: z.coerce.date(),
  })
  .strict();
export type GuideContent = z.infer<typeof guideSchema>;

/** The site FAQ page (`/{locale}/faq/`): one entry per locale, named `site`. */
export const faqSchema = z
  .object({
    description,
    lead: text.max(200),
    groups: z
      .array(z.object({ heading: text.max(60), items: z.array(faqItem).min(1) }).strict())
      .min(1),
  })
  .strict();
export type FaqContent = z.infer<typeof faqSchema>;

/**
 * "AnyPDF vs X" pages: PRD §6.7 allows them only after a legal review, so the schema asks for one.
 * The body is Markdown.
 */
export const comparisonSchema = z
  .object({
    title,
    description,
    heading: text.max(80),
    lead: text.max(200),
    legalReview: z.object({ date: z.coerce.date(), by: text }).strict(),
  })
  .strict();
export type ComparisonContent = z.infer<typeof comparisonSchema>;
