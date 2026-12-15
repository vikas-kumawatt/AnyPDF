import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from '../icons.tsx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'style'> {
  /**
   * primary = filled `color.action`; secondary = outline; ghost = text only; destructive = thick
   * border, trash icon and a label that names the loss ("Delete 3 pages…", design.md §5, §6).
   */
  variant?: ButtonVariant;
  /** Icon before the label. Destructive buttons always show the trash icon. */
  icon?: IconName;
  children: ReactNode;
}

/** A labelled button. The label is always visible text; icons are decoration. */
export function Button({
  variant = 'secondary',
  icon,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  const shown = variant === 'destructive' ? 'trash' : icon;
  return (
    <button
      {...rest}
      type={type}
      className={className ? `ui-button ${className}` : 'ui-button'}
      data-variant={variant}
    >
      {shown && <Icon name={shown} size="sm" />}
      <span>{children}</span>
    </button>
  );
}

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'style' | 'children' | 'aria-label'
> {
  icon: IconName;
  /** The accessible name (and tooltip text). Required: an icon alone says nothing to a screen reader. */
  label: string;
  variant?: 'secondary' | 'ghost';
}

/** A square button with only an icon. Its name is `label`, which also shows as the native tooltip. */
export function IconButton({
  icon,
  label,
  variant = 'ghost',
  type = 'button',
  className,
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={className ? `ui-icon-button ${className}` : 'ui-icon-button'}
      data-variant={variant}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} />
    </button>
  );
}
