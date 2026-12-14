/**
 * TODO(P1-31): PLACEHOLDER. Tool, format-pair, guide and comparison entries come from Content
 * Collections (architecture §3) and the tool registry (P1-10); localised slugs come from
 * `packages/i18n/slugs/{locale}.json` (P1-19). These few sample entries exist only so that every
 * route kind in design.md §3 has a page to render and test. The same slug is used in every locale.
 */
export interface ToolEntry {
  /** Tool ID from PRD §5 (e.g. ORG-01). */
  readonly id: string;
  /** TODO(P1-19): per-locale slugs. */
  readonly slug: string;
}

export const TOOLS: readonly ToolEntry[] = [
  { id: 'ORG-01', slug: 'merge-pdf' },
  { id: 'OPT-01', slug: 'compress-pdf' },
];

export interface FormatPair {
  readonly from: string;
  readonly to: string;
}

export const FORMAT_PAIRS: readonly FormatPair[] = [{ from: 'heic', to: 'pdf' }];

export const GUIDES: readonly { readonly slug: string }[] = [{ slug: 'sample-guide' }];

export const COMPARISONS: readonly { readonly slug: string }[] = [{ slug: 'sample-comparison' }];

export function getTool(slug: string): ToolEntry {
  const found = TOOLS.find((t) => t.slug === slug);
  if (!found) throw new Error(`Unknown tool slug: ${slug}`);
  return found;
}
