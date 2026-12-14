import {
  createTranslator,
  type IslandI18n,
  type MessageKey,
  type MessageParams,
} from '@anypdf/i18n';
import { useMemo } from 'react';

/**
 * `t` for React islands (Development.md §4.2). The Astro page passes `islandMessages(locale, [...])`
 * as the `i18n` prop, so the island formats with the same messages and the same i18next + ICU setup
 * as the server: the hydrated text matches the static HTML, and no catalogue is fetched.
 */
export function useT(i18n: IslandI18n): (key: MessageKey, params?: MessageParams) => string {
  return useMemo(() => {
    const tr = createTranslator(i18n.locale, i18n.messages);
    return (key: MessageKey, params?: MessageParams) => tr.t(key, params);
  }, [i18n]);
}
