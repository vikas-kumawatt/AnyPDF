/**
 * Output file names (PRD R-C10): sensible by default (`report-merged.pdf`), with a pattern the person
 * can change per tool, safe on every file system, and never two outputs with the same name (memory.md
 * quick rule 8: a ZIP or a folder must not overwrite one output with another).
 *
 * Pattern tokens: `{name}` the input's name without its extension, `{suffix}` the tool's word
 * (`merged`), `{n}` the output's number (1, 2, …), `{date}` today as YYYY-MM-DD. The extension is
 * added from the output's type; a pattern never sets it.
 */

export const NAME_TOKENS = ['name', 'suffix', 'n', 'date'] as const;
export type NameToken = (typeof NAME_TOKENS)[number];

/** The default pattern for a tool whose outputs are numbered (`many`) or not. */
export function defaultPattern(numbered: boolean): string {
  return numbered ? '{name}-{suffix}-{n}' : '{name}-{suffix}';
}

const TOKEN_RE = /\{([^{}]*)\}/g;
const MAX_PATTERN = 120;
/** Leaves room for " (999)" and an extension under the usual 255-byte limit. */
const MAX_BASE = 180;

export type PatternProblem = 'empty' | 'too-long' | 'unknown-token' | 'unbalanced';

/** Checks a pattern the person typed. `undefined` means it is fine. */
export function patternProblem(pattern: string): PatternProblem | undefined {
  if (pattern.trim() === '') return 'empty';
  if (pattern.length > MAX_PATTERN) return 'too-long';
  for (const match of pattern.matchAll(TOKEN_RE)) {
    if (!(NAME_TOKENS as readonly string[]).includes(match[1] ?? '')) return 'unknown-token';
  }
  if (/[{}]/.test(pattern.replace(TOKEN_RE, ''))) return 'unbalanced';
  return undefined;
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'text/plain': '.txt',
};

/** The extension for a MIME type (with the dot), or '' when unknown. */
export function extensionFor(type: string): string {
  return EXTENSIONS[type] ?? '';
}

/** A file's name without its last extension (`a.b.pdf` → `a.b`; `.pdf` → `.pdf`). */
export function baseName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

// Windows device names, which no file may be called whatever its extension.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Makes a name safe on Windows, macOS, Linux, Android and in a ZIP: no path separators, no
 * characters Windows forbids, no control characters, no leading or trailing dots or spaces, not a
 * device name, and not too long. Returns `fallback` if nothing is left.
 */
export function sanitizeBaseName(base: string, fallback = 'file'): string {
  let out = base
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  if (RESERVED.test(out)) out = `_${out}`;
  if (out.length > MAX_BASE) out = Array.from(out).slice(0, MAX_BASE).join('').trimEnd();
  return out === '' ? fallback : out;
}

export interface NameParts {
  /** The input file name the output comes from (its extension is dropped). */
  readonly inputName: string;
  readonly suffix: string;
  /** 1-based number of this output. */
  readonly n: number;
  readonly type: string;
  /** Overrides the extension from `type` (with the dot). */
  readonly extension?: string | undefined;
  readonly date?: Date;
}

/** Applies a pattern. An invalid pattern falls back to the default, so a run never fails on a name. */
export function outputName(pattern: string, parts: NameParts): string {
  const usable = patternProblem(pattern) === undefined ? pattern : defaultPattern(false);
  const date = parts.date ?? new Date();
  const values: Record<NameToken, string> = {
    name: baseName(parts.inputName),
    suffix: parts.suffix,
    n: String(parts.n),
    date: `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
  };
  const base = usable.replace(TOKEN_RE, (_, token: string) => values[token as NameToken]);
  return sanitizeBaseName(base) + (parts.extension ?? extensionFor(parts.type));
}

/**
 * Makes names unique without overwriting: the second `a.pdf` becomes `a (2).pdf`, then `a (3).pdf`.
 * Compared without case, because Windows and macOS file systems ignore case (`A.pdf` = `a.pdf`).
 * `taken` holds names already present (in a folder the person picked).
 */
export function uniqueNames(names: readonly string[], taken: Iterable<string> = []): string[] {
  const used = new Set<string>();
  for (const name of taken) used.add(name.toLowerCase());
  return names.map((name) => {
    let candidate = name;
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 2; used.has(candidate.toLowerCase()); i++)
      candidate = `${stem} (${String(i)})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
