/**
 * Reads the expectations written into a fixture: a line with `expect: rule-a rule-b` must fail with
 * each rule named, and `expect-line:` (for templates, where a comment can't share the line) names
 * the line above it.
 */
export function expectations(source: string): Map<number, string[]> {
  const out = new Map<number, string[]>();
  source.split('\n').forEach((line, i) => {
    const m = /expect(-line)?:\s*([\w@/-]+(?:\s+[\w@/-]+)*)/.exec(line);
    if (!m?.[2]) return;
    const rules = m[2].split(/\s+/).filter((r) => r.includes('/') || r.includes('-list'));
    out.set(m[1] ? i : i + 1, rules);
  });
  return out;
}

/** `line: rule` strings, sorted, for comparing what failed with what should. */
export function pairs(map: Map<number, string[]>): string[] {
  return [...map]
    .flatMap(([line, rules]) => [...new Set(rules)].map((r) => `${String(line)}: ${r}`))
    .sort();
}
