import {
  createTranslator,
  type IslandI18n,
  type MessageKey,
  type MessageParams,
} from '@anypdf/i18n';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

/** Formats one message. Components get it from `useUi()`, never from a catalogue import. */
export type UiT = (key: MessageKey, params?: MessageParams) => string;

export interface UiContextValue {
  /** BCP 47 code, for the `Intl` helpers (`formatBytes`, `formatNumber`…). */
  readonly locale: string;
  readonly t: UiT;
}

const UiContext = createContext<UiContextValue | null>(null);

export interface UiProviderProps {
  /**
   * The messages the page passed to the island: `islandMessages(locale, ['ui', …])` (Development.md §4.2).
   * The `ui` namespace must be among them.
   */
  i18n: IslandI18n;
  children: ReactNode;
}

/**
 * Gives every component below it the locale and a translator. Wrap each island that renders
 * `@anypdf/ui` components once, near its root. No component has a built-in English string: without
 * a provider they throw instead of printing a key.
 */
export function UiProvider({ i18n, children }: UiProviderProps) {
  const value = useMemo<UiContextValue>(() => {
    const tr = createTranslator(i18n.locale, i18n.messages);
    return { locale: i18n.locale, t: (key, params) => tr.t(key, params) };
  }, [i18n]);
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi(): UiContextValue {
  const value = useContext(UiContext);
  if (!value) throw new Error('@anypdf/ui components must be rendered inside <UiProvider>');
  return value;
}
