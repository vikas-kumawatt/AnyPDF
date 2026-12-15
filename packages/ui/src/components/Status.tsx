import type { ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { Icon, type IconName } from '../icons.tsx';

export type Status = 'success' | 'warning' | 'error' | 'info';

/** Each status has its own icon (design.md §2.5); border style and label weight come from `status.*` tokens. */
export const STATUS_ICON: Record<Status, IconName> = {
  success: 'check',
  warning: 'warning',
  error: 'error',
  info: 'info',
};

export interface StatusMessageProps {
  status: Status;
  children: ReactNode;
  /** Optional heading-like first line, after the status label. */
  title?: ReactNode;
  /**
   * Announce when it appears: errors as `alert`, the rest as `status`. Leave off for messages that are
   * on the page from the start.
   */
  live?: boolean;
  /** Extra content: buttons or links. */
  actions?: ReactNode;
}

/**
 * The monochrome status pattern: icon + visible label ("Error:", "Warning:"…) + border style + label
 * weight. Colour never carries the meaning, and error text always starts with "Error:".
 */
export function StatusMessage({
  status,
  children,
  title,
  live = false,
  actions,
}: StatusMessageProps) {
  const { t } = useUi();
  const role = live ? (status === 'error' ? 'alert' : 'status') : undefined;
  return (
    <div className="ui-status" data-status={status} role={role}>
      <Icon name={STATUS_ICON[status]} />
      <div className="ui-status-body">
        <p className="ui-status-text">
          <strong className="ui-status-label">{t(`ui.status.${status}`)}</strong>{' '}
          {title ? <span className="ui-status-title">{title}</span> : children}
        </p>
        {title ? <div className="ui-status-detail">{children}</div> : null}
        {actions ? <div className="ui-status-actions">{actions}</div> : null}
      </div>
    </div>
  );
}
