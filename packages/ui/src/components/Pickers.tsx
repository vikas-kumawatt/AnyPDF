import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { Field } from './Field.tsx';
import type { SelectOption } from './Inputs.tsx';

const HEX = /^#[0-9a-f]{6}$/i;

export interface ColorPickerProps {
  label: ReactNode;
  /** `#rrggbb`. The default comes from an `output.*` token, never a literal (design.md §2.5). */
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode | undefined;
}

/**
 * Colour for **user content only** (annotation, watermark, text colour): the one place the UI shows
 * hue, because the colour is the document's, not the interface's (design.md §2.5). The native picker
 * plus a typed colour code, so it works without seeing the swatch.
 */
export function ColorPicker({ label, value, onChange, hint }: ColorPickerProps) {
  const { t } = useUi();
  const hexId = useId();
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <div className="ui-color">
          <input
            id={id}
            type="color"
            className="ui-color-swatch"
            value={value}
            aria-describedby={describedBy}
            onChange={(e) => {
              onChange(e.target.value);
            }}
          />
          <label htmlFor={hexId} className="ui-visually-hidden">
            {t('ui.colorPicker.hex')}
          </label>
          <input
            id={hexId}
            type="text"
            className="ui-input ui-color-hex"
            value={text}
            spellCheck={false}
            autoComplete="off"
            translate="no"
            aria-invalid={!HEX.test(text) || undefined}
            onChange={(e) => {
              setText(e.target.value);
              if (HEX.test(e.target.value)) onChange(e.target.value.toLowerCase());
            }}
          />
        </div>
      )}
    </Field>
  );
}

export interface FontOption extends SelectOption {
  /** CSS font-family list, read from the token build (`output.font.*`, `font.family.*`). */
  family: string;
}

export interface FontPickerProps {
  label: ReactNode;
  fonts: readonly FontOption[];
  value: string;
  onChange: (value: string) => void;
  /** Sample text in the page's language. */
  sample: string;
}

/**
 * Choose a font for output text (page numbers, watermarks). A native select plus a preview line set in
 * the chosen font. The family is applied from script after hydration (CSSOM), never as a `style`
 * attribute, which the CSP blocks (ADR-0001 §6).
 */
export function FontPicker({ label, fonts, value, onChange, sample }: FontPickerProps) {
  const { t } = useUi();
  const preview = useRef<HTMLParagraphElement>(null);
  const family = fonts.find((f) => f.value === value)?.family;
  useEffect(() => {
    if (preview.current && family) preview.current.style.setProperty('font-family', family);
  }, [family]);
  return (
    <Field label={label}>
      {({ id, describedBy }) => (
        <div className="ui-font-picker">
          <span className="ui-select">
            <select
              id={id}
              className="ui-input"
              value={value}
              aria-describedby={describedBy}
              onChange={(e) => {
                onChange(e.target.value);
              }}
            >
              {fonts.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </span>
          <figure className="ui-font-preview">
            <figcaption className="ui-field-hint">{t('ui.fontPicker.preview')}</figcaption>
            <p ref={preview}>{sample}</p>
          </figure>
        </div>
      )}
    </Field>
  );
}

export const POSITIONS = [
  'topStart',
  'top',
  'topEnd',
  'middleStart',
  'middle',
  'middleEnd',
  'bottomStart',
  'bottom',
  'bottomEnd',
] as const;
export type Position = (typeof POSITIONS)[number];

export interface PositionPickerProps {
  legend: ReactNode;
  name: string;
  value: Position;
  onChange: (value: Position) => void;
  /** Positions that can't be chosen for this tool. */
  disabled?: readonly Position[];
}

/**
 * Where on the page (page numbers, watermark, stamp): a 3 × 3 grid of radios. Positions are logical
 * (start/end), so the grid mirrors in right-to-left languages along with the page.
 */
export function PositionPicker({
  legend,
  name,
  value,
  onChange,
  disabled = [],
}: PositionPickerProps) {
  const { t } = useUi();
  const id = useId();
  return (
    <fieldset className="ui-position">
      <legend className="ui-field-label">{legend}</legend>
      <div className="ui-position-grid">
        {POSITIONS.map((p) => (
          <label key={p} className="ui-position-cell" htmlFor={`${id}-${p}`}>
            <input
              id={`${id}-${p}`}
              type="radio"
              className="ui-position-input"
              name={name}
              value={p}
              checked={value === p}
              disabled={disabled.includes(p)}
              onChange={() => {
                onChange(p);
              }}
            />
            <span className="ui-position-mark" />
            <span className="ui-visually-hidden">{t(`ui.position.${p}`)}</span>
          </label>
        ))}
      </div>
      <p className="ui-field-hint" aria-hidden="true">
        {t(`ui.position.${value}`)}
      </p>
    </fieldset>
  );
}

export interface BeforeAfterProps {
  before: ReactNode;
  after: ReactNode;
  /** Initial divider position, 0–100. */
  initial?: number;
}

/**
 * Compare two renders (original and result) with a divider. The divider is a native range input, so
 * it works with the keyboard and announces its value. "Before" sits at the inline start. The split is
 * a custom property set from script (CSSOM), not a `style` attribute; before hydration it sits in
 * the middle.
 */
export function BeforeAfter({ before, after, initial = 50 }: BeforeAfterProps) {
  const { t } = useUi();
  const root = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(initial);
  useEffect(() => {
    root.current?.style.setProperty('--ui-split', `${String(split)}%`);
  }, [split]);
  return (
    <figure className="ui-before-after" ref={root}>
      <div className="ui-before-after-stage">
        <div className="ui-before-after-pane" data-pane="before">
          {before}
        </div>
        <div className="ui-before-after-pane" data-pane="after">
          {after}
        </div>
        <span className="ui-before-after-divider" aria-hidden="true" />
      </div>
      <figcaption className="ui-before-after-legend">
        <span>{t('ui.beforeAfter.before')}</span>
        <span>{t('ui.beforeAfter.after')}</span>
      </figcaption>
      <input
        type="range"
        className="ui-before-after-range"
        min={0}
        max={100}
        value={split}
        aria-label={t('ui.beforeAfter.divider')}
        onChange={(e) => {
          setSplit(e.target.valueAsNumber);
        }}
      />
    </figure>
  );
}
