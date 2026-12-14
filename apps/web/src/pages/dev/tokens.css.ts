import type { APIRoute } from 'astro';
import { devTokensCss } from '../../site/dev-tokens.ts';

/** /dev/tokens.css: the per-token preview rules for /dev/tokens/ (see site/dev-tokens.ts). */
export const GET: APIRoute = () =>
  new Response(devTokensCss(), { headers: { 'Content-Type': 'text/css; charset=utf-8' } });
