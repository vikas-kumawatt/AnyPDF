import { formatBytes, formatPercent } from '@anypdf/i18n';
import {
  clearAllData,
  createStorageEstimateStore,
  getPersistence,
  requestPersistence,
  type AppStorage,
  type ClearAllReport,
  type PersistenceState,
} from '@anypdf/storage';
import { Button, Checkbox, Dialog, StatusMessage, useUi } from '@anypdf/ui';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { appDiagnosticsLog } from '../../features/diagnostics/app-log.ts';
import { openAppStorage } from '../../jobs/storage.ts';
import type { SettingsT } from './types.ts';

/**
 * Settings → Storage (P1-18, PLAT-09, ADR-0004 §3.4–3.6): the quota estimate, whether files are kept
 * across reloads, protection from eviction (`navigator.storage.persist()`), and "Clear all data".
 *
 * - Files kept: the storage is opened exactly as the workspace opens it, and `files.persistent` says
 *   whether OPFS or only memory is available (WebKit's ephemeral sessions, private browsing).
 * - Persistence is never awaited on a path that blocks the page: Firefox asks the person and the
 *   promise waits for their answer, or for ever if they ignore it (memory.md 2026-12-18). The button
 *   explains the prompt first; while it waits, the rest of the page works.
 * - Clear all data closes this screen's database connection first, keeps the offline app unless asked
 *   (ADR-0004 §6 question 1), and reports what it could not remove rather than claiming success.
 */
export interface StorageSettingsProps {
  readonly t: SettingsT;
  /** Called after "Clear all data", so other sections re-read what they show. */
  readonly onCleared: () => void;
}

type FilesKept = 'checking' | 'kept' | 'memory' | 'unavailable';
type Persistence = PersistenceState | 'checking' | 'asking' | 'refused';
type ClearState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'confirm' }
  | { readonly kind: 'working' }
  | { readonly kind: 'done'; readonly report: ClearAllReport; readonly keptApp: boolean }
  | { readonly kind: 'failed' };

export function StorageSettings({ t, onCleared }: StorageSettingsProps) {
  const { locale } = useUi();
  const estimates = useMemo(() => createStorageEstimateStore(), []);
  const estimate = useSyncExternalStore(estimates.subscribe, estimates.getSnapshot);
  const [filesKept, setFilesKept] = useState<FilesKept>('checking');
  const [persistence, setPersistence] = useState<Persistence>('checking');
  const [clear, setClear] = useState<ClearState>({ kind: 'idle' });
  const [removeOfflineApp, setRemoveOfflineApp] = useState(false);
  const storage = useRef<AppStorage | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    openAppStorage().then(
      (opened) => {
        if (!mounted.current) {
          opened.db.close();
          return;
        }
        storage.current = opened;
        setFilesKept(opened.files.persistent ? 'kept' : 'memory');
      },
      (error: unknown) => {
        if (!mounted.current) return;
        appDiagnosticsLog().recordFailure(error);
        setFilesKept('unavailable');
      },
    );
    getPersistence().then(
      (state) => {
        if (mounted.current) setPersistence(state);
      },
      () => {
        if (mounted.current) setPersistence('unsupported');
      },
    );
    return () => {
      mounted.current = false;
      storage.current?.db.close();
      storage.current = undefined;
    };
  }, []);

  function askPersistence(): void {
    setPersistence('asking');
    // Not awaited by anything else on the page: Firefox waits for the person's answer.
    void requestPersistence().then((state) => {
      if (mounted.current) setPersistence(state === 'denied' ? 'refused' : state);
    });
  }

  async function clearAll(): Promise<void> {
    const keptApp = !removeOfflineApp;
    setClear({ kind: 'working' });
    try {
      const opened = storage.current;
      storage.current = undefined;
      const report = await clearAllData({
        includeOfflineApp: removeOfflineApp,
        close: opened ? [opened.db] : [],
      });
      if (!mounted.current) return;
      setClear({ kind: 'done', report, keptApp });
    } catch (error) {
      appDiagnosticsLog().recordFailure(error);
      if (mounted.current) setClear({ kind: 'failed' });
    }
    void estimates.refresh();
    onCleared();
  }

  const persistenceText: Record<Persistence, string | undefined> = {
    checking: undefined,
    granted: t('app.settings.storage.persistence.granted'),
    denied: t('app.settings.storage.persistence.denied'),
    unsupported: t('app.settings.storage.persistence.unsupported'),
    asking: t('app.settings.storage.persistence.asking'),
    refused: t('app.settings.storage.persistence.refused'),
  };

  return (
    <div className="settings-group" data-settings-storage>
      <div className="settings-block" data-storage-usage={estimate.level}>
        <h3>{t('app.settings.storage.usage')}</h3>
        {/* Text only: a coloured browser meter would break the monochrome rule (design.md §2.5). */}
        <p data-storage-usage-text>
          {estimate.level === 'unknown'
            ? t('app.settings.storage.usageUnknown')
            : t('app.settings.storage.usageDetail', {
                used: formatBytes(locale, estimate.usage),
                quota: formatBytes(locale, estimate.quota),
                percent: formatPercent(locale, estimate.fraction),
              })}
        </p>
        <p className="settings-note">{t('app.settings.storage.usageNote')}</p>
        {estimate.level === 'low' || estimate.level === 'critical' ? (
          <StatusMessage status={estimate.level === 'critical' ? 'error' : 'warning'}>
            {t(`app.settings.storage.${estimate.level}`)}
          </StatusMessage>
        ) : null}
      </div>

      <div className="settings-block" data-files-kept={filesKept}>
        {filesKept === 'checking' ? (
          <p role="status">{t('app.settings.storage.loading')}</p>
        ) : filesKept === 'kept' ? (
          <p>{t('app.settings.storage.filesKept')}</p>
        ) : filesKept === 'memory' ? (
          <StatusMessage status="warning" title={t('app.settings.storage.filesNotKeptTitle')}>
            {t('app.settings.storage.filesNotKept')}
          </StatusMessage>
        ) : (
          <StatusMessage status="warning">
            {t('app.settings.storage.storageUnavailable')}
          </StatusMessage>
        )}
      </div>

      <div className="settings-block" data-persistence={persistence}>
        <h3>{t('app.settings.storage.persistence.title')}</h3>
        {persistenceText[persistence] === undefined ? null : (
          <p role={persistence === 'asking' ? 'status' : undefined}>
            {persistenceText[persistence]}
          </p>
        )}
        {persistence === 'denied' || persistence === 'refused' ? (
          <>
            <p className="settings-note">{t('app.settings.storage.persistence.explain')}</p>
            <div className="settings-actions">
              <Button onClick={askPersistence} data-persistence-ask>
                {t('app.settings.storage.persistence.ask')}
              </Button>
            </div>
          </>
        ) : null}
      </div>

      <div className="settings-block">
        <p className="settings-note">{t('app.settings.storage.clear.hint')}</p>
        <div className="settings-actions">
          <Button
            variant="destructive"
            icon="trash"
            disabled={clear.kind === 'working'}
            onClick={() => {
              setRemoveOfflineApp(false);
              setClear({ kind: 'confirm' });
            }}
            data-clear-all
          >
            {t('app.settings.storage.clear.button')}
          </Button>
        </div>
        {clear.kind === 'working' ? (
          <p role="status">{t('app.settings.storage.clear.working')}</p>
        ) : null}
        {clear.kind === 'done' ? (
          <div data-clear-result={clear.report.complete ? 'complete' : 'partial'}>
            <StatusMessage status={clear.report.complete ? 'success' : 'warning'} live>
              {clear.report.complete
                ? clear.keptApp
                  ? t('app.settings.storage.clear.doneKeptApp')
                  : t('app.settings.storage.clear.done')
                : t('app.settings.storage.clear.partial')}
            </StatusMessage>
          </div>
        ) : null}
        {clear.kind === 'failed' ? (
          <div data-clear-result="failed">
            <StatusMessage status="error" live>
              {t('app.settings.storage.clear.failed')}
            </StatusMessage>
          </div>
        ) : null}
      </div>

      <Dialog
        open={clear.kind === 'confirm'}
        onClose={() => {
          setClear({ kind: 'idle' });
        }}
        title={t('app.settings.storage.clear.title')}
        footer={
          <>
            <Button
              onClick={() => {
                setClear({ kind: 'idle' });
              }}
            >
              {t('app.settings.storage.clear.cancel')}
            </Button>
            <Button
              variant="destructive"
              icon="trash"
              onClick={() => void clearAll()}
              data-clear-confirm
            >
              {t('app.settings.storage.clear.confirm')}
            </Button>
          </>
        }
      >
        <p>{t('app.settings.storage.clear.lead')}</p>
        <ul>
          <li>{t('app.settings.storage.clear.files')}</li>
          <li>{t('app.settings.storage.clear.packs')}</li>
          <li>{t('app.settings.storage.clear.settings')}</li>
        </ul>
        <p>
          <strong>{t('app.settings.storage.clear.cannotUndo')}</strong>
        </p>
        <Checkbox
          label={t('app.settings.storage.clear.offlineApp')}
          hint={t('app.settings.storage.clear.offlineAppHint')}
          checked={removeOfflineApp}
          onChange={(e) => {
            setRemoveOfflineApp(e.currentTarget.checked);
          }}
          data-clear-offline-app
        />
      </Dialog>
    </div>
  );
}
