import { describe, expect, it } from 'vitest';
import { LOCALES, getLocale, isLocaleSegment } from './locales.ts';
import { TOOLS } from './placeholder-content.ts';
import {
  RESERVED_SEGMENTS,
  appPath,
  convertPath,
  devPath,
  isIndexable,
  toolPath,
} from './routes.ts';

describe('routes', () => {
  it('has the nine v1.0 locales (D-05) with lowercase URL segments', () => {
    expect(LOCALES.map((l) => l.segment)).toEqual([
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
    expect(isLocaleSegment('xx')).toBe(false);
  });

  it('builds locale-prefixed URLs with a trailing slash', () => {
    expect(toolPath('es', 'merge-pdf')).toBe('/es/merge-pdf/');
    expect(convertPath('en', 'heic', 'pdf')).toBe('/en/convert/heic-to-pdf/');
  });

  it('never gives a tool a reserved first segment', () => {
    for (const tool of TOOLS) expect(RESERVED_SEGMENTS).not.toContain(tool.slug);
  });

  it('keeps developer pages outside the locale prefix and out of the index', () => {
    expect(devPath('tokens')).toBe('/dev/tokens/');
    expect(isLocaleSegment('dev')).toBe(false);
    expect(isIndexable(devPath('tokens'))).toBe(false);
    expect(isIndexable(appPath('fr', 'workspace'))).toBe(false);
    expect(isIndexable(toolPath('fr', 'merge-pdf'))).toBe(true);
    expect(isIndexable('/')).toBe(true);
  });
});
