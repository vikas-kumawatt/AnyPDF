/**
 * A small reader for Cloudflare Pages `_headers` files, used by the post-build step and by the local
 * server that e2e tests run against (scripts/serve.ts). It follows the documented behaviour that
 * matters to us (Inferred from the Cloudflare docs, see memory.md 2026-12-09): every matching rule
 * applies, in file order; values set twice are joined with ", "; "! Name" detaches a header set by an
 * earlier rule; `*` is a splat and `:name` a placeholder for one path segment. Rules for absolute URLs
 * (https://…) only apply on that host and are skipped locally.
 */

export interface HeaderRule {
  pattern: string;
  /** Lines in order: [name, value] to set, or [name, null] to detach. */
  entries: [string, string | null][];
}

export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | undefined;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: raw.trim(), entries: [] };
      rules.push(current);
      continue;
    }
    if (!current) throw new Error(`Header line before any path: ${raw}`);
    const line = raw.trim();
    if (line.startsWith('!')) {
      current.entries.push([line.slice(1).trim(), null]);
      continue;
    }
    const colon = line.indexOf(':');
    if (colon === -1) throw new Error(`Malformed header line: ${raw}`);
    current.entries.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return rules;
}

export function patternToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern.charAt(i);
    if (ch === '*') {
      re += '.*';
    } else if (ch === ':') {
      const name = /^:[A-Za-z]\w*/.exec(pattern.slice(i));
      if (name) {
        re += '[^/]+';
        i += name[0].length - 1;
      } else {
        re += ':';
      }
    } else {
      re += ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

/** Headers for a request path. Keys are lower-cased. */
export function headersFor(rules: HeaderRule[], path: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const rule of rules) {
    if (/^https?:\/\//.test(rule.pattern)) continue;
    if (!patternToRegExp(rule.pattern).test(path)) continue;
    for (const [name, value] of rule.entries) {
      const key = name.toLowerCase();
      if (value === null) {
        out.delete(key);
      } else {
        const prev = out.get(key);
        out.set(key, prev === undefined ? value : `${prev}, ${value}`);
      }
    }
  }
  return out;
}
