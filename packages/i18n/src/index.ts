/**
 * @anypdf/i18n: the runtime that islands may import (small: no catalogues, no parser). Astro pages
 * and build scripts use `@anypdf/i18n/catalogues` to get a locale's messages and slugs.
 */
import type { Messages } from './keys.ts';

export * from './intl.ts';
export {
  NAMESPACES,
  type MessageKey,
  type MessageParams,
  type MessageTree,
  type Messages,
  type Namespace,
} from './keys.ts';
export {
  LOCALES,
  PSEUDO_LOCALES,
  PUBLIC_LOCALES,
  SOURCE_LOCALE,
  findLocaleByCode,
  findLocaleBySegment,
  formattingLocale,
  getLocaleByCode,
  type Direction,
  type LocaleInfo,
  type SlugPolicy,
  type TranslationStatus,
  type Wave,
} from './locales.ts';
export { MissingMessageError, createTranslator, type Translator } from './translator.ts';

/** What an Astro page passes to an island so it can format its own strings (see `islandMessages`). */
export interface IslandI18n {
  /** BCP 47 code. */
  readonly locale: string;
  readonly messages: Messages;
}
