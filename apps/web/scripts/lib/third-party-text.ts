/**
 * The text of /third-party-licenses.txt (ADR-0003 §7, P1-18), from the data scripts/lib/third-party.ts
 * collects. Pure: no file system, so the endpoint and tests import it without the collector.
 */
import type { ThirdParty } from './third-party.ts';

const RULE = '='.repeat(78);

/** The plain-text file: every component, then every licence and notice text verbatim. ASCII rules. */
export function thirdPartyText(data: ThirdParty): string {
  const out: string[] = [
    'AnyPDF: third-party licences',
    '',
    'Every component this build of AnyPDF ships that others wrote, with its licence and notices,',
    'collected when the site was built (docs/adr/0003-licence-and-engine-policy.md, section 7).',
    '',
  ];
  for (const n of data.notices) {
    out.push(RULE, `${n.name} ${n.version}`, `Kind: ${n.kind}`, `Licence: ${n.spdx}`);
    if (n.detail !== undefined)
      out.push(n.kind === 'pack' ? `Pack: ${n.detail}` : `Published as: ${n.detail}`);
    for (const c of n.copyright) out.push(`Copyright: ${c}`);
    if (n.source !== undefined) out.push(`Source: ${n.source}`);
    if (n.modification !== undefined) out.push(`Modified: ${n.modification}`);
    for (const t of [...n.notices, ...n.licences]) out.push('', `--- ${t.file} ---`, '', t.text);
    out.push('');
  }
  return `${out.join('\n')}\n`;
}
