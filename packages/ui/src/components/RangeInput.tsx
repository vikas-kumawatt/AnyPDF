import { formatList, formatNumber } from '@anypdf/i18n';
import { useId, useMemo, type ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { parsePageRange, toRuns, type RangeError } from '../range.ts';
import { Field } from './Field.tsx';

export interface RangeInputProps {
  label: ReactNode;
  value: string;
  onChange: (value: string, pages: number[] | null) => void;
  /** Pages in the document. */
  pageCount: number;
}

/**
 * Page ranges as text (`1-5, 8, 10-`, `odd`, `even`, `last`; design.md §6). The keywords are
 * localised and English always works. Below the box it says which pages that means, or what is wrong.
 */
export function RangeInput({ label, value, onChange, pageCount }: RangeInputProps) {
  const { t, locale } = useUi();
  const summaryId = useId();
  const keywords = useMemo(
    () => ({ odd: t('ui.range.odd'), even: t('ui.range.even'), last: t('ui.range.last') }),
    [t],
  );
  const result = parsePageRange(value, pageCount, keywords, locale);
  const message = (e: RangeError) =>
    e.kind === 'empty'
      ? t('ui.range.errorEmpty')
      : e.kind === 'invalid'
        ? t('ui.range.errorInvalid', { part: e.part })
        : t('ui.range.errorOutOfRange', { page: e.page, count: pageCount });
  const summary = result.ok
    ? t('ui.range.summary', {
        count: result.pages.length,
        pages: formatList(
          locale,
          toRuns(result.pages).map(([a, b]) =>
            a === b
              ? formatNumber(locale, a)
              : `${formatNumber(locale, a)}–${formatNumber(locale, b)}`,
          ),
          { type: 'unit', style: 'short' },
        ),
      })
    : null;
  return (
    <Field
      label={label}
      hint={t('ui.range.hint')}
      error={!result.ok && value.trim() ? message(result.error) : undefined}
      describedBy={summary ? summaryId : undefined}
    >
      {({ id, describedBy, invalid }) => (
        <>
          <input
            id={id}
            type="text"
            inputMode="text"
            spellCheck={false}
            autoComplete="off"
            className="ui-input ui-range-input"
            value={value}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            onChange={(e) => {
              const r = parsePageRange(e.target.value, pageCount, keywords, locale);
              onChange(e.target.value, r.ok ? r.pages : null);
            }}
          />
          {summary ? (
            <p id={summaryId} className="ui-range-summary" aria-live="polite">
              {summary}
            </p>
          ) : null}
        </>
      )}
    </Field>
  );
}
