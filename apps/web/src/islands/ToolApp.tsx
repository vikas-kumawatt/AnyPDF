import { useEffect, useState } from 'react';

/**
 * The interactive tool area (ADR-0001 §3 point 2). Hydrates with `client:idle`.
 * TODO(P1-10/P1-13): the real tool UI (drop zone, options from the manifest, result panel).
 * Never pass a `style` prop to anything this renders on the server: the CSP has style-src 'self',
 * so a server-rendered style="" attribute is blocked (ADR-0001 §6 question 1).
 */
export interface ToolAppProps {
  toolId: string;
  locale: string;
  label: string;
  loadingText: string;
  readyText: string;
}

export default function ToolApp({ toolId, locale, label, loadingText, readyText }: ToolAppProps) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);

  return (
    <section
      className="tool-app"
      aria-label={label}
      data-tool-id={toolId}
      data-locale={locale}
      data-state={hydrated ? 'ready' : 'static'}
    >
      <p>{hydrated ? readyText : loadingText}</p>
    </section>
  );
}
