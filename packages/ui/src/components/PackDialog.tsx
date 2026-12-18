import { formatBytes } from '@anypdf/i18n';
import { useId } from 'react';
import { useUi } from '../i18n.tsx';
import { Button } from './Button.tsx';
import { Progress } from './Feedback.tsx';
import { Dialog } from './Overlays.tsx';
import { StatusMessage } from './Status.tsx';

/** One component of a pack, from its manifest's `licences` (ADR-0003 §7). Data, shown as written. */
export interface PackLicenceInfo {
  name: string;
  version: string;
  spdx: string;
  /** Models only: shown before the download (ADR-0003 §7 "Model restrictions"). */
  useRestrictions?: string | undefined;
  attribution?: string | undefined;
}

export type PackDialogState = 'consent' | 'downloading' | 'ready' | 'failed';

/** Why a download failed, for the message. The app maps the pack manager's error codes to these. */
export type PackFailure = 'network' | 'integrity' | 'quota' | 'other';

export interface PackConsentDialogProps {
  open: boolean;
  /** The pack's display name, already translated ("Office", "OCR: English"). */
  name: string;
  /** Download size in bytes (`packDownloadSize(manifest)`). */
  bytes: number;
  licences: readonly PackLicenceInfo[];
  state: PackDialogState;
  /** Bytes received so far, while downloading. */
  loaded?: number | undefined;
  /** While `state` is `failed`. */
  failure?: PackFailure | undefined;
  /** "Download" and "Try again". Nothing downloads before this is pressed. */
  onDownload: () => void;
  /** "Cancel download" while downloading: the caller aborts. */
  onCancel: () => void;
  /** Escape, the scrim, the close button, "Not now" and "Close". The caller aborts a download in progress. */
  onClose: () => void;
}

const FAILURE_KEY = {
  network: 'ui.packDialog.failedNetwork',
  integrity: 'ui.packDialog.failedIntegrity',
  quota: 'ui.packDialog.failedQuota',
  other: 'ui.packDialog.failedOther',
} as const;

/**
 * Consent before a pack downloads (PLAT-02, architecture §7): the size, that it comes once from this
 * site and then works offline, the components and their licences, and any use restrictions, all
 * before the download button. Then progress with a cancel button, and the result.
 */
export function PackConsentDialog({
  open,
  name,
  bytes,
  licences,
  state,
  loaded,
  failure,
  onDownload,
  onCancel,
  onClose,
}: PackConsentDialogProps) {
  const { t, locale } = useUi();
  const componentsId = useId();
  const size = formatBytes(locale, bytes);
  const restricted = licences.filter((l) => l.useRestrictions ?? l.attribution);

  const footer =
    state === 'consent' ? (
      <>
        <Button variant="ghost" onClick={onClose}>
          {t('ui.action.notNow')}
        </Button>
        <Button variant="primary" icon="download" onClick={onDownload} data-autofocus>
          {t('ui.pack.download', { name, size })}
        </Button>
      </>
    ) : state === 'downloading' ? (
      <Button variant="secondary" onClick={onCancel}>
        {t('ui.packDialog.cancel')}
      </Button>
    ) : state === 'failed' ? (
      <>
        <Button variant="ghost" onClick={onClose}>
          {t('ui.action.close')}
        </Button>
        <Button variant="primary" onClick={onDownload}>
          {t('ui.pack.retry')}
        </Button>
      </>
    ) : (
      <Button variant="primary" onClick={onClose} data-autofocus>
        {t('ui.action.close')}
      </Button>
    );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('ui.packDialog.title', { name })}
      footer={footer}
      className="ui-pack-dialog"
    >
      <div className="ui-pack-dialog-body" data-state={state}>
        <p>{t('ui.pack.body', { name, size })}</p>
        <dl className="ui-pack-facts">
          <div>
            <dt>{t('ui.packDialog.size')}</dt>
            <dd>{size}</dd>
          </div>
          <div>
            <dt>{t('ui.packDialog.source')}</dt>
            <dd>{t('ui.packDialog.sourceValue')}</dd>
          </div>
        </dl>
        <section aria-labelledby={componentsId} className="ui-pack-components">
          <h3 id={componentsId} className="ui-pack-components-title">
            {t('ui.packDialog.components')}
          </h3>
          <ul>
            {licences.map((l) => (
              <li key={`${l.name}@${l.version}`}>
                {t('ui.packDialog.component', {
                  name: l.name,
                  version: l.version,
                  licence: l.spdx,
                })}
              </li>
            ))}
          </ul>
          <p className="ui-field-hint">{t('ui.packDialog.licencesHint')}</p>
        </section>
        {restricted.map((l) => (
          <StatusMessage
            key={`${l.name}@${l.version}`}
            status="warning"
            title={t('ui.packDialog.restrictions', { name: l.name })}
          >
            {l.useRestrictions ? <p>{l.useRestrictions}</p> : null}
            {l.attribution ? (
              <p>{t('ui.packDialog.attribution', { text: l.attribution })}</p>
            ) : null}
          </StatusMessage>
        ))}
        {state === 'downloading' ? (
          <Progress
            label={t('ui.pack.downloading', { name })}
            value={bytes > 0 && loaded !== undefined ? Math.min(1, loaded / bytes) : undefined}
            detail={t('ui.packDialog.bytes', {
              loaded: formatBytes(locale, loaded ?? 0),
              total: size,
            })}
          />
        ) : null}
        {state === 'ready' ? (
          <StatusMessage status="success" live>
            {t('ui.pack.ready', { name })}
          </StatusMessage>
        ) : null}
        {state === 'failed' ? (
          <StatusMessage status="error" live>
            {t(FAILURE_KEY[failure ?? 'other'], { name })}
          </StatusMessage>
        ) : null}
      </div>
    </Dialog>
  );
}
