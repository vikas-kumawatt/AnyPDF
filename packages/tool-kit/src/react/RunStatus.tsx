import type { JobFailure, JobProgress } from '@anypdf/jobs';
import { Button, ErrorPanel, Progress } from '@anypdf/ui';
import { useLooseT } from './OptionsForm.tsx';

/** Job stages a run reports (`ctx.progress({ stage })`) that have their own words; others say "Working…". */
const KNOWN_STAGES = new Set(['open', 'assemble', 'rotate', 'write', 'zip', 'preview']);

export interface RunProgressProps {
  progress: JobProgress | undefined;
  onCancel: () => void;
}

/** Progress of a run with its stage and a Cancel button (PRD R-C3). */
export function RunProgress({ progress, onCancel }: RunProgressProps) {
  const t = useLooseT();
  const stage =
    progress !== undefined && KNOWN_STAGES.has(progress.stage) ? progress.stage : 'working';
  const total = progress?.total;
  const value =
    progress?.page !== undefined && total !== undefined && total > 0
      ? progress.page / total
      : undefined;
  return (
    <div className="tk-run" data-tk-running="">
      <Progress
        label={t(`app.tool.stage.${stage}`)}
        value={value}
        detail={
          progress?.page !== undefined && total !== undefined
            ? t('app.tool.progress.of', { done: progress.page, total })
            : undefined
        }
      />
      <div className="tk-actions">
        <Button variant="secondary" onClick={onCancel}>
          {t('app.tool.cancel')}
        </Button>
      </div>
    </div>
  );
}

export interface RunErrorProps {
  failure: JobFailure;
  onRetry?: (() => void) | undefined;
}

/**
 * A failed run, in the "What happened. Why. What you can do." pattern (design.md §6).
 * TODO(P1-20): this shows one message per failure `kind` from `classifyError`; P1-20 maps each
 * `EngineError` code and suggested `fix` to its own copy and actions (repair, install pack, report).
 * TODO(P1-21): a `password` failure should open the password prompt and retry the run with it,
 * instead of this panel.
 */
export function RunError({ failure, onRetry }: RunErrorProps) {
  const t = useLooseT();
  const kind = failure.kind === 'cancelled' ? 'bug' : failure.kind;
  return (
    <div data-tk-error={failure.code}>
      <ErrorPanel
        live
        title={t(`app.tool.error.${kind}.title`)}
        why={t(`app.tool.error.${kind}.why`)}
        fix={t(`app.tool.error.${kind}.fix`)}
        actions={
          failure.retryable && onRetry !== undefined ? (
            <Button variant="secondary" onClick={onRetry}>
              {t('app.tool.retry')}
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}
