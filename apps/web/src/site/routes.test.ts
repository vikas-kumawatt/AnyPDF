import { describe, expect, it } from 'vitest';
import { slugs } from '@anypdf/i18n/catalogues';
import { pathFor } from './alternates.ts';
import { LOCALES, getLocale, isLocaleSegment, siteLocales } from './locales.ts';
import { TOOLS } from './placeholder-content.ts';
import {
  APP_ROUTES,
  INFO_PAGES,
  RESERVED_SEGMENTS,
  appPath,
  convertPath,
  devPath,
  devUiPath,
  isIndexable,
  OFFLINE_SEGMENT,
  toolPath,
} from './routes.ts';

describe('routes', () => {
  it('builds the nine v1.0 locales (D-05) by default, with lowercase URL segments', () => {
    expect(siteLocales().map((l) => l.segment)).toEqual([
      'en',
      'es',
      'fr',
      'de',
      'pt-br',
      'ar',
      'hi',
      'zh-hans',
      'ja',
    ]);
    for (const l of LOCALES) expect(l.segment).toBe(l.segment.toLowerCase());
    expect(getLocale('ar').dir).toBe('rtl');
    expect(getLocale('pt-br').code).toBe('pt-BR');
    expect(isLocaleSegment('xx')).toBe(false);
  });

  it('builds locale-prefixed URLs with a trailing slash', () => {
    expect(toolPath('es', 'merge-pdf')).toBe('/es/merge-pdf/');
    expect(convertPath('en', 'heic', 'pdf')).toBe('/en/convert/heic-to-pdf/');
  });

  it('maps a page across locales with localised tool slugs', () => {
    const merge = { kind: 'tool', toolId: 'ORG-01' } as const;
    expect(pathFor(merge, getLocale('en'))).toBe('/en/merge-pdf/');
    expect(pathFor(merge, getLocale('es'))).toBe('/es/unir-pdf/');
    expect(pathFor(merge, getLocale('de'))).toBe('/de/pdf-zusammenfuegen/');
    expect(pathFor(merge, getLocale('ja'))).toBe('/ja/merge-pdf/');
    expect(pathFor({ kind: 'app', route: 'viewer' }, getLocale('ar'))).toBe('/ar/viewer/');
  });

  it('reserves every non-tool first segment, and no tool slug uses one', () => {
    for (const s of [...APP_ROUTES, ...INFO_PAGES, 'convert', 'guides', 'compare', OFFLINE_SEGMENT])
      expect(RESERVED_SEGMENTS).toContain(s);
    for (const l of LOCALES)
      for (const tool of TOOLS)
        expect(RESERVED_SEGMENTS).not.toContain(slugs.toolSlug(l.code, tool.id));
  });

  it('every placeholder tool has a slug', () => {
    expect(TOOLS.map((t) => t.id)).toEqual(slugs.toolIds);
  });

  it('keeps developer pages outside the locale prefix and out of the index', () => {
    expect(devPath('tokens')).toBe('/dev/tokens/');
    expect(isLocaleSegment('dev')).toBe(false);
    expect(isIndexable(devPath('tokens'))).toBe(false);
    expect(devUiPath('en', 'en')).toBe('/dev/ui/');
    expect(devUiPath('ar-xb', 'en')).toBe('/dev/ui/ar-xb/');
    expect(isIndexable(devUiPath('de', 'en'))).toBe(false);
    expect(isIndexable(appPath('fr', 'workspace'))).toBe(false);
    expect(isIndexable('/fr/offline/')).toBe(false);
    expect(isIndexable(toolPath('fr', 'merge-pdf'))).toBe(true);
    expect(isIndexable('/')).toBe(true);
  });
});
