import { Button, Dialog, Input, Select } from '@anypdf/ui';
import { useState } from 'react';
import { MAX_PRESET_NAME } from '../presets';
import { NAME_TOKENS, patternProblem } from '../naming';
import { useLooseT } from './OptionsForm.tsx';

export interface PresetBarProps {
  /** Names of the saved presets. */
  presets: readonly string[];
  onApply: (name: string) => void;
  /** Returns false if the preset could not be saved (storage full or blocked). */
  onSave: (name: string) => boolean;
  onRemove: (name: string) => void;
}

/**
 * Named presets (PRD R-C9, design.md §4.2 "Preset · Save preset"). Choosing a preset applies it at
 * once; the last-used options are remembered without asking.
 */
export function PresetBar({ presets, onApply, onSave, onRemove }: PresetBarProps) {
  const t = useLooseT();
  const [selected, setSelected] = useState('');
  const [dialog, setDialog] = useState(false);
  const [name, setName] = useState('');
  const [failed, setFailed] = useState(false);
  const save = () => {
    if (onSave(name)) {
      setSelected(name.trim());
      setDialog(false);
    } else {
      setFailed(true);
    }
  };
  return (
    <div className="tk-presets" data-tk-presets="">
      {presets.length > 0 ? (
        <Select
          label={t('app.tool.presets.label')}
          optional
          options={[
            { value: '', label: t('app.tool.presets.none') },
            ...presets.map((p) => ({ value: p, label: p })),
          ]}
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            if (e.target.value !== '') onApply(e.target.value);
          }}
        />
      ) : null}
      <div className="tk-actions">
        <Button
          variant="secondary"
          onClick={() => {
            setName(selected);
            setFailed(false);
            setDialog(true);
          }}
        >
          {t('app.tool.presets.save')}
        </Button>
        {selected !== '' ? (
          <Button
            variant="ghost"
            onClick={() => {
              onRemove(selected);
              setSelected('');
            }}
          >
            {t('app.tool.presets.remove', { name: selected })}
          </Button>
        ) : null}
      </div>
      <Dialog
        open={dialog}
        onClose={() => {
          setDialog(false);
        }}
        title={t('app.tool.presets.saveTitle')}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setDialog(false);
              }}
            >
              {t('app.tool.presets.cancel')}
            </Button>
            <Button variant="primary" disabled={name.trim() === ''} onClick={save}>
              {t('app.tool.presets.save')}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() !== '') save();
          }}
        >
          <Input
            label={t('app.tool.presets.name')}
            hint={t('app.tool.presets.nameHint')}
            value={name}
            maxLength={MAX_PRESET_NAME}
            error={failed ? t('app.tool.presets.saveFailed') : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setFailed(false);
            }}
          />
        </form>
      </Dialog>
    </div>
  );
}

export interface NamingFieldProps {
  /** The pattern as typed; '' means the default. */
  value: string;
  defaultPattern: string;
  /** An example name for the current pattern (from `outputName`). */
  example: string;
  onChange: (value: string) => void;
}

/** The output name pattern (PRD R-C10), with the tokens it understands and a live example. */
export function NamingField({ value, defaultPattern, example, onChange }: NamingFieldProps) {
  const t = useLooseT();
  const problem = value === '' ? undefined : patternProblem(value);
  return (
    <div className="tk-field" data-tk-naming="">
      <Input
        label={t('app.tool.naming.label')}
        hint={t('app.tool.naming.hint', {
          tokens: NAME_TOKENS.map((token) => `{${token}}`).join(' '),
        })}
        optional
        placeholder={defaultPattern}
        value={value}
        error={problem === undefined ? undefined : t(`app.tool.naming.problem.${problem}`)}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      <p className="ui-field-hint" data-tk-naming-example="">
        {t('app.tool.naming.example', { name: example })}
      </p>
    </div>
  );
}
