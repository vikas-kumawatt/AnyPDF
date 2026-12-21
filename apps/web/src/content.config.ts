/**
 * Content collections (P1-31, architecture §5): one folder per collection under `src/content/`, one
 * subfolder per locale code (`en`, `pt-BR`, …), one file per page. Schemas: `src/site/content-schema.ts`.
 * Which locale needs which entry, and the fallback to English: `src/site/content.ts`.
 *
 * Entry IDs are the path without its extension (`en/ORG-01`), not Astro's default slug, so the locale
 * and the key keep their case (tool IDs are upper case, `pt-BR` has a capital).
 */
import { defineCollection } from 'astro/content/config';
import { glob } from 'astro/loaders';
import {
  comparisonSchema,
  faqSchema,
  formatSchema,
  guideSchema,
  toolSchema,
} from './site/content-schema.ts';

const generateId = ({ entry }: { entry: string }): string => entry.replace(/\.(?:ya?ml|md)$/, '');
const data = (name: string) =>
  glob({ base: `./src/content/${name}`, pattern: '*/*.yaml', generateId });
const markdown = (name: string) =>
  glob({ base: `./src/content/${name}`, pattern: '*/*.md', generateId });

export const collections = {
  tools: defineCollection({ loader: data('tools'), schema: toolSchema }),
  formats: defineCollection({ loader: data('formats'), schema: formatSchema }),
  guides: defineCollection({ loader: markdown('guides'), schema: guideSchema }),
  faq: defineCollection({ loader: data('faq'), schema: faqSchema }),
  comparisons: defineCollection({ loader: markdown('comparisons'), schema: comparisonSchema }),
};
