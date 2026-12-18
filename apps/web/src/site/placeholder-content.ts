/**
 * TODO(P1-31): PLACEHOLDER. Tool, format-pair, guide and comparison entries come from Content
 * Collections (architecture §3) and the tool registry (P1-10). These few sample entries exist only so
 * that every route kind in design.md §3 has a page to render and test. Tool slugs are localised by
 * `packages/i18n/slugs/{locale}.json` (P1-19); guide and comparison slugs are the same in every locale.
 */
export interface ToolEntry {
  /** Tool ID from PRD §5 (e.g. ORG-01). Its slug per locale is in packages/i18n/slugs/. */
  readonly id: string;
}

export const TOOLS: readonly ToolEntry[] = [{ id: 'ORG-01' }, { id: 'ORG-06' }, { id: 'OPT-01' }];

export interface FormatPair {
  readonly from: string;
  readonly to: string;
}

export const FORMAT_PAIRS: readonly FormatPair[] = [{ from: 'heic', to: 'pdf' }];

export const GUIDES: readonly { readonly slug: string }[] = [{ slug: 'sample-guide' }];

export const COMPARISONS: readonly { readonly slug: string }[] = [{ slug: 'sample-comparison' }];
