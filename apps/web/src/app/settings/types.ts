import type { MessageKey, MessageParams } from '@anypdf/i18n';

/** `t` as the app shell passes it (src/islands/useT.ts). */
export type SettingsT = (key: MessageKey, params?: MessageParams) => string;
