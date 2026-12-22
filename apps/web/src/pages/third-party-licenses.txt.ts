import type { APIRoute } from 'astro';
import { thirdParty } from 'virtual:anypdf/third-party';
import { thirdPartyText } from '../../scripts/lib/third-party-text.ts';

/**
 * /third-party-licenses.txt (ADR-0003 §7, P1-18): every component the build ships, then each licence
 * and notice text verbatim. Rendered from the same data as the licences page.
 */
export const GET: APIRoute = () =>
  new Response(thirdPartyText(thirdParty), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
