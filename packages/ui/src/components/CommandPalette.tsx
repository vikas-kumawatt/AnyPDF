import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useUi } from '../i18n.tsx';
import { Icon } from '../icons.tsx';
import { matches } from './Combobox.tsx';
import { Dialog } from './Overlays.tsx';

export interface Command {
  id: string;
  label: string;
  /** Extra words that should find it (already translated). */
  keywords?: readonly string[];
  /** Shortcut shown at the end, such as "Ctrl+O". */
  shortcut?: string;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: readonly Command[];
  onRun: (id: string) => void;
  /** Listen for Ctrl/Cmd+K on the document to open it (design.md §6). */
  shortcut?: boolean;
}

/**
 * The command palette (Ctrl/Cmd+K): a modal dialog with a combobox that filters commands. ↑/↓ move,
 * Enter runs, Escape closes.
 */
export function CommandPalette({
  open,
  onOpenChange,
  commands,
  onRun,
  shortcut = false,
}: CommandPaletteProps) {
  const { t, locale } = useUi();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const shown = useMemo(
    () =>
      commands.filter(
        (c) =>
          !query.trim() || [c.label, ...(c.keywords ?? [])].some((w) => matches(locale, w, query)),
      ),
    [commands, query, locale],
  );

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [shortcut, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  const run = (id: string) => {
    onOpenChange(false);
    onRun(id);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (shown.length ? (a + step + shown.length) % shown.length : 0));
    } else if (e.key === 'Enter') {
      const c = shown[active];
      if (c) {
        e.preventDefault();
        run(c.id);
      }
    }
  };

  const activeCommand = shown[active];
  return (
    <Dialog
      open={open}
      onClose={() => {
        onOpenChange(false);
      }}
      title={t('ui.palette.label')}
      hideTitle
      className="ui-palette"
    >
      <div className="ui-palette-search">
        <Icon name="search" />
        <input
          type="text"
          className="ui-input"
          role="combobox"
          data-autofocus=""
          aria-label={t('ui.palette.label')}
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeCommand ? `${listId}-${activeCommand.id}` : undefined}
          placeholder={t('ui.palette.placeholder')}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul
        id={listId}
        role="listbox"
        className="ui-listbox ui-palette-list"
        aria-label={t('ui.palette.label')}
      >
        {shown.map((c, i) => (
          <li
            key={c.id}
            id={`${listId}-${c.id}`}
            role="option"
            className="ui-option"
            aria-selected={i === active}
            data-active={i === active ? '' : undefined}
            onMouseDown={(e) => {
              e.preventDefault();
              run(c.id);
            }}
          >
            <span>{c.label}</span>
            {c.shortcut ? (
              <kbd className="ui-kbd" translate="no">
                {c.shortcut}
              </kbd>
            ) : null}
          </li>
        ))}
      </ul>
      {shown.length === 0 ? <p className="ui-field-hint">{t('ui.palette.noResults')}</p> : null}
    </Dialog>
  );
}
