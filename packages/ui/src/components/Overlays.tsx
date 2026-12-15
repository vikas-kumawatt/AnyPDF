import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { useUi } from '../i18n.tsx';
import { Icon } from '../icons.tsx';
import { IconButton } from './Button.tsx';

interface TriggerProps {
  'aria-describedby'?: string | undefined;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

export interface TooltipProps {
  /** Supplementary text. Never the only name of a control: icon buttons have their own label. */
  text: string;
  /** One focusable element (a button or link). */
  children: ReactElement<TriggerProps>;
}

/**
 * A short description shown on hover and keyboard focus, hidden with Escape (WCAG 1.4.13). The
 * trigger points at it with `aria-describedby`. It sits below the trigger, aligned to its start.
 */
export function Tooltip({ text, children }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const show = () => {
    setOpen(true);
  };
  const hide = () => {
    setOpen(false);
  };
  return (
    <span className="ui-tooltip-anchor" onMouseEnter={show} onMouseLeave={hide}>
      {cloneElement(children, { 'aria-describedby': id, onFocus: show, onBlur: hide })}
      <span id={id} role="tooltip" className="ui-tooltip" hidden={!open}>
        {text}
      </span>
    </span>
  );
}

/** Calls `onClose('escape')` on Escape and `onClose('outside')` on a pointer press outside `root`. */
function useDismiss(
  open: boolean,
  root: RefObject<HTMLElement | null>,
  onClose: (reason: 'escape' | 'outside') => void,
) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose('escape');
    };
    const onPointer = (e: PointerEvent) => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target))
        onClose('outside');
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, root, onClose]);
}

export interface PopoverProps {
  /** The trigger button's visible label. */
  label: ReactNode;
  children: ReactNode;
  /** Open on first render (catalogue and tests). */
  defaultOpen?: boolean;
}

/**
 * A non-modal panel attached to a button (disclosure pattern: `aria-expanded` + `aria-controls`).
 * Escape or a click outside closes it and returns focus to the button.
 */
export function Popover({ label, children, defaultOpen = false }: PopoverProps) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = (reason: 'escape' | 'outside') => {
    setOpen(false);
    // After Escape focus goes back to the button; after a click outside it stays where the click put it.
    if (reason === 'escape') trigger.current?.focus();
  };
  useDismiss(open, root, close);
  return (
    <div className="ui-popover-anchor" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="ui-button"
        data-variant="secondary"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen((o) => !o);
        }}
      >
        <span>{label}</span>
        <Icon name="chevron-down" size="sm" />
      </button>
      <div id={id} className="ui-popover" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Buttons at the end of the dialog. */
  footer?: ReactNode;
  /** `drawer` slides in from the inline end (the right in LTR, the left in RTL). */
  variant?: 'dialog' | 'drawer';
  /** Hide the visible title; it stays the dialog's accessible name. */
  hideTitle?: boolean;
  className?: string;
}

/**
 * A modal dialog on the native `<dialog>` element (`showModal()`): the browser traps focus, makes the
 * page inert, and Escape closes it. The scrim is `dialog.scrim`. Focus returns to the trigger on close.
 * Mark a control `data-autofocus` to focus it on open instead of the close button.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  variant = 'dialog',
  hideTitle = false,
  className,
}: DialogProps) {
  const { t } = useUi();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // The browser focuses the first focusable element (the close button); a field marked
      // data-autofocus (a search box) takes focus instead.
      el.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={className ? `ui-dialog ${className}` : 'ui-dialog'}
      data-variant={variant}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // A click on the scrim lands on the <dialog> itself, outside its content box.
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="ui-dialog-content">
        <header className="ui-dialog-header">
          <h2 id={titleId} className={hideTitle ? 'ui-visually-hidden' : 'ui-dialog-title'}>
            {title}
          </h2>
          <IconButton icon="close" label={t('ui.action.close')} onClick={onClose} />
        </header>
        <div className="ui-dialog-body">{children}</div>
        {footer ? <footer className="ui-dialog-footer">{footer}</footer> : null}
      </div>
    </dialog>
  );
}

/** A dialog that slides in from the inline end. Same behaviour as `Dialog`. */
export function Drawer(props: Omit<DialogProps, 'variant'>) {
  return <Dialog {...props} variant="drawer" />;
}
