import { describe, expect, it } from 'vitest';
import { check, checkAll, evaluate, loadPolicy, parsePnpmLicenses } from './licenses.mjs';

const policy = loadPolicy();
const dep = (name: string, license: string, version = '1.0.0') => ({ name, version, license });

describe('evaluate', () => {
  it('classifies single IDs, deprecated IDs and aliases', () => {
    expect(evaluate('MIT', policy)).toBe('free');
    expect(evaluate('Apache 2.0', policy)).toBe('free');
    expect(evaluate('MPL-2.0', policy)).toBe('with-care');
    expect(evaluate('GPL-2.0', policy)).toBe('forbidden');
    expect(evaluate('AGPL-3.0-or-later', policy)).toBe('forbidden');
    expect(evaluate('WTFPL-ish', policy)).toBe('unknown');
  });

  it('takes the best option for OR and the worst part for AND', () => {
    expect(evaluate('(MIT OR GPL-3.0-only)', policy)).toBe('free');
    expect(evaluate('MIT AND GPL-3.0-only', policy)).toBe('forbidden');
    expect(evaluate('(MPL-2.0 OR GPL-2.0) AND BSD-3-Clause', policy)).toBe('with-care');
    expect(evaluate('Zstd-ish OR BSD-3-Clause', policy)).toBe('free');
  });

  it('keeps the base category after WITH, and a GPL base stays forbidden', () => {
    expect(evaluate('Apache-2.0 WITH LLVM-exception', policy)).toBe('free');
    expect(evaluate('GPL-2.0-only WITH Font-exception-2.0', policy)).toBe('forbidden');
    expect(evaluate('MIT WITH Made-Up-exception', policy)).toBe('unknown');
  });

  it('treats malformed expressions as unknown', () => {
    expect(evaluate('MIT AND', policy)).toBe('unknown');
    expect(evaluate('(MIT', policy)).toBe('unknown');
    expect(evaluate('', policy)).toBe('unknown');
  });
});

describe('check', () => {
  it('refuses denied packages whatever their metadata says', () => {
    expect(check(dep('mupdf', 'MIT'), policy)).toMatchObject({ ok: false, category: 'forbidden' });
  });

  it('applies verified package overrides', () => {
    expect(check(dep('katex', 'MIT'), policy)).toMatchObject({
      ok: true,
      category: 'with-care',
      license: 'MIT AND OFL-1.1',
    });
  });

  it('requires approval for with-care licences', () => {
    expect(check(dep('some-lgpl-lib', 'LGPL-3.0-only'), policy).ok).toBe(false);
    expect(check(dep('libheif-js', 'LGPL-3.0'), policy).ok).toBe(true);
  });

  it('fails unknown and needs-adr licences', () => {
    expect(check(dep('x', 'Unknown'), policy).ok).toBe(false);
    expect(check(dep('y', 'EPL-2.0'), policy)).toMatchObject({ ok: false, category: 'needs-adr' });
  });
});

describe('parsePnpmLicenses', () => {
  it('flattens pnpm JSON and skips our own workspace packages', () => {
    const raw = JSON.stringify({
      MIT: [{ name: 'fflate', versions: ['0.8.4'], license: 'MIT', paths: [] }],
      Unknown: [{ name: 'mystery', versions: ['1.0.0', '2.0.0'], paths: [] }],
      'Apache-2.0': [{ name: '@anypdf/core', versions: ['0.0.0'], license: 'Apache-2.0' }],
    });
    const deps = parsePnpmLicenses(raw);
    expect(deps).toHaveLength(4);
    const verdicts = checkAll(deps, policy);
    expect(verdicts.map((v) => [v.dep.name, v.ok])).toEqual([
      ['fflate', true],
      ['mystery', false],
      ['mystery', false],
    ]);
  });

  it('accepts the plain-text output pnpm prints when there are no packages', () => {
    expect(parsePnpmLicenses('No licenses in packages found')).toEqual([]);
  });
});
