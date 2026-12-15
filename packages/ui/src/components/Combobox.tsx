import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { Field } from './Field.tsx';
import type { SelectOption } from './Inputs.tsx';

/** Case- and accent-insensitive match in the page's locale. */
export function matches(locale: string, label: string, query: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase(locale);
  return fold(label).includes(fold(query.trim()));
}

export interface ComboboxProps {
  label: ReactNode;
  options: readonly SelectOption[];
  /** The chosen option's value, or '' for none. */
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode | undefined;
  placeholder?: string | undefined;
}

/**
 * An editable combobox with a filtered list (WAI-ARIA 1.2 combobox pattern): type to filter,
 * ↑/↓ to move, Enter to choose, Escape to close. The count of matches is announced.
 */
export function Combobox({ label, options, value, onChange, hint, placeholder }: ComboboxProps) {
  const { t, locale } = useUi();
  const listId = useId();
  const countId = useId();
  const chosen = options.find((o) => o.value === value);
  const [query, setQuery] = useState(chosen?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const shown = useMemo(
    () =>
      query && query !== chosen?.label
        ? options.filter((o) => matches(locale, o.label, query))
        : options,
    [options, query, chosen, locale],
  );

  const choose = (o: SelectOption) => {
    onChange(o.value);
    setQuery(o.label);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (shown.length ? (a + step + shown.length) % shown.length : 0));
    } else if (e.key === 'Enter' && open) {
      const o = shown[active];
      if (o) {
        e.preventDefault();
        choose(o);
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const activeOption = open ? shown[active] : undefined;
  return (
    <Field label={label} hint={hint} describedBy={countId}>
      {({ id, describedBy }) => (
        <div className="ui-combobox">
          <input
            id={id}
            type="text"
            className="ui-input"
            role="combobox"
            autoComplete="off"
            placeholder={placeholder}
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={activeOption ? `${listId}-${activeOption.value}` : undefined}
            aria-describedby={describedBy}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setActive(0);
            }}
            onFocus={() => {
              setOpen(true);
            }}
            onBlur={() => {
              setOpen(false);
            }}
            onKeyDown={onKeyDown}
          />
          <ul id={listId} role="listbox" className="ui-listbox" hidden={!open}>
            {shown.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${o.value}`}
                role="option"
                className="ui-option"
                aria-selected={o.value === value}
                data-active={i === active ? '' : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(o);
                }}
              >
                {o.label}
              </li>
            ))}
            {shown.length === 0 ? (
              <li className="ui-option" data-empty="" role="presentation">
                {t('ui.combobox.noResults')}
              </li>
            ) : null}
          </ul>
          <span id={countId} className="ui-visually-hidden" aria-live="polite">
            {open ? t('ui.combobox.results', { count: shown.length }) : ''}
          </span>
        </div>
      )}
    </Field>
  );
}
