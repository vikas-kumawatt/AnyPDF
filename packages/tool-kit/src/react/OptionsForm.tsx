import {
  Checkbox,
  Input,
  NumberInput,
  RadioGroup,
  SegmentedControl,
  Select,
  Slider,
  Toggle,
  useUi,
} from '@anypdf/ui';
import type { MessageKey, MessageParams } from '@anypdf/i18n';
import { useCallback, type ReactNode } from 'react';
import type { FieldSpec } from '../options';

/**
 * `t` for keys built at run time from a manifest (`tools.<id>.options.<field>.label`). They can't be
 * checked by the type system, so the app's tests check every manifest's keys against the English
 * catalogue instead (apps/web/src/tools/manifests.test.ts).
 */
export function useLooseT(): (key: string, params?: MessageParams) => string {
  const { t } = useUi();
  return useCallback((key, params) => t(key as MessageKey, params), [t]);
}

export type OptionValues = Readonly<Record<string, unknown>>;

export interface OptionsFormProps {
  /** From `describeOptions(manifest.id, manifest.options)`. */
  fields: readonly FieldSpec[];
  values: OptionValues;
  onChange: (name: string, value: unknown) => void;
  /** Fields that failed validation (`validateOptions`). */
  invalid?: readonly string[];
  /** Extra controls at the end of the Advanced section (the output name pattern). */
  advancedExtra?: ReactNode;
}

/**
 * The options form generated from a manifest (architecture §6.1, design.md §4.2): every field with
 * its `@anypdf/ui` control, the advanced ones under a native disclosure ("Advanced ▸").
 */
export function OptionsForm({
  fields,
  values,
  onChange,
  invalid = [],
  advancedExtra,
}: OptionsFormProps) {
  const t = useLooseT();
  const basic = fields.filter((f) => !f.advanced);
  const advanced = fields.filter((f) => f.advanced);
  const render = (field: FieldSpec) => (
    <OptionField
      key={field.name}
      field={field}
      value={values[field.name]}
      onChange={(value) => {
        onChange(field.name, value);
      }}
      error={invalid.includes(field.name) ? t('app.tool.options.invalid') : undefined}
    />
  );
  return (
    <div className="tk-options" data-tk-options="">
      {basic.length === 0 && advanced.length === 0 ? (
        <p className="tk-muted">{t('app.tool.options.none')}</p>
      ) : null}
      {basic.map(render)}
      {advanced.length > 0 || advancedExtra !== undefined ? (
        <details className="tk-advanced">
          <summary className="tk-advanced-summary">{t('app.tool.options.advanced')}</summary>
          <div className="tk-options">
            {advanced.map(render)}
            {advancedExtra}
          </div>
        </details>
      ) : null}
    </div>
  );
}

interface OptionFieldProps {
  field: FieldSpec;
  value: unknown;
  onChange: (value: unknown) => void;
  error: string | undefined;
}

function OptionField({ field, value, onChange, error }: OptionFieldProps) {
  const t = useLooseT();
  const label = t(field.labelKey);
  const hint = field.hintKey === undefined ? undefined : t(field.hintKey);
  switch (field.kind) {
    case 'boolean': {
      const checked = value === true;
      return field.widget === 'checkbox' ? (
        <Checkbox
          label={label}
          hint={hint}
          name={field.name}
          checked={checked}
          onChange={(e) => {
            onChange(e.target.checked);
          }}
        />
      ) : (
        <Toggle label={label} hint={hint} checked={checked} onChange={onChange} />
      );
    }
    case 'enum': {
      const options = field.values.map((v, i) => ({ value: v, label: t(field.valueKeys[i] ?? v) }));
      const current = typeof value === 'string' ? value : field.defaultValue;
      if (field.widget === 'select') {
        return (
          <Select
            label={label}
            hint={hint}
            error={error}
            name={field.name}
            options={options}
            value={current}
            onChange={(e) => {
              onChange(e.target.value);
            }}
          />
        );
      }
      const Group = field.widget === 'radio' ? RadioGroup : SegmentedControl;
      return (
        <div className="tk-field" data-option={field.name}>
          <Group
            legend={label}
            name={field.name}
            options={options}
            value={current}
            onChange={onChange}
          />
          {hint !== undefined ? <p className="ui-field-hint">{hint}</p> : null}
        </div>
      );
    }
    case 'number': {
      const current = typeof value === 'number' ? value : field.defaultValue;
      if (field.widget === 'slider' && field.min !== undefined && field.max !== undefined) {
        return (
          <Slider
            label={label}
            hint={hint}
            value={current}
            min={field.min}
            max={field.max}
            {...(field.step === undefined ? {} : { step: field.step })}
            onChange={onChange}
          />
        );
      }
      return (
        <NumberInput
          label={label}
          hint={hint}
          error={error}
          name={field.name}
          value={typeof value === 'number' ? value : ''}
          min={field.min}
          max={field.max}
          step={field.step ?? 'any'}
          unit={field.unitKey === undefined ? '' : t(field.unitKey)}
          onChange={onChange}
        />
      );
    }
    case 'text':
      return (
        <Input
          label={label}
          hint={hint}
          error={error}
          name={field.name}
          optional
          value={typeof value === 'string' ? value : ''}
          maxLength={field.maxLength}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
      );
  }
}
