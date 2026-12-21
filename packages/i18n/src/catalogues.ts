/**
 * Build-time entry (Astro pages, layouts, `getStaticPaths`): every locale's messages and slugs,
 * bundled with Vite's `import.meta.glob`. Never import this from an island: it holds every catalogue.
 * Islands receive `islandMessages(...)` as a prop instead.
 */
import {
  buildLocaleCatalogue,
  groupCatalogueFiles,
  pickNamespaces,
  type LocaleCatalogue,
} from './catalogue.ts';
import type { IslandI18n } from './index.ts';
import type { MessageKey, MessageParams, MessageTree, Namespace } from './keys.ts';
import { getLocaleByCode } from './locales.ts';
export { pseudoKindOf, pseudoText, type PseudoKind } from './pseudo.ts';
import { buildSlugMaps, groupSlugFiles, type SlugFile, type SlugMaps } from './slugs.ts';
import { createTranslator, type Translator } from './translator.ts';

const catalogueFiles = groupCatalogueFiles(
  import.meta.glob<MessageTree>('../locales/*/*.json', { eager: true, import: 'default' }),
);
const slugFiles = groupSlugFiles(
  import.meta.glob<SlugFile>('../slugs/*.json', { eager: true, import: 'default' }),
);

/** Localised tool slugs for every locale. */
export const slugs: SlugMaps = buildSlugMaps(slugFiles);

const catalogues = new Map<string, LocaleCatalogue>();
const translators = new Map<string, Translator>();

/** A locale's complete messages. Warns once if some fall back to English (PRD §6.5). */
export function getCatalogue(code: string): LocaleCatalogue {
  let cat = catalogues.get(code);
  if (!cat) {
    cat = buildLocaleCatalogue(catalogueFiles, getLocaleByCode(code).code);
    catalogues.set(code, cat);
    if (cat.fallbackKeys.length > 0)
      console.warn(
        `[i18n] ${code}: ${String(cat.fallbackKeys.length)} of ${String(cat.totalKeys)} messages fall back to English (translation ${cat.locale.translation})`,
      );
  }
  return cat;
}

export function getTranslator(code: string): Translator {
  let tr = translators.get(code);
  if (!tr) {
    tr = createTranslator(code, getCatalogue(code).messages);
    translators.set(code, tr);
  }
  return tr;
}

export type TFunction = (key: MessageKey, params?: MessageParams) => string;

/** The `t` function for an Astro page (Development.md §4.2). */
export function getT(code: string): TFunction {
  const tr = getTranslator(code);
  return (key, params) => tr.t(key, params);
}

/** The messages an island needs, serialised into its props. Send only the namespaces it uses. */
export function islandMessages(code: string, namespaces: readonly Namespace[]): IslandI18n {
  return { locale: code, messages: pickNamespaces(getCatalogue(code).messages, namespaces) };
}
