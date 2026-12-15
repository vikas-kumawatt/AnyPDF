import { useId, type ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { Icon } from '../icons.tsx';

export interface FieldIds {
  /** The control's id (the label points at it). */
  id: string;
  /** Space-separated ids for the control's `aria-describedby` (hint, then error), or undefined. */
  describedBy: string | undefined;
  invalid: boolean;
}

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode | undefined;
  /** The error text without the prefix: the field shows "Error: …" with the error icon. */
  error?: string | undefined;
  /** Shows "optional" after the label. Required is the default and needs no mark. */
  optional?: boolean | undefined;
  /** Extra ids for `aria-describedby`, after the hint (a unit, a summary). */
  describedBy?: string | undefined;
  /** Renders the control with the ids it must use. */
  children: (ids: FieldIds) => ReactNode;
  className?: string | undefined;
}

/** Label, hint and error around one control, wired with `for`, `aria-describedby` and `aria-invalid`. */
export function Field({
  label,
  hint,
  error,
  optional,
  describedBy,
  children,
  className,
}: FieldProps) {
  const { t } = useUi();
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const ids = [hint ? hintId : '', describedBy ?? '', error ? errorId : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={className ? `ui-field ${className}` : 'ui-field'}>
      <label className="ui-field-label" htmlFor={id}>
        {label}
        {optional ? <span className="ui-field-optional">{t('ui.field.optional')}</span> : null}
      </label>
      {hint ? (
        <p className="ui-field-hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {children({ id, describedBy: ids || undefined, invalid: Boolean(error) })}
      {error ? (
        <p className="ui-field-error" id={errorId}>
          <Icon name="error" size="sm" />
          <span>{t('ui.status.errorMessage', { message: error })}</span>
        </p>
      ) : null}
    </div>
  );
}
