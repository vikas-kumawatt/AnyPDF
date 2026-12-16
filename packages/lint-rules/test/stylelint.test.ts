import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import stylelint from 'stylelint';
import { describe, expect, it } from 'vitest';

import { REPO } from '../src/shared.ts';
import { expectations, pairs } from './expectations.ts';

/**
 * P1-28 acceptance: each Stylelint token guard has a failing fixture, linted with the repository's
 * own stylelint.config.js under the name of a real stylesheet (the fixtures folder itself is in
 * `ignoreFiles`, so `pnpm lint:css` doesn't fail on it).
 */
const TOKEN_RULES = new Set([
  'anypdf/token-only',
  'scale-unlimited/declaration-strict-value',
  'property-disallowed-list',
  'declaration-property-value-disallowed-list',
]);

async function lint(fixture: string, as: string): Promise<{ got: string[]; want: string[] }> {
  const code = readFileSync(join(import.meta.dirname, 'fixtures', fixture), 'utf8');
  const { results } = await stylelint.lint({
    code,
    codeFilename: join(REPO, as),
    configFile: join(REPO, 'stylelint.config.js'),
    cwd: REPO,
  });
  const failed = new Map<number, string[]>();
  for (const w of results[0]?.warnings ?? []) {
    if (!TOKEN_RULES.has(w.rule)) continue;
    failed.set(w.line, [...(failed.get(w.line) ?? []), w.rule]);
  }
  return { got: pairs(failed), want: pairs(expectations(code)) };
}

describe('Stylelint token rules (stylelint.config.js)', () => {
  it('fail every raw value in the CSS fixture, and nothing else', async () => {
    const { got, want } = await lint('raw-values.css', 'packages/ui/src/ui.css');
    expect(want.length).toBeGreaterThan(25);
    expect(got).toEqual(want);
  });

  it('apply to the app stylesheets too', async () => {
    const { got, want } = await lint('raw-values.css', 'apps/web/src/styles/base.css');
    expect(got).toEqual(want);
  });

  it('allow tokens and the structural literals of packages/ui/README.md', async () => {
    const { got } = await lint('allowed.css', 'packages/ui/src/ui.css');
    expect(got).toEqual([]);
  });

  it('report the reason, not only the rule', async () => {
    const code = '.x { color: var(--color-gray-500); padding: var(--spacing-4); }';
    const { results } = await stylelint.lint({
      code,
      codeFilename: join(REPO, 'packages/ui/src/ui.css'),
      configFile: join(REPO, 'stylelint.config.js'),
    });
    const texts = (results[0]?.warnings ?? []).map((w) => w.text);
    expect(texts.join('\n')).toMatch(/Primitive token --color-gray-500/);
    expect(texts.join('\n')).toMatch(/--spacing-4 is not a design token/);
  });
});
