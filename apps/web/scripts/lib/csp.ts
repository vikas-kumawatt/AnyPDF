import { createHash } from 'node:crypto';

/**
 * CSP hashing for the built site (ADR-0001 §4, architecture §8). Astro emits a few inline scripts (the
 * island runtime and one per hydration directive) and one inline <style> for <astro-island>. The
 * header CSP allows them by hash; 'unsafe-inline' is never added.
 */

export interface InlineFindings {
  /** Bodies of inline <script> elements that execute (everything except JSON data blocks). */
  scripts: string[];
  /** Bodies of inline <style> elements. */
  styles: string[];
  /** Opening tags that carry a style="" attribute. These are not allowed (see ADR-0001 §6). */
  styleAttributes: string[];
}

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const STYLE_RE = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
const ATTR_RE = (name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
// An opening tag with a style attribute. Script and style bodies are removed before this runs.
const STYLE_ATTR_RE = /<[a-zA-Z][\w:-]*\b[^>]*?\sstyle\s*=[^>]*>/g;

function attr(attrs: string, name: string): string | undefined {
  const m = ATTR_RE(name).exec(attrs);
  if (!m) return undefined;
  return m[1] ?? m[2] ?? m[3];
}

/** A JSON data block (JSON-LD and similar) does not execute and needs no hash. */
function isExecutable(attrs: string): boolean {
  const type = attr(attrs, 'type');
  if (type === undefined || type.trim() === '') return true;
  return !/json$/i.test(type.trim());
}

export function findInline(html: string): InlineFindings {
  const scripts: string[] = [];
  const styles: string[] = [];
  for (const m of html.matchAll(SCRIPT_RE)) {
    const attrs = m[1] ?? '';
    if (attr(attrs, 'src') !== undefined) continue;
    if (isExecutable(attrs)) scripts.push(m[2] ?? '');
  }
  for (const m of html.matchAll(STYLE_RE)) styles.push(m[1] ?? '');
  const tagsOnly = html
    .replace(SCRIPT_RE, '<script></script>')
    .replace(STYLE_RE, '<style></style>');
  const styleAttributes = [...tagsOnly.matchAll(STYLE_ATTR_RE)].map((m) => m[0]);
  return { scripts, styles, styleAttributes };
}

/** CSP hash source for an inline element body: 'sha256-<base64>' over its exact UTF-8 text. */
export function cspHash(body: string): string {
  return `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;
}

/**
 * Adds hash sources to one directive of a CSP value. Existing sources are kept; hashes are sorted so
 * the output is stable across builds.
 */
export function addSources(csp: string, directive: string, sources: Iterable<string>): string {
  const extra = [...new Set(sources)].sort();
  if (extra.length === 0) return csp;
  const parts = csp.split(';').map((p) => p.trim());
  const index = parts.findIndex((p) => p.split(/\s+/)[0] === directive);
  if (index === -1) throw new Error(`CSP has no ${directive} directive`);
  const existing = (parts[index] ?? '').split(/\s+/);
  const merged = [...existing, ...extra.filter((s) => !existing.includes(s))];
  if (merged.includes("'unsafe-inline'"))
    throw new Error(`${directive} must never allow 'unsafe-inline'`);
  parts[index] = merged.join(' ');
  return parts.filter((p) => p !== '').join('; ');
}

/**
 * Sources a production CSP must never contain (PRD §6.3, ADR-0001 §4). The dev server relaxes
 * style-src with 'unsafe-inline' (scripts/lib/dev-headers.ts); this check keeps that, or any other
 * loosening, out of dist/_headers. Schemes and wildcards would let requests leave the origin.
 */
export const FORBIDDEN_SOURCES = [
  "'unsafe-inline'",
  "'unsafe-eval'",
  "'unsafe-hashes'",
  "'strict-dynamic'",
  '*',
  'http:',
  'https:',
  'ws:',
  'wss:',
] as const;

/** Throws if a CSP meant for production contains a forbidden source or lacks Trusted Types. */
export function assertProductionCsp(csp: string): void {
  const problems: string[] = [];
  for (const part of csp.split(';')) {
    const [name = '', ...sources] = part.trim().split(/\s+/);
    for (const source of sources) {
      if ((FORBIDDEN_SOURCES as readonly string[]).includes(source) || source.startsWith('*.'))
        problems.push(`${name} ${source}`);
    }
  }
  if (!/(^|;)\s*require-trusted-types-for 'script'\s*(;|$)/.test(csp))
    problems.push("require-trusted-types-for 'script' is missing");
  if (problems.length > 0)
    throw new Error(`Production CSP is weaker than PRD §6.3 allows: ${problems.join(', ')}`);
}
