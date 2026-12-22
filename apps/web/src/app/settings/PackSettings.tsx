import { formatBytes, type MessageKey } from '@anypdf/i18n';
import {
  createPackManager,
  packDownloadSize,
  type InstalledPack,
  type PackManager,
  type PackManifest,
} from '@anypdf/storage/packs';
import {
  Button,
  PackConsentDialog,
  StatusMessage,
  useUi,
  type PackDialogState,
  type PackFailure,
} from '@anypdf/ui';
import { useEffect, useRef, useState } from 'react';
import { appDiagnosticsLog } from '../../features/diagnostics/app-log.ts';
import { packFailure } from '../../features/pack-failure.ts';
import type { SettingsT } from './types.ts';

/**
 * Settings → Offline packs (P1-18, design.md §4.6, PLAT-02): every pack this build serves, plus any
 * installed pack it no longer serves, with its state and Download (after the consent dialog, P1-07),
 * Check (re-hash from Cache Storage) and Remove. Installs and removals in other tabs show up here
 * (`subscribe`). The storage used is shown in Settings → Storage.
 */
export interface PackSettingsProps {
  readonly t: SettingsT;
  /** Ids of the packs this build serves (scripts/lib/packs.ts, passed in by the page). */
  readonly packIds: readonly string[];
  /** Changes after "Clear all data", so the list is read again. */
  readonly generation: number;
}

/** Display names of the packs (the manifest's id is not a UI string). */
const PACK_NAMES: Readonly<Record<string, MessageKey>> = {
  'dev-test': 'app.settings.packs.names.devTest',
};

type Message =
  | { readonly kind: 'checkOk' | 'checkFailed' | 'manifestFailed' | 'removed'; readonly id: string }
  | undefined;

export function PackSettings({ t, packIds, generation }: PackSettingsProps) {
  const { locale } = useUi();
  const [manager, setManager] = useState<PackManager | undefined>();
  const [unsupported, setUnsupported] = useState(false);
  const [installed, setInstalled] = useState<readonly InstalledPack[] | undefined>();
  const [manifest, setManifest] = useState<PackManifest | undefined>();
  const [dialog, setDialog] = useState<PackDialogState | 'closed'>('closed');
  const [loaded, setLoaded] = useState(0);
  const [failure, setFailure] = useState<PackFailure | undefined>();
  const [message, setMessage] = useState<Message>();
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof caches === 'undefined') {
      setUnsupported(true);
      return;
    }
    const next = createPackManager();
    setManager(next);
    let alive = true;
    const refresh = (): void => {
      next.list().then(
        (list) => {
          if (alive) setInstalled(list);
        },
        () => {
          if (alive) setInstalled([]);
        },
      );
    };
    const unsubscribe = next.subscribe(refresh);
    refresh();
    return () => {
      alive = false;
      unsubscribe();
      abortRef.current?.abort();
    };
  }, [generation]);

  const name = (id: string): string => {
    const key = PACK_NAMES[id];
    return key === undefined ? id : t(key);
  };

  async function openDialog(id: string): Promise<void> {
    if (!manager) return;
    setMessage(undefined);
    try {
      setManifest(await manager.fetchManifest(id));
      setFailure(undefined);
      setDialog('consent');
    } catch (error) {
      appDiagnosticsLog().recordFailure(error);
      setMessage({ kind: 'manifestFailed', id });
    }
  }

  async function download(): Promise<void> {
    if (!manager || !manifest) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setLoaded(0);
    setDialog('downloading');
    try {
      await manager.install(manifest, {
        signal: controller.signal,
        onProgress: (p) => {
          setLoaded(p.loaded);
        },
      });
      setDialog('ready');
    } catch (error) {
      const kind = packFailure(error);
      if (kind === 'aborted') {
        setDialog('closed');
      } else {
        appDiagnosticsLog().recordFailure(error);
        setFailure(kind);
        setDialog('failed');
      }
    } finally {
      abortRef.current = null;
    }
  }

  function closeDialog(): void {
    abortRef.current?.abort();
    setDialog('closed');
  }

  async function check(pack: InstalledPack): Promise<void> {
    if (!manager) return;
    setMessage(undefined);
    try {
      const result = await manager.verify(pack.id);
      setMessage({ kind: result.ok ? 'checkOk' : 'checkFailed', id: pack.id });
    } catch (error) {
      appDiagnosticsLog().recordFailure(error);
      setMessage({ kind: 'checkFailed', id: pack.id });
    }
  }

  async function remove(id: string): Promise<void> {
    if (!manager) return;
    setMessage(undefined);
    await manager.remove(id);
    setMessage({ kind: 'removed', id });
  }

  if (unsupported) {
    return <StatusMessage status="warning">{t('app.settings.packs.unsupported')}</StatusMessage>;
  }

  const ids = [...new Set([...packIds, ...(installed ?? []).map((p) => p.id)])];

  return (
    <div className="settings-group" data-packs={installed === undefined ? 'loading' : 'ready'}>
      {ids.length === 0 ? <p>{t('app.settings.packs.none')}</p> : null}
      <ul className="settings-packs">
        {ids.map((id) => {
          const pack = installed?.find((p) => p.id === id);
          const label = name(id);
          return (
            <li
              key={id}
              className="settings-pack"
              data-pack={id}
              data-pack-state={pack ? 'installed' : 'none'}
            >
              <div>
                <h3 className="settings-pack-name">{label}</h3>
                <p className="settings-note">
                  {pack
                    ? t('app.settings.packs.installed', {
                        version: pack.version,
                        size: formatBytes(locale, pack.size),
                      })
                    : t('app.settings.packs.notInstalled')}
                </p>
              </div>
              <div className="settings-actions">
                {pack ? (
                  <>
                    <Button onClick={() => void check(pack)} data-pack-check>
                      {t('app.settings.packs.check', { name: label })}
                    </Button>
                    <Button variant="destructive" onClick={() => void remove(id)} data-pack-remove>
                      {t('app.settings.packs.remove', { name: label })}
                    </Button>
                  </>
                ) : packIds.includes(id) ? (
                  <Button
                    variant="primary"
                    icon="download"
                    disabled={!manager || installed === undefined}
                    onClick={() => void openDialog(id)}
                    data-pack-download
                  >
                    {t('app.settings.packs.download', { name: label })}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {message ? (
        <div data-pack-message={message.kind}>
          <StatusMessage
            status={message.kind === 'checkOk' || message.kind === 'removed' ? 'success' : 'error'}
            live
          >
            {t(`app.settings.packs.${message.kind}`, { name: name(message.id) })}
          </StatusMessage>
        </div>
      ) : null}
      {manifest ? (
        <PackConsentDialog
          open={dialog !== 'closed'}
          name={name(manifest.id)}
          bytes={packDownloadSize(manifest)}
          licences={manifest.licences}
          state={dialog === 'closed' ? 'consent' : dialog}
          loaded={loaded}
          failure={failure}
          onDownload={() => void download()}
          onCancel={closeDialog}
          onClose={closeDialog}
        />
      ) : null}
    </div>
  );
}
