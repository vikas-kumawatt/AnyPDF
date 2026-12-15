import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { formatNumber } from '@anypdf/i18n';
import { useUi } from '../i18n.tsx';
import { Icon } from '../icons.tsx';
import { Field } from './Field.tsx';

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'style' | 'id' | 'type'>;

interface LabelledProps {
  label: ReactNode;
  hint?: ReactNode | undefined;
  error?: string | undefined;
  optional?: boolean | undefined;
}

export interface InputProps extends NativeInput, LabelledProps {
  type?: 'text' | 'email' | 'search' | 'url' | 'password';
}

/** A labelled text input. */
export function Input({ label, hint, error, optional, type = 'text', ...rest }: InputProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <input
          {...rest}
          id={id}
          type={type}
          className="ui-input"
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          required={!optional}
        />
      )}
    </Field>
  );
}

export interface NumberInputProps extends Omit<NativeInput, 'value' | 'onChange'>, LabelledProps {
  value: number | '';
  onChange: (value: number | '') => void;
  /** The unit shown after the box (already translated: "mm", "pt", "%"). */
  unit: string;
}

/** A number with its unit. The unit is visible text after the box and part of the description. */
export function NumberInput({
  label,
  hint,
  error,
  optional,
  value,
  onChange,
  unit,
  ...rest
}: NumberInputProps) {
  const { t } = useUi();
  const unitId = useId();
  return (
    <Field label={label} hint={hint} error={error} optional={optional} describedBy={unitId}>
      {({ id, describedBy, invalid }) => (
        <div className="ui-number">
          <input
            {...rest}
            id={id}
            type="number"
            inputMode="decimal"
            className="ui-input"
            value={value}
            onChange={(e) => {
              onChange(e.target.value === '' ? '' : e.target.valueAsNumber);
            }}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            required={!optional}
          />
          <span className="ui-number-unit" aria-hidden="true">
            {unit}
          </span>
          <span id={unitId} className="ui-visually-hidden">
            {t('ui.field.unit', { unit })}
          </span>
        </div>
      )}
    </Field>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'style' | 'id'>, LabelledProps {
  options: readonly SelectOption[];
}

/** A labelled native select: the platform's own list, keyboard and screen-reader support. */
export function Select({ label, hint, error, optional, options, ...rest }: SelectProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <span className="ui-select">
          <select
            {...rest}
            id={id}
            className="ui-input"
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            required={!optional}
          >
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </span>
      )}
    </Field>
  );
}

export interface CheckboxProps extends Omit<NativeInput, 'type'> {
  label: ReactNode;
  hint?: ReactNode | undefined;
}

/** A native checkbox in the action colour, with its label and an optional hint. */
export function Checkbox({ label, hint, ...rest }: CheckboxProps) {
  const id = useId();
  return (
    <div className="ui-check">
      <input
        {...rest}
        id={id}
        type="checkbox"
        className="ui-check-input"
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      <label htmlFor={id} className="ui-check-label">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="ui-field-hint ui-check-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface RadioGroupProps {
  legend: ReactNode;
  name: string;
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode | undefined;
}

/** Native radios in a fieldset: arrow keys move between them. */
export function RadioGroup({ legend, name, options, value, onChange, hint }: RadioGroupProps) {
  const id = useId();
  return (
    <fieldset className="ui-fieldset" aria-describedby={hint ? `${id}-hint` : undefined}>
      <legend className="ui-field-label">{legend}</legend>
      {hint ? (
        <p id={`${id}-hint`} className="ui-field-hint">
          {hint}
        </p>
      ) : null}
      {options.map((o) => (
        <div className="ui-check" key={o.value}>
          <input
            id={`${id}-${o.value}`}
            type="radio"
            className="ui-check-input"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => {
              onChange(o.value);
            }}
          />
          <label htmlFor={`${id}-${o.value}`} className="ui-check-label">
            {o.label}
          </label>
        </div>
      ))}
    </fieldset>
  );
}

export interface SegmentedControlProps {
  legend: ReactNode;
  name: string;
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
  /** Hide the legend visually (it stays the group's name). */
  hideLegend?: boolean;
}

/**
 * A row of mutually exclusive choices (radios). The chosen one is filled with `color.action`,
 * bold, and has a check mark, so it doesn't rely on the fill alone.
 */
export function SegmentedControl({
  legend,
  name,
  options,
  value,
  onChange,
  hideLegend = false,
}: SegmentedControlProps) {
  return (
    <fieldset className="ui-segmented">
      <legend className={hideLegend ? 'ui-visually-hidden' : 'ui-field-label'}>{legend}</legend>
      <div className="ui-segmented-row">
        {options.map((o) => (
          <label className="ui-segment" key={o.value}>
            <input
              type="radio"
              className="ui-segment-input"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => {
                onChange(o.value);
              }}
            />
            <span className="ui-segment-face">
              <Icon name="check" size="sm" />
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export interface ToggleProps {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: ReactNode | undefined;
  disabled?: boolean;
}

/** An on/off switch (`role="switch"`). On = filled track with the knob at the end; off = outlined, knob at the start. */
export function Toggle({ label, checked, onChange, hint, disabled = false }: ToggleProps) {
  const id = useId();
  return (
    <div className="ui-toggle">
      <label htmlFor={id} className="ui-check-label">
        {label}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        className="ui-switch"
        aria-checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
        onClick={() => {
          onChange(!checked);
        }}
      >
        <span className="ui-switch-knob" />
      </button>
      {hint ? (
        <p id={`${id}-hint`} className="ui-field-hint ui-toggle-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface SliderProps {
  label: ReactNode;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  /** Formats the shown value; defaults to the locale's number format. */
  format?: (value: number) => string;
  hint?: ReactNode | undefined;
}

/** A native range input with the current value printed beside it (and as `aria-valuetext`). */
export function Slider({ label, value, onChange, min, max, step = 1, format, hint }: SliderProps) {
  const { locale } = useUi();
  const text = format ? format(value) : formatNumber(locale, value);
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <div className="ui-slider">
          <input
            id={id}
            type="range"
            className="ui-slider-input"
            min={min}
            max={max}
            step={step}
            value={value}
            aria-describedby={describedBy}
            aria-valuetext={text}
            onChange={(e) => {
              onChange(e.target.valueAsNumber);
            }}
          />
          <output htmlFor={id} className="ui-slider-value">
            {text}
          </output>
        </div>
      )}
    </Field>
  );
}
