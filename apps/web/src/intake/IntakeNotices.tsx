/**
 * What a screen says after files came in (P1-16): files it couldn't take (the `intake/unsupported-type`
 * error, P1-20's `ErrorPanel`, with their names below it), files that went to the workspace, and a
 * copy that couldn't be kept. Names are shown on the page, never logged.
 */
import { UnsupportedFileError, describeError, type ErrorAction } from '@anypdf/errors';
import { formatList, type MessageKey, type MessageParams } from '@anypdf/i18n';
import { Button, ErrorPanel, StatusMessage, useUi } from '@anypdf/ui';

export interface IntakeReport {
  /** Names of the files that weren't taken. */
  readonly refused: readonly string[];
  /** Files added to the workspace beyond the one shown. */
  readonly more: number;
  /** Files added to the workspace that the viewer can't show (images, office documents). */
  readonly notPdf: number;
  /** The storage refused a copy (quota): the file is open but won't survive a reload. */
  readonly notKept: boolean;
}

export const EMPTY_REPORT: IntakeReport = { refused: [], more: 0, notPdf: 0, notKept: false };

export function isEmptyReport(r: IntakeReport): boolean {
  return r.refused.length === 0 && r.more === 0 && r.notPdf === 0 && !r.notKept;
}

export interface IntakeNoticesProps {
  readonly report: IntakeReport;
  readonly t: (key: MessageKey, params?: MessageParams) => string;
  /** Opens the screen's file picker ("Choose another file"); left out where there is none. */
  readonly onChoose?: (() => void) | undefined;
  /** Goes to the workspace; left out on the workspace itself. */
  readonly onWorkspace?: (() => void) | undefined;
}

export function IntakeNotices({ report, t, onChoose, onWorkspace }: IntakeNoticesProps) {
  const { locale } = useUi();
  const toWorkspace =
    onWorkspace === undefined ? undefined : (
      <Button variant="secondary" icon="file" onClick={onWorkspace} data-intake-workspace="">
        {t('app.intake.toWorkspace')}
      </Button>
    );
  const supported: ErrorAction[] = onChoose === undefined ? [] : ['choose-another-file'];
  return (
    <div className="intake-notices" data-intake-report="">
      {report.refused.length > 0 ? (
        <div data-intake-refused={report.refused.length}>
          <ErrorPanel
            live
            level={2}
            error={describeError(new UnsupportedFileError(report.refused.length))}
            supportedActions={supported}
            onAction={() => onChoose?.()}
          />
          <p className="ui-field-hint" translate="no">
            {t('app.intake.refused', { names: formatList(locale, report.refused) })}
          </p>
        </div>
      ) : null}
      {report.notKept ? (
        <StatusMessage status="warning" live>
          {t('app.intake.notKept')}
        </StatusMessage>
      ) : null}
      {report.notPdf > 0 ? (
        <StatusMessage status="info" live actions={toWorkspace}>
          {t('app.intake.notPdf', { count: report.notPdf })}
        </StatusMessage>
      ) : null}
      {report.more > 0 ? (
        <StatusMessage status="info" live actions={toWorkspace}>
          {t('app.intake.moreInWorkspace', { count: report.more })}
        </StatusMessage>
      ) : null}
    </div>
  );
}
