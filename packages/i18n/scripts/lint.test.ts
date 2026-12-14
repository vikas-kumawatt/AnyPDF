import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * P1-19 acceptance "literal strings fail CI": the repository's ESLint config (run by `pnpm lint` in
 * the CI quality job) rejects literal user-visible text in island (.tsx) and Astro (.astro) code.
 */
const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const eslint = new ESLint({ cwd: repo });

/**
 * Type-aware rules need a file the TypeScript project knows, so the probe code is linted under the
 * path of a real island. lintText() only reads the text given here; nothing is written.
 */
const ISLAND = 'apps/web/src/islands/ToolApp.tsx';

async function ruleIds(code: string, file: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(repo, file) });
  return (result?.messages ?? []).map((m) => `${m.ruleId ?? 'parse'}: ${m.message}`);
}

describe('no literal strings (eslint.config.js)', () => {
  it('fails literal JSX text and visible attributes in an island', async () => {
    const ids = await ruleIds(
      `export function X() {\n  return <p title="Open">Hello world</p>;\n}\n`,
      ISLAND,
    );
    expect(ids.some((m) => m.startsWith('i18next/no-literal-string'))).toBe(true);
    expect(ids.some((m) => m.startsWith('no-restricted-syntax: User-visible text'))).toBe(true);
  });

  it('fails literal text in an Astro template', async () => {
    const ids = await ruleIds(
      `---\nconst a = 1;\n---\n<p>Hello world</p>\n<img src="/x.svg" alt="A picture" />\n`,
      'apps/web/src/components/LiteralProbe.astro',
    );
    expect(ids.filter((m) => /User-visible text|disallow literal|t\(\)/.test(m))).toHaveLength(2);
  });

  it('allows t() calls, numbers, symbols and the brand name', async () => {
    const ids = await ruleIds(
      `declare const t: (k: string) => string;\nexport function X() {\n  return (\n    <p aria-label={t('a.b')}>\n      {t('a.c')}\n      <span>42</span>\n      <span>·</span>\n      <b>AnyPDF</b>\n    </p>\n  );\n}\n`,
      ISLAND,
    );
    expect(ids.filter((m) => m.includes('literal') || m.includes('User-visible'))).toEqual([]);
  });

  it('fails physical left/right utilities', async () => {
    const ids = await ruleIds(
      `export function X() {\n  return <div className="ml-2 text-left" />;\n}\n`,
      ISLAND,
    );
    expect(ids.some((m) => m.includes('logical utilities'))).toBe(true);
  });
});
