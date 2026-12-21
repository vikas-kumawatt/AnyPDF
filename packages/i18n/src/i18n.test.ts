import { describe, expect, it } from 'vitest';
import { buildLocaleCatalogue, groupCatalogueFiles } from './catalogue.ts';
import { getCatalogue, getT, islandMessages, slugs } from './catalogues.ts';
import { formatBytes, formatList, formatNumber, pluralCategories, pluralCategory } from './intl.ts';
import {
  LOCALES,
  PUBLIC_LOCALES,
  SOURCE_LOCALE,
  formattingLocale,
  validateLocales,
} from './locales.ts';
import { PSEUDO_EXPANSION, pseudoMessage, pseudoText } from './pseudo.ts';
import { createTranslator, MissingMessageError } from './translator.ts';
import { validateSlugs } from './slugs.ts';

describe('locales.json', () => {
  it('lists the nine v1.0 locales (D-05) and two pseudo-locales, and is valid', () => {
    expect(PUBLIC_LOCALES.map((l) => l.code)).toEqual([
      'en',
      'es',
      'fr',
      'de',
      'pt-BR',
      'ar',
      'hi',
      'zh-Hans',
      'ja',
    ]);
    expect(LOCALES.filter((l) => l.wave === 'pseudo').map((l) => l.code)).toEqual([
      'en-XA',
      'ar-XB',
    ]);
    expect(validateLocales(LOCALES, SOURCE_LOCALE)).toEqual([]);
  });

  it('maps URL segments to BCP 47 codes and hreflang (ADR-0008 §6 question 2)', () => {
    const ptBR = LOCALES.find((l) => l.segment === 'pt-br');
    expect(ptBR).toMatchObject({ code: 'pt-BR', hreflang: 'pt-BR' });
    expect(LOCALES.find((l) => l.segment === 'zh-hans')?.hreflang).toBe('zh-Hans');
  });

  it('rejects a mismatched segment, a non-canonical code and a duplicate', () => {
    const en = LOCALES[0];
    if (!en) throw new Error('no locales');
    const bad = [
      { ...en, code: 'pt-br', hreflang: 'pt-br', segment: 'pt-br' },
      { ...en, code: 'de', hreflang: 'de', segment: 'DE' },
      en,
      en,
    ];
    const problems = validateLocales(bad, 'en');
    expect(problems.join('\n')).toMatch(/should be written pt-BR/);
    expect(problems.join('\n')).toMatch(/segment must be the code in lowercase/);
    expect(problems.join('\n')).toMatch(/duplicate/);
  });
});

describe('translator (i18next + ICU)', () => {
  it('formats ICU arguments and plurals', () => {
    const t = getT('en');
    expect(t('pages.convert.open', { tool: 'Merge PDF' })).toBe('Open Merge PDF');
    expect(t('app.toolApp.files', { count: 0 })).toBe('No files added');
    expect(t('app.toolApp.files', { count: 1 })).toBe('1 file added');
    expect(t('app.toolApp.files', { count: 1234 })).toBe('1,234 files added');
  });

  it('formats numbers inside messages with the locale rules', () => {
    const tr = createTranslator('de', {
      app: { n: '{count, plural, one {# Datei} other {# Dateien}}' },
    });
    expect(tr.t('app.n' as never, { count: 1234 })).toBe('1.234 Dateien');
  });

  it('throws on a missing key instead of printing it', () => {
    const tr = createTranslator('en', { common: {} });
    expect(() => tr.t('common.nav.home')).toThrow(MissingMessageError);
    expect(tr.has('common.nav.home')).toBe(false);
  });

  it('falls back to English for a pending locale and says which keys', () => {
    const files = groupCatalogueFiles({
      '../locales/en/common.json': { a: 'A', b: 'B' },
      '../locales/en/pages.json': {},
      '../locales/en/tools.json': {},
      '../locales/en/app.json': {},
      '../locales/en/ui.json': {},
      '../locales/en/errors.json': {},
      '../locales/es/common.json': { a: 'Á', stray: 'x' },
    });
    const es = buildLocaleCatalogue(files, 'es');
    expect(es.messages.common).toEqual({ a: 'Á', b: 'B' });
    expect(es.fallbackKeys).toEqual(['common.b']);
  });

  it('serves every locale, falling back to English', () => {
    for (const l of LOCALES) {
      const t = getT(l.code);
      expect(t('common.nav.home').length).toBeGreaterThan(0);
    }
    expect(getT('ja')('common.nav.home')).toBe('Home');
    expect(getCatalogue('ja').fallbackKeys.length).toBe(getCatalogue('ja').totalKeys);
  });

  it('gives islands only the namespaces they ask for', () => {
    const bundle = islandMessages('es', ['app']);
    expect(Object.keys(bundle.messages)).toEqual(['app']);
    expect(bundle.locale).toBe('es');
  });
});

describe('pseudo-locales', () => {
  it('en-XA is accented, bracketed and at least 40% longer', () => {
    const t = getT('en-XA');
    const en = getT('en');
    const out = t('common.nav.workspace');
    expect(out).toMatch(/^\[.*\]$/);
    expect(out).not.toContain('Workspace');
    expect(Array.from(out).length).toBeGreaterThanOrEqual(
      Math.ceil(Array.from(en('common.nav.workspace')).length * (1 + PSEUDO_EXPANSION)),
    );
  });

  it('keeps ICU arguments and plurals working', () => {
    const t = getT('en-XA');
    expect(t('pages.root.suggestion', { language: 'Deutsch' })).toContain('Deutsch');
    expect(t('app.toolApp.files', { count: 3 })).toContain('3');
    expect(pseudoMessage("It's {n, plural, one {# item} other {# items}}", 'long')).toMatch(
      /\{n, ?plural, ?one ?\{# .*\} ?other ?\{# .*\}\}/,
    );
  });

  it('ar-XB wraps words in right-to-left overrides', () => {
    expect(getT('ar-XB')('common.nav.home')).toBe('‮Home‬');
  });

  it('pseudoText transforms plain content text, apostrophes and braces included', () => {
    const text = "Don't upload {anything}";
    const long = pseudoText(text, 'long');
    expect(long).toMatch(/^\[Ðööñ'ť .*\{.*\}.*\]$/);
    expect(Array.from(long).length).toBeGreaterThanOrEqual(
      Math.ceil(Array.from(text).length * (1 + PSEUDO_EXPANSION)),
    );
    expect(pseudoText('Merge PDF', 'rtl')).toBe('\u202eMerge\u202c \u202ePDF\u202c');
  });
});

describe('slugs', () => {
  it('maps tool IDs to localised slugs and back, falling back to English', () => {
    expect(slugs.toolSlug('en', 'ORG-01')).toBe('merge-pdf');
    expect(slugs.toolSlug('es', 'ORG-01')).toBe('unir-pdf');
    expect(slugs.toolSlug('de', 'ORG-01')).toBe('pdf-zusammenfuegen');
    expect(slugs.toolSlug('es', 'OPT-01')).toBe('compress-pdf');
    expect(slugs.toolSlug('ar', 'ORG-01')).toBe('merge-pdf');
    expect(slugs.toolIdForSlug('de', 'pdf-zusammenfuegen')).toBe('ORG-01');
    expect(slugs.toolIdForSlug('de', 'merge-pdf')).toBeUndefined();
  });

  it('rejects non-ASCII, reserved and duplicate slugs, and files for English-slug locales', () => {
    const problems = validateSlugs(
      new Map([
        ['en', { 'ORG-01': 'merge-pdf', 'OPT-01': 'compress-pdf' }],
        ['es', { 'ORG-01': 'unir-pdf', 'OPT-01': 'unir-pdf' }],
        ['de', { 'ORG-01': 'pdf-zusammenfügen' }],
        ['fr', { 'ORG-01': 'about' }],
        ['ja', { 'ORG-01': 'pdf-ketsugo' }],
      ]),
      ['about'],
    ).join('\n');
    expect(problems).toMatch(/zusammenfügen.*ASCII/);
    expect(problems).toMatch(/"about" is a reserved segment/);
    expect(problems).toMatch(/ja uses English slugs/);
  });
});

describe('pinned numbering system', () => {
  // WebKit's ICU prints Arabic-Indic digits for plain `ar`, Node's prints Latin ones: an island
  // hydrating in Safari then rendered other text than the static HTML (React error #418).
  it('gives Intl the locale with its numbering system', () => {
    expect(formattingLocale('ar')).toBe('ar-u-nu-latn');
    expect(formattingLocale('ar-XB')).toBe('ar-XB-u-nu-latn');
    expect(formattingLocale('ar-u-nu-arab')).toBe('ar-u-nu-arab');
    expect(formattingLocale('xx')).toBe('xx');
  });

  it('applies it to the Intl helpers and to messages', () => {
    for (const l of LOCALES) {
      expect(
        new Intl.NumberFormat(formattingLocale(l.code)).resolvedOptions().numberingSystem,
      ).toBe(l.numbering);
    }
    expect(formatNumber('ar', 4.2)).toBe(new Intl.NumberFormat('ar-u-nu-latn').format(4.2));
    expect(formatNumber('ar', 12)).toBe('12');
    const t = createTranslator('ar', { common: { n: '{count, plural, other {# x}}' } });
    expect(t.t('common.n' as never, { count: 12 })).toBe('12 x');
  });

  it('rejects an unknown numbering system', () => {
    const ar = LOCALES.find((l) => l.code === 'ar');
    if (!ar) throw new Error('no ar');
    expect(validateLocales([{ ...ar, numbering: 'nope' }], 'ar').join()).toContain('numbering');
  });
});

describe('Intl helpers', () => {
  it('formats numbers, sizes and lists per locale', () => {
    expect(formatNumber('de', 1234.5)).toBe('1.234,5');
    expect(formatBytes('en', 0)).toBe('0 byte');
    expect(formatBytes('en', 1_500_000)).toBe('1.5 MB');
    expect(formatBytes('en', 999_960)).toBe('1 MB');
    expect(formatBytes('de', 2_500)).toBe('2,5 kB');
    expect(formatList('en', ['A', 'B', 'C'])).toBe('A, B, and C');
  });

  it('knows each locale’s plural categories', () => {
    expect(pluralCategories('ar')).toEqual(
      expect.arrayContaining(['zero', 'one', 'two', 'few', 'many', 'other']),
    );
    expect(pluralCategory('ja', 1)).toBe('other');
  });
});
