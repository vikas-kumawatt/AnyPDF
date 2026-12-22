import { formatBytes, formatList } from '@anypdf/i18n';
import { Button, PageThumb, SizeBadge, StatusMessage, useUi } from '@anypdf/ui';
import type { PreserveFlag } from '../manifest';
import type { NamedOutput } from '../runner';
import type { ToolWarning } from '../worker';
import { useEffect, useId, useRef } from 'react';
import { useLooseT } from './OptionsForm.tsx';

/** A rendered first page of the first output (`ToolApp` asks the PDFium pool for it). */
export interface OutputPreview {
  /** A `blob:` URL of the picture (the CSP allows `img-src blob:`). */
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly pageCount: number;
}

export interface ContinueTarget {
  readonly id: string;
  /** The tool's name in the page language. */
  readonly name: string;
}

export interface ResultPanelProps {
  outputs: readonly NamedOutput[];
  inputBytes: number;
  warnings: readonly ToolWarning[];
  /** The input names, for warnings about one input. */
  inputNames: readonly string[];
  preserves: readonly PreserveFlag[];
  drops: readonly PreserveFlag[];
  preview?: OutputPreview | undefined;
  /** True while a ZIP or a folder save is in progress. */
  busy?: boolean;
  canSaveToFolder: boolean;
  onDownload: (index: number) => void;
  onDownloadZip: () => void;
  onSaveToFolder: () => void;
  /**
   * "Save to workspace" (design.md §4.2): adds the outputs to the workspace as new files. Omit to
   * hide the button (the page offers it only when the inputs came from the workspace, P1-25).
   */
  onSaveToWorkspace?: (() => void) | undefined;
  continueTargets: readonly ContinueTarget[];
  onContinue: (toolId: string) => void;
}

/**
 * The result (design.md §4.2): preview, size before → after, page count, what was kept and what
 * wasn't (PRD R-C6), the warnings of the run, the downloads and "Continue with…".
 */
export function ResultPanel(props: ResultPanelProps) {
  const t = useLooseT();
  const { locale } = useUi();
  const { outputs, preview } = props;
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // Move focus to the result when a run finishes, so keyboard and screen-reader users land on it.
  useEffect(() => {
    heading.current?.focus();
  }, [outputs]);
  const total = outputs.reduce((sum, o) => sum + o.size, 0);
  const single = outputs.length === 1 ? outputs[0] : undefined;
  const flagList = (flags: readonly PreserveFlag[]) =>
    formatList(
      locale,
      flags.map((flag) => t(`app.tool.preserve.${flag}`)),
    );
  return (
    <section className="tk-result" aria-labelledby={`${id}-title`} data-tk-result="">
      <h2 id={`${id}-title`} ref={heading} className="tk-result-title" tabIndex={-1}>
        {t('app.tool.result.title')}
      </h2>
      <StatusMessage status="success" live>
        {t('app.tool.result.done', { count: outputs.length })}
      </StatusMessage>
      <div className="tk-result-body">
        {preview !== undefined ? (
          <div className="tk-preview" data-tk-preview="">
            <PageThumb
              number={1}
              count={preview.pageCount}
              src={preview.src}
              width={preview.width}
              height={preview.height}
            />
          </div>
        ) : null}
        <div className="tk-result-facts">
          <p>
            <SizeBadge bytes={total} before={props.inputBytes} />
          </p>
          {preview !== undefined ? (
            <p data-tk-pages={preview.pageCount}>
              {t('app.tool.result.pages', { count: preview.pageCount })}
            </p>
          ) : null}
          <ul className="tk-output-list" data-tk-outputs={outputs.length}>
            {outputs.map((output, i) => (
              <li key={output.name} className="tk-output">
                <span className="tk-output-name" translate="no" data-tk-output-name="">
                  {output.name}
                </span>
                <span className="tk-muted">{formatBytes(locale, output.size)}</span>
                {outputs.length > 1 ? (
                  <Button
                    variant="ghost"
                    icon="download"
                    onClick={() => {
                      props.onDownload(i);
                    }}
                  >
                    {t('app.tool.result.downloadOne', { name: output.name })}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {props.preserves.length > 0 ? (
            <p className="tk-muted" data-tk-preserves="">
              {t('app.tool.result.preserves', { list: flagList(props.preserves) })}
            </p>
          ) : null}
        </div>
      </div>
      {props.drops.length > 0 || props.warnings.length > 0 ? (
        <div className="tk-warnings" data-tk-warnings="">
          {props.drops.length > 0 ? (
            <StatusMessage status="warning">
              {t('app.tool.result.drops', { list: flagList(props.drops) })}
            </StatusMessage>
          ) : null}
          {props.warnings.map((warning, i) => (
            <StatusMessage key={`${warning.code}-${String(i)}`} status="warning">
              {t(`app.tool.warnings.${warning.code}`, {
                name: warning.input === undefined ? '' : (props.inputNames[warning.input] ?? ''),
              })}
            </StatusMessage>
          ))}
        </div>
      ) : null}
      <div className="tk-actions">
        {single !== undefined ? (
          <Button
            variant="primary"
            icon="download"
            disabled={props.busy}
            onClick={() => {
              props.onDownload(0);
            }}
          >
            {t('app.tool.result.download')}
          </Button>
        ) : (
          <Button
            variant="primary"
            icon="download"
            disabled={props.busy}
            onClick={props.onDownloadZip}
          >
            {t('app.tool.result.downloadZip', { count: outputs.length })}
          </Button>
        )}
        {props.canSaveToFolder ? (
          <Button variant="secondary" disabled={props.busy} onClick={props.onSaveToFolder}>
            {t('app.tool.result.saveToFolder')}
          </Button>
        ) : null}
        {props.onSaveToWorkspace !== undefined ? (
          <Button
            variant="secondary"
            disabled={props.busy}
            data-tk-save-workspace=""
            onClick={props.onSaveToWorkspace}
          >
            {t('app.tool.result.saveToWorkspace', { count: outputs.length })}
          </Button>
        ) : null}
      </div>
      {props.continueTargets.length > 0 ? (
        <nav className="tk-continue" aria-labelledby={`${id}-continue`} data-tk-continue="">
          <p id={`${id}-continue`} className="tk-continue-label">
            {t('app.tool.result.continueWith')}
          </p>
          <ul className="tk-continue-list">
            {props.continueTargets.map((target) => (
              <li key={target.id}>
                <Button
                  variant="secondary"
                  icon="arrow-end"
                  disabled={props.busy}
                  data-continue-to={target.id}
                  onClick={() => {
                    props.onContinue(target.id);
                  }}
                >
                  {target.name}
                </Button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </section>
  );
}
