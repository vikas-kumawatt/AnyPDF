import type { IslandI18n } from '@anypdf/i18n';
import { useEffect, useState } from 'react';
import { useT } from './useT.ts';

/**
 * The interactive tool area (ADR-0001 §3 point 2). Hydrates with `client:idle`.
 * TODO(P1-10/P1-13): the real tool UI (drop zone, options from the manifest, result panel).
 * Never pass a `style` prop to anything this renders on the server: the CSP has style-src 'self',
 * so a server-rendered style="" attribute is blocked (ADR-0001 §6 question 1).
 */
export interface ToolAppProps {
  toolId: string;
  /** Messages for the `app` namespace, from `islandMessages(locale, ['app'])`. */
  i18n: IslandI18n;
}

export default function ToolApp({ toolId, i18n }: ToolAppProps) {
  const t = useT(i18n);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);

  return (
    <section
      className="tool-app"
      aria-label={t('app.toolApp.label')}
      data-tool-id={toolId}
      data-locale={i18n.locale}
      data-state={hydrated ? 'ready' : 'static'}
    >
      <p>{hydrated ? t('app.toolApp.ready') : t('app.toolApp.loading')}</p>
      {hydrated && <p data-file-count="0">{t('app.toolApp.files', { count: 0 })}</p>}
    </section>
  );
}
