import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { REPO } from '../src/shared.ts';
import { expectations, pairs } from './expectations.ts';

/**
 * P1-28 acceptance: each ESLint token guard has a failing fixture. The fixtures are linted with the
 * repository's own eslint.config.js (what `pnpm lint` runs in CI), under the path of a real file so
 * the type-aware rules work and the token rules' file globs apply (memory.md 2026-12-14, "Lint
 * traps"). lintText() reads only the text given; nothing is written.
 */
const eslint = new ESLint({ cwd: REPO });
const TOKEN_RULES = /^(anypdf|tailwindcss)\//;

async function lint(fixture: string, as: string): Promise<{ got: string[]; want: string[] }> {
  const source = readFileSync(join(import.meta.dirname, 'fixtures', fixture), 'utf8');
  const [result] = await eslint.lintText(source, { filePath: join(REPO, as) });
  const failed = new Map<number, string[]>();
  for (const m of result?.messages ?? []) {
    if (m.fatal) throw new Error(`${fixture}:${String(m.line)} ${m.message}`);
    if (!m.ruleId || !TOKEN_RULES.test(m.ruleId)) continue;
    failed.set(m.line, [...(failed.get(m.line) ?? []), m.ruleId]);
  }
  return { got: pairs(failed), want: pairs(expectations(source)) };
}

describe('ESLint token rules (eslint.config.js)', () => {
  it('fail every raw value in the TSX fixture, and nothing else', async () => {
    const { got, want } = await lint('raw-values.tsx', 'packages/ui/src/components/Button.tsx');
    expect(want.length).toBeGreaterThan(15);
    expect(got).toEqual(want);
  });

  it('fail raw values in an Astro template', async () => {
    const { got, want } = await lint(
      'raw-values.astro',
      'apps/web/src/components/TokenProbe.astro',
    );
    expect(want.length).toBe(4);
    expect(got).toEqual(want);
  });

  it('allow token utilities, cssVar() and logical properties', async () => {
    const { got } = await lint('allowed.tsx', 'packages/ui/src/components/Button.tsx');
    expect(got).toEqual([]);
  });

  it('cover apps/*/src too', async () => {
    const { got } = await lint('raw-values.tsx', 'apps/web/src/islands/ToolApp.tsx');
    expect(got.length).toBeGreaterThan(15);
  });
});
