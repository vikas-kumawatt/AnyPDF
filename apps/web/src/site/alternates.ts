import type { LocaleInfo } from '@anypdf/i18n';
import { slugs } from '@anypdf/i18n/catalogues';
import { siteLocales } from './locales.ts';
import {
  appPath,
  comparePath,
  convertPath,
  guidePath,
  homePath,
  infoPath,
  toolPath,
  type RouteRef,
} from './routes.ts';

/**
 * Locale-aware paths (build time only: holds every locale's slug map). `pathFor` gives a page's URL in
 * any locale, with that locale's localised tool slug, so the language switcher keeps the page
 * (`/de/pdf-zusammenfuegen/` ↔ `/en/merge-pdf/`, design.md §9). P1-29 builds hreflang from
 * `alternates()`.
 */
export function pathFor(ref: RouteRef, locale: LocaleInfo): string {
  const seg = locale.segment;
  switch (ref.kind) {
    case 'home':
    case 'notFound':
      return homePath(seg);
    case 'tool':
      return toolPath(seg, slugs.toolSlug(locale.code, ref.toolId));
    case 'convert':
      return convertPath(seg, ref.from, ref.to);
    case 'guide':
      return guidePath(seg, ref.slug);
    case 'compare':
      return comparePath(seg, ref.slug);
    case 'app':
      return appPath(seg, ref.route);
    case 'info':
      return infoPath(seg, ref.page);
  }
}

/** The page in every locale this build renders. For P1-29: hreflang uses `locale.hreflang`. */
export function alternates(ref: RouteRef): { locale: LocaleInfo; path: string }[] {
  return siteLocales().map((locale) => ({ locale, path: pathFor(ref, locale) }));
}
