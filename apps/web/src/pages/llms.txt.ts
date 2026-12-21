import { PUBLIC_LOCALES } from '@anypdf/i18n';
import type { APIRoute } from 'astro';
import { localeContent } from '../site/content-store.ts';
import { llmsTxt } from '../site/crawl-files.ts';
import { DEFAULT_LOCALE } from '../site/locales.ts';

/** /llms.txt (P1-29, PRD §6.7 "AI and LLM discoverability"): see src/site/crawl-files.ts. */
export const GET: APIRoute = async () =>
  new Response(llmsTxt(await localeContent(DEFAULT_LOCALE), PUBLIC_LOCALES), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
