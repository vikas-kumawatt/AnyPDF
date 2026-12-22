import type { FileRecord } from '@anypdf/storage';
import { Button, Dialog, EmptyState } from '@anypdf/ui';
import type { useT } from '../../islands/useT.ts';
import { choicesFor, type ToolChoice } from './tool-choices.ts';

export type { ToolChoice } from './tool-choices.ts';

export interface ToolPickerProps {
  /** The file to use; the dialog is closed while undefined. */
  readonly file: FileRecord | undefined;
  readonly tools: readonly ToolChoice[];
  readonly busy: boolean;
  readonly t: ReturnType<typeof useT>;
  readonly onClose: () => void;
  readonly onChoose: (file: FileRecord, toolId: string) => void;
}

/**
 * "Use in tool…" (P1-25 follow-up): only the tools that accept the file, or an empty state when none
 * does. Choosing one opens that tool's page with the file; the workspace copy is left as it is.
 */
export function ToolPicker({ file, tools, busy, t, onClose, onChoose }: ToolPickerProps) {
  const choices = file === undefined ? [] : choicesFor(file, tools);
  return (
    <Dialog
      open={file !== undefined}
      title={t('app.workspace.toolPicker.title')}
      onClose={onClose}
      footer={<Button onClick={onClose}>{t('app.workspace.toolPicker.cancel')}</Button>}
    >
      {file === undefined ? null : choices.length === 0 ? (
        <div data-tool-picker="empty">
          <EmptyState title={t('app.workspace.toolPicker.emptyTitle')}>
            <p>{t('app.workspace.toolPicker.emptyBody')}</p>
          </EmptyState>
        </div>
      ) : (
        <div className="workspace-picker" data-tool-picker="list">
          <p>{t('app.workspace.toolPicker.intro', { name: file.name })}</p>
          <ul
            className="workspace-picker-list"
            aria-label={t('app.workspace.toolPicker.listLabel')}
          >
            {choices.map((tool) => (
              <li key={tool.id}>
                <Button
                  variant="secondary"
                  icon="arrow-end"
                  disabled={busy}
                  data-use-tool={tool.id}
                  onClick={() => {
                    onChoose(file, tool.id);
                  }}
                >
                  {tool.name}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
