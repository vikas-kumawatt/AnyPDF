/**
 * CI grep guard (P1-28, ADR-0007 §3 point 6 and §6 question 1): font names and colour literals
 * appear only in `packages/tokens/`. Scope, decided in P1-28 and recorded in ADR-0007 §6:
 *  - scanned: the shipped source, `apps/<app>/src/` and `packages/<package>/src/`, every file
 *    type (TS, TSX, Astro, CSS, JSON, SVG, HTML);
 *  - not scanned: `packages/tokens/` (the one home of these values), `packages/lint-rules/` (the
 *    guards spell out what they detect), tests and test fixtures
 *    (`*.test.*`, `*.spec.*`, `test/`, `fixtures/`: they check token values and are never shipped),
 *    docs and Markdown, the font manifest and licence texts (they live in packages/tokens), generated
 *    output (`dist/`, `public/` assets written by `pnpm run brand` from the tokens), and build tools
 *    outside `src/` (tools-cli, bench, e2e, scripts).
 * The linters cover the same ground file by file; this guard also catches file types they don't
 * read and a lint rule that someone turns off.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { COLOUR_FUNCTION, HEX_COLOUR, REPO, designFamilyStems, knownFontNames } from './shared.ts';

/** Shipped source folders: `apps/<app>/src/` and `packages/<package>/src/`. */
export const SCOPE = /^(?:apps|packages)\/[^/]+\/src\//;

/** Paths inside SCOPE that are not checked, with the reason. */
export const EXCLUDED: { pattern: RegExp; why: string }[] = [
  { pattern: /^packages\/tokens\//, why: 'the token package is where these values live' },
  {
    pattern: /^packages\/lint-rules\//,
    why: 'the guards themselves: they must spell out the colour formats and font names they detect',
  },
  { pattern: /\.(test|spec)\.[cm]?[jt]sx?$/, why: 'tests check token values; never shipped' },
  { pattern: /(^|\/)(test|tests|fixtures|__fixtures__)\//, why: 'test data' },
  { pattern: /\.md$/, why: 'documentation' },
  { pattern: /\.(woff2?|ttf|otf|png|jpe?g|gif|webp|avif|ico|wasm|pdf)$/i, why: 'binary' },
];

/** Whether the guard checks this path (relative to the repository root, `/`-separated). */
export function inScope(path: string): boolean {
  return SCOPE.test(path) && !EXCLUDED.some((e) => e.pattern.test(path));
}

/**
 * The ADR-0007 terms: the first word of each design family's name and upstream name (so any
 * family of the same name, in any spelling of the rest), and every family the token build names
 * (the renamed heading face, the fallback faces, the Noto script fonts, the local fonts the fallbacks
 * alias). Read from the token package, so this file names no font and passes its own guard.
 */
export function fontPattern(): RegExp {
  const names = [...designFamilyStems(), ...knownFontNames()].map((n) =>
    n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  return new RegExp(`(?<![\\w-])(?:${names.join('|')})(?![\\w-])`, 'i');
}

export interface Finding {
  file: string;
  line: number;
  kind: 'font name' | 'colour literal';
  match: string;
}

/** Scans one file's text. */
export function scanText(file: string, text: string, fonts = fontPattern()): Finding[] {
  const findings: Finding[] = [];
  text.split('\n').forEach((line, i) => {
    const font = fonts.exec(line);
    if (font) findings.push({ file, line: i + 1, kind: 'font name', match: font[0] });
    const colour = HEX_COLOUR.exec(line) ?? COLOUR_FUNCTION.exec(line);
    if (colour) findings.push({ file, line: i + 1, kind: 'colour literal', match: colour[0] });
  });
  return findings;
}

/** Tracked files in scope, relative to the repository root. */
export function filesInScope(cwd = REPO): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', 'apps', 'packages'], {
    cwd,
    encoding: 'utf8',
  });
  return out.split('\0').filter((f) => f && inScope(f));
}

/** Every finding in the repository (or in `files`, relative to `cwd`). */
export function scan(files = filesInScope(), cwd = REPO): Finding[] {
  const fonts = fontPattern();
  return files.flatMap((f) => scanText(f, readFileSync(join(cwd, f), 'utf8'), fonts));
}

export function format(findings: Finding[]): string {
  return findings
    .map(
      (f) =>
        `${f.file}:${String(f.line)}: ${f.kind} "${f.match}": only packages/tokens may contain it (ADR-0007 §3 point 6)`,
    )
    .join('\n');
}
