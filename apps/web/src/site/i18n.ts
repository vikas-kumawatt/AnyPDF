import type { LocaleInfo, MessageKey } from '@anypdf/i18n';
import { getT, getTranslator, islandMessages, type TFunction } from '@anypdf/i18n/catalogues';

/**
 * Strings for Astro pages and layouts (build time). Islands get `islandMessages()` as a prop and use
 * `useT()` from `src/islands/useT.ts`.
 */
export { getT, islandMessages, type TFunction };

/** A tool's name or lead, from `tools.{ID}.{field}` in the catalogue. */
export function toolText(locale: LocaleInfo, toolId: string, field: 'name' | 'lead'): string {
  const tr = getTranslator(locale.code);
  const key = `tools.${toolId}.${field}`;
  if (!tr.has(key))
    throw new Error(`No ${field} for tool ${toolId}: add ${key} to locales/en/tools.json`);
  return tr.t(key satisfies MessageKey);
}
