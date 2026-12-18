import { ACTION_LABELS, type ErrorAction, type ErrorDescription } from '@anypdf/errors';
import { formatBytes, formatPercent } from '@anypdf/i18n';
import { useId, type ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { Icon, type IconName } from '../icons.tsx';
import { Button } from './Button.tsx';
import { StatusMessage } from './Status.tsx';

export interface ProgressProps {
  label: ReactNode;
  /** 0–1. Leave out while the total is unknown (indeterminate). */
  value?: number | undefined;
  /** Extra text after the percentage, such as "Page 3 of 12 · about 20 s left" (already formatted). */
  detail?: ReactNode;
}

/** A native `<progress>` with its label and the percentage as text, so the state isn't the bar alone. */
export function Progress({ label, value, detail }: ProgressProps) {
  const { t, locale } = useUi();
  const id = useId();
  const text =
    value === undefined
      ? t('ui.progress.working')
      : t('ui.progress.percent', { percent: formatPercent(locale, value) });
  return (
    <div className="ui-progress">
      <div className="ui-progress-head">
        <label htmlFor={id} className="ui-field-label">
          {label}
        </label>
        <span className="ui-progress-value">{text}</span>
      </div>
      {value === undefined ? (
        <progress id={id} className="ui-progress-bar" aria-valuetext={text} />
      ) : (
        <progress id={id} className="ui-progress-bar" value={value} max={1} aria-valuetext={text} />
      )}
      {detail ? <p className="ui-field-hint">{detail}</p> : null}
    </div>
  );
}

export interface SizeBadgeProps {
  /** Size in bytes (the result, when `before` is given). */
  bytes: number;
  /** The original size, to show "before to after" and the change. */
  before?: number | undefined;
}

/** A file size in the locale's units, or a before → after change with the percentage smaller or larger. */
export function SizeBadge({ bytes, before }: SizeBadgeProps) {
  const { t, locale } = useUi();
  const after = formatBytes(locale, bytes);
  if (before === undefined) {
    return <span className="ui-size-badge">{after}</span>;
  }
  const ratio = before > 0 ? (bytes - before) / before : 0;
  const change =
    ratio < 0
      ? t('ui.size.smaller', { percent: formatPercent(locale, -ratio) })
      : ratio > 0
        ? t('ui.size.larger', { percent: formatPercent(locale, ratio) })
        : t('ui.size.same');
  return (
    <span
      className="ui-size-badge"
      data-change={ratio < 0 ? 'smaller' : ratio > 0 ? 'larger' : 'same'}
    >
      <span>{t('ui.size.change', { before: formatBytes(locale, before), after })}</span>
      <strong className="ui-size-change">{change}</strong>
    </span>
  );
}

export interface EmptyStateProps {
  title: ReactNode;
  children?: ReactNode;
  /** Buttons or links. */
  actions?: ReactNode;
  /** Heading level of the title, to fit the page outline. */
  level?: 2 | 3 | 4;
}

/** What a panel shows when it has nothing yet: an icon, a title, a sentence and the next action. */
export function EmptyState({ title, children, actions, level = 3 }: EmptyStateProps) {
  const H = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  return (
    <div className="ui-empty">
      <Icon name="empty" size="lg" />
      <H className="ui-empty-title">{title}</H>
      {children ? <div className="ui-empty-body">{children}</div> : null}
      {actions ? <div className="ui-empty-actions">{actions}</div> : null}
    </div>
  );
}

interface ErrorPanelBase {
  /** Extra buttons or links, after the mapped actions. */
  actions?: ReactNode;
  level?: 2 | 3 | 4;
  /** Announce it (`role="alert"`) when it appears after an action. */
  live?: boolean;
}

/** Copy written for one place (prefer `error`, so the copy is shared and tested). */
export interface ErrorPanelCopyProps extends ErrorPanelBase {
  /** What happened, in one short sentence (shown after "Error:"). */
  title: string;
  /** Why it happened. */
  why: ReactNode;
  /** What the person can do now. */
  fix: ReactNode;
  error?: never;
}

/**
 * An error mapped by `describeError` from `@anypdf/errors` (PRD R-C11). The island must pass the
 * `errors` namespace to `UiProvider` with `ui`: `islandMessages(locale, ['ui', 'errors'])`.
 */
export interface ErrorPanelErrorProps extends ErrorPanelBase {
  error: ErrorDescription;
  /**
   * Called when the person picks one of the mapped actions. Without it no action buttons are shown.
   */
  onAction?: (action: ErrorAction) => void;
  /**
   * The actions this screen can carry out. Leave out to offer all of the description's actions;
   * the first one left is the primary button.
   */
  supportedActions?: readonly ErrorAction[];
  title?: never;
  why?: never;
  fix?: never;
}

export type ErrorPanelProps = ErrorPanelCopyProps | ErrorPanelErrorProps;

const ACTION_ICON: Partial<Record<ErrorAction, IconName>> = {
  'install-pack': 'download',
  'choose-another-file': 'upload',
};

/**
 * The error pattern from design.md §6: "What happened. Why. What you can do." with the error icon,
 * the thick solid border and the "Error:" prefix (§2.5). Renders nothing for a silent description
 * (a cancellation the person asked for).
 */
export function ErrorPanel(props: ErrorPanelProps) {
  const { t } = useUi();
  const { actions, level = 2, live = false } = props;
  let title: string;
  let why: ReactNode;
  let fix: ReactNode;
  let mapped: ReactNode = null;
  if (props.error === undefined) {
    ({ title, why, fix } = props);
  } else {
    const { error, onAction, supportedActions } = props;
    if (error.silent) return null;
    title = t(error.title);
    why = t(error.why);
    fix = t(error.fix);
    const offered = error.actions.filter((a) => supportedActions?.includes(a) ?? true);
    if (onAction && offered.length > 0)
      mapped = offered.map((action, i) => (
        <Button
          key={action}
          variant={i === 0 ? 'primary' : 'secondary'}
          {...(ACTION_ICON[action] ? { icon: ACTION_ICON[action] } : {})}
          data-error-action={action}
          onClick={() => {
            onAction(action);
          }}
        >
          {t(ACTION_LABELS[action])}
        </Button>
      ));
  }
  const H = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  return (
    <section
      className="ui-error-panel ui-status"
      data-status="error"
      data-error-class={props.error?.errorClass}
      role={live ? 'alert' : undefined}
    >
      <Icon name="error" size="lg" />
      <div className="ui-status-body">
        <H className="ui-error-title">{t('ui.status.errorMessage', { message: title })}</H>
        <dl className="ui-error-list">
          <dt className="ui-visually-hidden">{t('ui.errorPanel.what')}</dt>
          <dd className="ui-visually-hidden">{title}</dd>
          <dt>{t('ui.errorPanel.why')}</dt>
          <dd>{why}</dd>
          <dt>{t('ui.errorPanel.fix')}</dt>
          <dd>{fix}</dd>
        </dl>
        {mapped || actions ? (
          <div className="ui-status-actions">
            {mapped}
            {actions}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export type PackState = 'idle' | 'downloading' | 'ready' | 'failed';

export interface PackGateProps {
  /** The pack's display name ("Office", "OCR"). */
  name: string;
  bytes: number;
  state: PackState;
  /** 0–1 while downloading. */
  progress?: number | undefined;
  onDownload: () => void;
  onDismiss?: (() => void) | undefined;
  level?: 2 | 3 | 4;
}

/**
 * Consent before a large engine pack downloads (architecture §7, PRD R-C6): what it is, how big, that
 * it downloads once from this site and then works offline. Nothing downloads until the button is pressed.
 */
export function PackGate({
  name,
  bytes,
  state,
  progress,
  onDownload,
  onDismiss,
  level = 2,
}: PackGateProps) {
  const { t, locale } = useUi();
  const size = formatBytes(locale, bytes);
  const H = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  return (
    <section className="ui-pack-gate" data-state={state}>
      <Icon name="pack" size="lg" />
      <div className="ui-pack-body">
        <H className="ui-pack-title">{t('ui.pack.title', { name })}</H>
        <p>{t('ui.pack.body', { name, size })}</p>
        {state === 'idle' ? (
          <div className="ui-status-actions">
            <Button variant="primary" icon="download" onClick={onDownload}>
              {t('ui.pack.download', { name, size })}
            </Button>
            {onDismiss ? (
              <Button variant="ghost" onClick={onDismiss}>
                {t('ui.action.notNow')}
              </Button>
            ) : null}
          </div>
        ) : null}
        {state === 'downloading' ? (
          <Progress label={t('ui.pack.downloading', { name })} value={progress} />
        ) : null}
        {state === 'ready' ? (
          <StatusMessage status="success" live>
            {t('ui.pack.ready', { name })}
          </StatusMessage>
        ) : null}
        {state === 'failed' ? (
          <StatusMessage
            status="error"
            live
            actions={
              <Button variant="secondary" onClick={onDownload}>
                {t('ui.pack.retry')}
              </Button>
            }
          >
            {t('ui.pack.failed', { name })}
          </StatusMessage>
        ) : null}
      </div>
    </section>
  );
}
