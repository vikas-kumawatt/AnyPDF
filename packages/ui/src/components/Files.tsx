import { formatBytes } from '@anypdf/i18n';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { Icon } from '../icons.tsx';
import { Button, IconButton } from './Button.tsx';
import { StatusMessage, type Status } from './Status.tsx';

export interface DropZoneProps {
  onFiles: (files: File[]) => void;
  /** The `accept` list for the file chooser (".pdf,application/pdf"). */
  accept?: string | undefined;
  /** What it accepts, for people ("PDF, JPG, PNG"). */
  acceptLabel?: string | undefined;
  multiple?: boolean;
  /** Replaces the default title ("Drop files here"). */
  title?: ReactNode;
}

/**
 * Where files come in (design.md §4.2). Drop files on it, or press the button to choose them; the
 * button is the keyboard path. It reserves its block size up front (`dropzone.min-block-size`), so it
 * never shifts the page. While files are dragged over it the border turns solid and the text changes.
 */
export function DropZone({ onFiles, accept, acceptLabel, multiple = true, title }: DropZoneProps) {
  const { t } = useUi();
  const input = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(false);
  const onDrag = (e: DragEvent<HTMLDivElement>, over: boolean) => {
    e.preventDefault();
    setActive(over);
  };
  return (
    <div
      className="ui-dropzone"
      data-active={active ? '' : undefined}
      onDragEnter={(e) => {
        onDrag(e, true);
      }}
      onDragOver={(e) => {
        onDrag(e, true);
      }}
      onDragLeave={(e) => {
        onDrag(e, false);
      }}
      onDrop={(e) => {
        onDrag(e, false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
    >
      <Icon name="upload" size="lg" />
      <p className="ui-dropzone-title" aria-live="polite">
        {active ? t('ui.dropZone.active') : (title ?? t('ui.dropZone.title'))}
      </p>
      <p className="ui-field-hint">{t('ui.dropZone.hint')}</p>
      <Button
        variant="primary"
        onClick={() => {
          input.current?.click();
        }}
      >
        {t('ui.action.chooseFiles')}
      </Button>
      {acceptLabel ? (
        <p className="ui-field-hint">{t('ui.dropZone.accepts', { types: acceptLabel })}</p>
      ) : null}
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) onFiles(files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export interface DropOverlayProps {
  /** Shown while files are dragged over the page. */
  active: boolean;
  /** What dropping does ("Drop to open in the viewer"). */
  title: ReactNode;
  /** What it takes ("PDFs, images or office documents. They never leave your device."). */
  hint?: ReactNode;
}

/**
 * The page-wide drop target (P1-16): covers the page while files are dragged over it, so a drop
 * anywhere is expected, not a surprise. It takes no pointer events (the window listens for the drop)
 * and is hidden from assistive technology: the keyboard path is the page's own file button, and
 * screens announce what a drop did.
 */
export function DropOverlay({ active, title, hint }: DropOverlayProps) {
  return (
    <div className="ui-drop-overlay" data-active={active ? '' : undefined} aria-hidden="true">
      <div className="ui-drop-overlay-panel">
        <Icon name="upload" size="lg" />
        <p className="ui-dropzone-title">{title}</p>
        {hint ? <p className="ui-field-hint">{hint}</p> : null}
      </div>
    </div>
  );
}

export interface FileCardProps {
  name: string;
  bytes: number;
  pages?: number | undefined;
  /** A status line under the name (a warning about the file, an error, "Done"). */
  status?: { status: Status; message: string } | undefined;
  onRemove?: (() => void) | undefined;
  /** A thumbnail or other media at the start of the card. */
  media?: ReactNode;
  /** Buttons for the file ("Rename", "Open"…), under the name and size. */
  actions?: ReactNode;
  /** More content under the actions, such as a version list. */
  children?: ReactNode;
}

/** One input file: name, size, page count, an optional status, actions and a remove button. */
export function FileCard({
  name,
  bytes,
  pages,
  status,
  onRemove,
  media,
  actions,
  children,
}: FileCardProps) {
  const { t, locale } = useUi();
  return (
    <article className="ui-file-card">
      <div className="ui-file-media">{media ?? <Icon name="file" size="lg" />}</div>
      <div className="ui-file-body">
        <p className="ui-file-name" translate="no">
          {name}
        </p>
        <p className="ui-file-meta">
          <span>{formatBytes(locale, bytes)}</span>
          {pages !== undefined ? <span>{t('ui.file.pages', { count: pages })}</span> : null}
        </p>
        {status ? <StatusMessage status={status.status}>{status.message}</StatusMessage> : null}
        {actions ? <div className="ui-file-actions">{actions}</div> : null}
        {children}
      </div>
      {onRemove ? (
        <IconButton icon="trash" label={t('ui.action.remove', { name })} onClick={onRemove} />
      ) : null}
    </article>
  );
}

export interface PageThumbProps {
  /** 1-based page number. */
  number: number;
  /** Total pages, for "Page 3 of 12". */
  count?: number | undefined;
  /** A rendered page image. Without it, a blank page of the given proportions is drawn. */
  src?: string | undefined;
  /** The page's width and height (points or pixels): sets the aspect ratio, so nothing shifts. */
  width: number;
  height: number;
  selected?: boolean;
}

/** One page: the picture with its number under it. Selected = thick solid border + check badge + "Selected". */
export function PageThumb({ number, count, src, width, height, selected = false }: PageThumbProps) {
  const { t } = useUi();
  const label =
    count === undefined ? t('ui.page.label', { number }) : t('ui.page.labelOf', { number, count });
  return (
    <figure className="ui-thumb" data-selected={selected ? '' : undefined}>
      <div className="ui-thumb-frame">
        {src ? (
          <img src={src} width={width} height={height} alt="" className="ui-thumb-image" />
        ) : (
          <svg
            className="ui-thumb-image ui-thumb-blank"
            viewBox={`0 0 ${String(width)} ${String(height)}`}
            aria-hidden="true"
          >
            <rect x="0" y="0" width={width} height={height} />
          </svg>
        )}
        {selected ? (
          <span className="ui-thumb-badge">
            <Icon name="check" size="sm" />
          </span>
        ) : null}
      </div>
      <figcaption className="ui-thumb-caption">
        <span>{label}</span>
        {selected ? <span className="ui-thumb-selected">{t('ui.page.selected')}</span> : null}
      </figcaption>
    </figure>
  );
}
