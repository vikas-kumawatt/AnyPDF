import i18next, { type i18n } from 'i18next';
import ICU from 'i18next-icu';
import { splitKey, type MessageKey, type MessageParams, type Messages } from './keys.ts';
import { formattingLocale } from './locales.ts';

/**
 * The one formatting path for Astro pages and React islands: i18next with ICU MessageFormat
 * (i18next-icu → intl-messageformat). The messages passed in are already complete for the locale
 * (missing keys were filled from English, pseudo-locales were generated, see `catalogue.ts`), so no
 * fallback language is configured here and server and client render the same text.
 */
export interface Translator {
  /** BCP 47 code. */
  readonly locale: string;
  t(key: MessageKey, params?: MessageParams): string;
  /** For keys built at runtime (e.g. from a tool ID): true if the key exists. */
  has(key: string): key is MessageKey;
}

/** Thrown, rather than printing the key, so a missing message fails the build or the test. */
export class MissingMessageError extends Error {}

export function createTranslator(locale: string, messages: Messages): Translator {
  const instance: i18n = i18next.createInstance();
  // Plural `#` and `{n, number}` format with the locale's pinned numbering system, like intl.ts.
  void instance.use(new ICU({ parseLngForICU: formattingLocale })).init({
    lng: locale,
    fallbackLng: false,
    resources: { [locale]: messages },
    ns: Object.keys(messages),
    defaultNS: false,
    nsSeparator: false,
    keySeparator: '.',
    initAsync: false,
    returnNull: false,
    returnEmptyString: true,
    interpolation: { escapeValue: false },
  });

  const has = (key: string): key is MessageKey => {
    const dot = key.indexOf('.');
    if (dot < 1) return false;
    const [ns, path] = splitKey(key);
    return instance.exists(path, { ns, lng: locale });
  };

  return {
    locale,
    has,
    t(key, params) {
      const name: string = key;
      if (!has(name)) throw new MissingMessageError(`${locale}: no message for ${name}`);
      const [ns, path] = splitKey(key);
      return instance.t(path, { ...params, ns, lng: locale });
    },
  };
}
