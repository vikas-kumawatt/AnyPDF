import { describeError } from '@anypdf/errors';
import { formatBytes, formatList } from '@anypdf/i18n';
import { Button, Icon, Progress, StatusMessage, useUi, type IconName } from '@anypdf/ui';
import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { BATCH_STATUSES, type Batch, type BatchItem, type BatchStatus } from '../batch';
import type { NamedOutput } from '../runner';
import { useLooseT } from './OptionsForm.tsx';

/**
 * Each status has its own icon and label (design.md §2.5: never colour alone); failures also get a
 * bold label, like the error status pattern.
 */
const STATUS_ICON: Readonly<Record<BatchStatus, IconName>> = {
  queued: 'file',
  running: 'info',
  done: 'check',
  failed: 'error',
  'needs-password': 'warning',
  skipped: 'minus',
  cancelled: 'close',
};

export interface BatchReportProps {
  batch: Batch;
  /** True while a ZIP or a folder save is in progress. */
  busy?: boolean;
  canSaveToFolder: boolean;
  onDownload: (output: NamedOutput) => void;
  onDownloadZip: () => void;
  onSaveToFolder: () => void;
}

/**
 * The batch status report (P1-22, PRD AUTO-01): overall progress, one row per file with its status
 * (queued, running, done, failed with its error's title from `@anypdf/errors`, needs a password,
 * skipped, cancelled) and its own actions, then cancel all, retry failed files and the downloads.
 * The island must pass the `errors` namespace (`islandMessages(locale, ['ui', 'app', 'tools', 'errors'])`).
 */
export function BatchReport({
  batch,
  busy = false,
  canSaveToFolder,
  onDownload,
  onDownloadZip,
  onSaveToFolder,
}: BatchReportProps) {
  const t = useLooseT();
  const { locale } = useUi();
  const snap = useSyncExternalStore(batch.subscribe, batch.getSnapshot, batch.getSnapshot);
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // Land keyboard and screen-reader users on the report when a batch starts.
  useEffect(() => {
    heading.current?.focus();
  }, [batch]);

  const total = snap.items.length;
  const settled = total - snap.counts.queued - snap.counts.running;
  const summary = formatList(
    locale,
    BATCH_STATUSES.filter((s) => s !== 'queued' && s !== 'running' && snap.counts[s] > 0).map((s) =>
      t(`app.tool.batch.count.${s}`, { count: snap.counts[s] }),
    ),
  );
  const problems = snap.counts.failed + snap.counts['needs-password'] + snap.counts.cancelled;
  const outputBytes = snap.outputs.reduce((sum, o) => sum + o.size, 0);

  return (
    <section
      className="tk-result tk-batch"
      aria-labelledby={`${id}-title`}
      data-tk-batch=""
      data-tk-batch-active={snap.active ? 'true' : 'false'}
    >
      <h2 id={`${id}-title`} ref={heading} className="tk-result-title" tabIndex={-1}>
        {t('app.tool.batch.title')}
      </h2>
      {snap.active ? (
        <Progress
          label={t('app.tool.batch.progress')}
          value={total > 0 ? settled / total : undefined}
          detail={t('app.tool.batch.finished', { done: settled, total })}
        />
      ) : (
        <StatusMessage status={problems > 0 ? 'warning' : 'success'} live>
          <span data-tk-batch-summary="">{summary}</span>
        </StatusMessage>
      )}
      <div className="tk-actions">
        {snap.active ? (
          <Button
            variant="secondary"
            onClick={() => {
              batch.cancelAll();
            }}
            data-tk-batch-cancel-all=""
          >
            {t('app.tool.batch.cancelAll')}
          </Button>
        ) : null}
        {snap.counts.failed > 0 ? (
          <Button
            variant="secondary"
            onClick={() => {
              batch.retryFailed();
            }}
            data-tk-batch-retry-failed=""
          >
            {t('app.tool.batch.retryFailed', { count: snap.counts.failed })}
          </Button>
        ) : null}
      </div>
      <div className="tk-batch-scroll">
        <table className="tk-batch-table">
          <caption className="ui-visually-hidden">{t('app.tool.batch.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('app.tool.batch.column.file')}</th>
              <th scope="col">{t('app.tool.batch.column.status')}</th>
              <th scope="col">{t('app.tool.batch.column.result')}</th>
              <th scope="col">{t('app.tool.batch.column.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {snap.items.map((item) => (
              <BatchRow key={item.id} item={item} batch={batch} onDownload={onDownload} />
            ))}
          </tbody>
        </table>
      </div>
      {snap.outputs.length > 0 && !snap.active ? (
        <div className="tk-actions">
          <Button
            variant="primary"
            icon="download"
            disabled={busy}
            onClick={onDownloadZip}
            data-tk-batch-zip=""
          >
            {t('app.tool.result.downloadZip', { count: snap.outputs.length })}
          </Button>
          {canSaveToFolder ? (
            <Button variant="secondary" disabled={busy} onClick={onSaveToFolder}>
              {t('app.tool.result.saveToFolder')}
            </Button>
          ) : null}
          <span className="tk-muted">{formatBytes(locale, outputBytes)}</span>
        </div>
      ) : null}
    </section>
  );
}

function BatchRow({
  item,
  batch,
  onDownload,
}: {
  item: BatchItem;
  batch: Batch;
  onDownload: (output: NamedOutput) => void;
}) {
  const t = useLooseT();
  const name = item.file.name;
  let detail: string | undefined;
  if (item.status === 'failed' || item.status === 'needs-password') {
    detail = t(describeError(item.error).title);
  } else if (item.status === 'skipped' && item.skipReason !== undefined) {
    detail = t(`app.tool.batch.skipped.${item.skipReason}`);
  }
  return (
    <tr data-tk-batch-item={item.id} data-tk-batch-status={item.status}>
      <th scope="row" className="tk-batch-file" translate="no">
        {name}
      </th>
      <td>
        <span className="tk-batch-status" data-status={item.status}>
          <Icon name={STATUS_ICON[item.status]} />
          {t(`app.tool.batch.status.${item.status}`)}
        </span>
      </td>
      <td className="tk-batch-result">
        {item.outputs.map((output) => (
          <span key={output.name} className="tk-output-name" translate="no" data-tk-output-name="">
            {output.name}
          </span>
        ))}
        {detail !== undefined ? <span data-tk-batch-detail="">{detail}</span> : null}
        {item.warnings.map((warning) => (
          <span key={warning.code} className="tk-muted">
            {t(`app.tool.warnings.${warning.code}`, { name })}
          </span>
        ))}
      </td>
      <td>
        <div className="tk-actions">
          {item.status === 'queued' ? (
            <Button
              variant="ghost"
              onClick={() => {
                batch.skip(item.id);
              }}
            >
              {t('app.tool.batch.skipOne', { name })}
            </Button>
          ) : null}
          {item.status === 'running' ? (
            <Button
              variant="ghost"
              onClick={() => {
                batch.cancel(item.id);
              }}
            >
              {t('app.tool.batch.cancelOne', { name })}
            </Button>
          ) : null}
          {item.status === 'failed' ||
          item.status === 'needs-password' ||
          item.status === 'cancelled' ? (
            <Button
              variant="ghost"
              onClick={() => {
                batch.retry(item.id);
              }}
            >
              {t('app.tool.batch.retryOne', { name })}
            </Button>
          ) : null}
          {item.outputs.map((output) => (
            <Button
              key={output.name}
              variant="ghost"
              icon="download"
              onClick={() => {
                onDownload(output);
              }}
            >
              {t('app.tool.result.downloadOne', { name: output.name })}
            </Button>
          ))}
        </div>
      </td>
    </tr>
  );
}
