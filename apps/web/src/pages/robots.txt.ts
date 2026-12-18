import type { APIRoute } from 'astro';
import { robotsTxt } from '../site/crawl-files.ts';
import { siteLocales } from '../site/locales.ts';

/** /robots.txt (P1-29): see src/site/crawl-files.ts. */
export const GET: APIRoute = () =>
  new Response(robotsTxt(siteLocales()), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
