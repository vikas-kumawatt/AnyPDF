import { PUBLIC_LOCALES } from '@anypdf/i18n';
import type { APIRoute } from 'astro';
import { llmsTxt } from '../site/crawl-files.ts';
import { DEFAULT_LOCALE } from '../site/locales.ts';

/** /llms.txt (P1-29, PRD §6.7 "AI and LLM discoverability"): see src/site/crawl-files.ts. */
export const GET: APIRoute = () =>
  new Response(llmsTxt(DEFAULT_LOCALE, PUBLIC_LOCALES), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
