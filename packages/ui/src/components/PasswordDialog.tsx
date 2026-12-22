import { useEffect, useRef, useState } from 'react';
import { useUi } from '../i18n.tsx';
import { Button } from './Button.tsx';
import { Checkbox, Input } from './Inputs.tsx';
import { Dialog } from './Overlays.tsx';
import { StatusMessage } from './Status.tsx';

export interface PasswordDialogProps {
  open: boolean;
  /** The file's name, shown so the person knows which file it is. */
  fileName: string;
  /** `wrong`: the last password didn't open the file; the field says so. */
  reason: 'required' | 'wrong';
  /**
   * Changes with every new question (another file, another try): the field is emptied and focused.
   */
  requestKey: string | number;
  /**
   * For a tool's result: `true` shows "Keep this password on the result" (ticked by default),
   * `false` says the result won't have a password. Leave out where there is no result (the viewer).
   */
  canKeepOnResult?: boolean | undefined;
  onSubmit: (answer: { password: string; keepOnResult?: boolean }) => void;
  /** Cancel, Escape, the scrim and the close button. */
  onCancel: () => void;
}

/**
 * Asks for an encrypted file's password (PRD R-C8, P1-21). The password is only in the field until
 * it is submitted or cancelled, then the field is emptied; it is never written to storage, a log,
 * React state or the URL. The field has no `name` and no form around it, and asks browsers not to fill it or offer to
 * save it (a PDF's password is not a password for this site).
 */
export function PasswordDialog({
  open,
  fileName,
  reason,
  requestKey,
  canKeepOnResult,
  onSubmit,
  onCancel,
}: PasswordDialogProps) {
  const { t } = useUi();
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(true);
  const [empty, setEmpty] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  // The field is uncontrolled on purpose: a controlled React input mirrors its value into the
  // `value` attribute, which would put the password in the DOM's markup.
  const input = () => field.current?.querySelector('input') ?? undefined;
  const clear = () => {
    const el = input();
    if (el !== undefined) el.value = '';
  };

  // A new question: start empty, hidden, with the default (keep the password), and focus the field.
  useEffect(() => {
    clear();
    setShow(false);
    setKeep(true);
    setEmpty(false);
    if (open) input()?.focus();
  }, [requestKey, open]);

  const submit = () => {
    const password = input()?.value ?? '';
    if (password === '') {
      setEmpty(true);
      input()?.focus();
      return;
    }
    clear();
    onSubmit(canKeepOnResult === true ? { password, keepOnResult: keep } : { password });
  };
  const cancel = () => {
    clear();
    onCancel();
  };

  const error = empty
    ? t('ui.passwordDialog.empty')
    : reason === 'wrong'
      ? t('ui.passwordDialog.wrong', { name: fileName })
      : undefined;

  return (
    <Dialog
      open={open}
      onClose={cancel}
      title={t('ui.passwordDialog.title')}
      className="ui-password-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={cancel} data-password-cancel="">
            {t('ui.passwordDialog.cancel')}
          </Button>
          <Button variant="primary" onClick={submit} data-password-submit="">
            {t('ui.passwordDialog.submit')}
          </Button>
        </>
      }
    >
      <div className="ui-password-dialog-body" data-password-reason={reason}>
        <p>{t('ui.passwordDialog.body', { name: fileName })}</p>
        <div ref={field}>
          <Input
            label={t('ui.passwordDialog.label')}
            type={show ? 'text' : 'password'}
            defaultValue=""
            error={error}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            data-autofocus=""
            data-password-input=""
            onChange={() => {
              setEmpty(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
          />
        </div>
        <Checkbox
          label={t('ui.passwordDialog.show')}
          checked={show}
          onChange={(e) => {
            setShow(e.currentTarget.checked);
          }}
        />
        {canKeepOnResult === true ? (
          <Checkbox
            label={t('ui.passwordDialog.keep')}
            hint={t('ui.passwordDialog.keepHint')}
            checked={keep}
            data-password-keep=""
            onChange={(e) => {
              setKeep(e.currentTarget.checked);
            }}
          />
        ) : null}
        {canKeepOnResult === false ? (
          <StatusMessage status="info">{t('ui.passwordDialog.noKeep')}</StatusMessage>
        ) : null}
        <p className="ui-field-hint">{t('ui.passwordDialog.privacy')}</p>
      </div>
    </Dialog>
  );
}
