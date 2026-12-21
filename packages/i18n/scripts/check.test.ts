import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkI18n } from './check-lib.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let tmp = '';

/** A copy of the package's locales/ and slugs/ with one file changed. */
function fixture(files: Record<string, unknown>): string {
  tmp = mkdtempSync(join(tmpdir(), 'i18n-check-'));
  cpSync(join(root, 'locales'), join(tmp, 'locales'), { recursive: true });
  cpSync(join(root, 'slugs'), join(tmp, 'slugs'), { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(tmp, path)), { recursive: true });
    writeFileSync(join(tmp, path), JSON.stringify(content));
  }
  return tmp;
}

afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = '';
});

describe('i18n:check', () => {
  it('passes on the repository catalogues (pending locales only warn)', () => {
    const { errors, warnings } = checkI18n(root);
    expect(errors).toEqual([]);
    expect(warnings.some((w) => w.startsWith('es:'))).toBe(true);
  });

  it('fails on a changed placeholder, an unknown key and broken ICU', () => {
    const { errors } = checkI18n(
      fixture({
        'locales/es/pages.json': {
          convert: { open: 'Abrir {herramienta}' },
          guide: { tools: '{oops' },
          nope: 'x',
        },
      }),
    );
    expect(errors.join('\n')).toMatch(/es pages\.convert\.open: arguments .*differ/);
    expect(errors.join('\n')).toMatch(/es pages\.guide\.tools: invalid ICU message/);
    expect(errors.join('\n')).toMatch(/es pages\.nope: not in the English catalogue/);
  });

  it('fails on a plural without the categories the locale needs', () => {
    const { errors } = checkI18n(
      fixture({
        'locales/ar/app.json': {
          toolApp: { files: '{count, plural, one {ملف} other {ملفات}}' },
        },
      }),
    );
    expect(errors.join('\n')).toMatch(/ar app\.toolApp\.files: plural \{count\} lacks .*two/);
  });

  it('fails on files for unknown locales or pseudo-locales, and bad slugs', () => {
    const { errors } = checkI18n(
      fixture({
        'locales/pt-br/common.json': {},
        'locales/en-XA/common.json': {},
        'slugs/fr.json': { 'ORG-01': 'fusionner-pdf', 'OPT-01': 'fusionner-pdf' },
      }),
    );
    const all = errors.join('\n');
    expect(all).toMatch(/locales\/pt-br\/: not a locale/);
    expect(all).toMatch(/locales\/en-XA\/: pseudo-locales are generated/);
    expect(all).toMatch(/share the slug "fusionner-pdf"/);
  });
});
