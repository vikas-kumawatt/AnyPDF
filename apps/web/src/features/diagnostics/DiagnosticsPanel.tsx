import { Button, StatusMessage, useUi } from '@anypdf/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import './diagnostics.css';
import { appDiagnosticsLog, appDiagnosticsSources } from './app.ts';
import { collectDiagnostics, type DiagnosticsSources } from './collect.ts';
import { formatDiagnostics } from './format.ts';

/**
 * The diagnostics panel (P1-23, architecture §9): shows the report this device would copy, with
 * "Copy diagnostics", "Refresh" and "Clear recorded errors". Nothing is sent anywhere; the copy goes
 * to the clipboard only when the person presses the button.
 *
 * Render it inside a `<UiProvider>` whose messages include the `ui` and `app` namespaces:
 * `/dev/diagnostics/` does (islands/Diagnostics.tsx), and Settings (P1-18) will put it in its
 * Diagnostics section, passing its own job scheduler if the page has one.
 */
export interface DiagnosticsPanelProps {
  /** Heading level of the panel's title in the page. Default 2. */
  headingLevel?: 2 | 3;
  /** The page's job scheduler, for live pool statistics. */
  scheduler?: DiagnosticsSources['scheduler'];
  /** Replaces the app's sources (tests). */
  sources?: () => DiagnosticsSources;
}

type Status = 'copied' | 'copy-failed' | 'cleared' | 'failed' | undefined;

export function DiagnosticsPanel({ headingLevel = 2, scheduler, sources }: DiagnosticsPanelProps) {
  const { t, locale } = useUi();
  const [text, setText] = useState<string | undefined>();
  const [status, setStatus] = useState<Status>();
  const reportRef = useRef<HTMLPreElement>(null);
  const Heading = headingLevel === 3 ? 'h3' : 'h2';

  const collect = useCallback(async (): Promise<void> => {
    try {
      const report = await collectDiagnostics(
        sources ? sources() : appDiagnosticsSources(locale, scheduler),
      );
      setText(formatDiagnostics(report));
    } catch {
      setStatus('failed');
    }
  }, [locale, scheduler, sources]);

  useEffect(() => {
    void collect();
  }, [collect]);

  function selectReport(): void {
    const node = reportRef.current;
    const selection = getSelection();
    if (!node || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
    node.focus();
  }

  async function copy(): Promise<void> {
    if (text === undefined) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      selectReport();
      setStatus('copy-failed');
    }
  }

  async function refresh(): Promise<void> {
    setStatus(undefined);
    await collect();
  }

  async function clearLog(): Promise<void> {
    appDiagnosticsLog().clear();
    await collect();
    setStatus('cleared');
  }

  return (
    <section
      className="diagnostics"
      aria-labelledby="diagnostics-heading"
      data-ready={text === undefined ? undefined : 'true'}
    >
      <Heading id="diagnostics-heading">{t('app.diagnostics.heading')}</Heading>
      <p>{t('app.diagnostics.lead')}</p>
      <p>{t('app.diagnostics.howTo')}</p>
      <div className="diagnostics-actions">
        <Button variant="primary" disabled={text === undefined} onClick={() => void copy()}>
          {t('app.diagnostics.copy')}
        </Button>
        <Button disabled={text === undefined} onClick={() => void refresh()}>
          {t('app.diagnostics.refresh')}
        </Button>
        <Button variant="ghost" disabled={text === undefined} onClick={() => void clearLog()}>
          {t('app.diagnostics.clearLog')}
        </Button>
      </div>
      {status === 'copied' ? (
        <StatusMessage status="success" live>
          {t('app.diagnostics.copied')}
        </StatusMessage>
      ) : status === 'copy-failed' ? (
        <StatusMessage status="warning" live>
          {t('app.diagnostics.copyFailed')}
        </StatusMessage>
      ) : status === 'cleared' ? (
        <StatusMessage status="info" live>
          {t('app.diagnostics.cleared')}
        </StatusMessage>
      ) : status === 'failed' ? (
        <StatusMessage status="error" live>
          {t('app.diagnostics.failed')}
        </StatusMessage>
      ) : null}
      {/* Scrollable, so it must be focusable (axe scrollable-region-focusable). */}
      <pre
        ref={reportRef}
        className="diagnostics-report"
        tabIndex={0}
        aria-label={t('app.diagnostics.reportLabel')}
        aria-busy={text === undefined}
        data-diagnostics-report
      >
        {text ?? t('app.diagnostics.loading')}
      </pre>
    </section>
  );
}
