import type { MessageKey, MessageParams } from '@anypdf/i18n';

/** The translator the viewer passes around (`useT` of the app shell, with `app` and `ui` loaded). */
export type ViewerT = (key: MessageKey, params?: MessageParams) => string;
