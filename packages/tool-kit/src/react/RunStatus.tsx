import type { JobProgress } from '@anypdf/jobs';
import { Button, Progress } from '@anypdf/ui';
import { useLooseT } from './OptionsForm.tsx';

/** Job stages a run reports (`ctx.progress({ stage })`) that have their own words; others say "Working…". */
const KNOWN_STAGES = new Set(['open', 'assemble', 'rotate', 'write', 'encrypt', 'zip', 'preview']);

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
