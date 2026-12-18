import { formatBytes, type IslandI18n } from '@anypdf/i18n';
import {
  createPackManager,
  PackError,
  packDownloadSize,
  type InstalledPack,
  type PackManager,
  type PackManifest,
} from '@anypdf/storage/packs';
import {
  Button,
  PackConsentDialog,
  StatusMessage,
  UiProvider,
  type PackDialogState,
  type PackFailure,
} from '@anypdf/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from './useT.ts';

/**
 * /dev/packs/ (P1-07): installs, checks and removes the synthetic developer test pack with the real
 * pack manager and consent dialog. e2e/packs.spec.ts drives it. This is also the reference wiring for
 * the job system (P1-08) and Settings → Offline packs (P1-18).
 */
export interface PackDemoProps {
  i18n: IslandI18n;
  /** Pack id, `dev-test` (apps/web/scripts/lib/test-pack.ts). */
  packId: string;
}

type Check = { kind: 'ok'; count: number } | { kind: 'failed'; count: number } | undefined;

/** Maps the manager's error codes to the dialog's failure messages. */
export function packFailure(error: unknown): PackFailure | 'aborted' {
  if (!(error instanceof PackError)) return 'other';
  switch (error.code) {
    case 'aborted':
      return 'aborted';
    case 'network':
      return 'network';
    case 'integrity':
      return 'integrity';
    case 'quota-exceeded':
      return 'quota';
    default:
      return 'other';
  }
}

function Demo({ i18n, packId }: PackDemoProps) {
  const t = useT(i18n);
  const name = t('pages.devPacks.packName');
  const [manager, setManager] = useState<PackManager | undefined>();
  const abortRef = useRef<AbortController | null>(null);
  const [ready, setReady] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [installed, setInstalled] = useState<InstalledPack | undefined>();
  const [manifest, setManifest] = useState<PackManifest | undefined>();
  const [dialog, setDialog] = useState<PackDialogState | 'closed'>('closed');
  const [loaded, setLoaded] = useState(0);
  const [failure, setFailure] = useState<PackFailure | undefined>();
  const [check, setCheck] = useState<Check>();
  const [manifestError, setManifestError] = useState(false);

  useEffect(() => {
    if (typeof caches === 'undefined') {
      setUnsupported(true);
      setReady(true);
      return;
    }
    const manager = createPackManager();
    setManager(manager);
    const refresh = (): void => {
      void manager.get(packId).then(setInstalled);
    };
    const unsubscribe = manager.subscribe(refresh);
    void manager.get(packId).then((p) => {
      setInstalled(p);
      setReady(true);
    });
    return unsubscribe;
  }, [packId]);

  async function openDialog(): Promise<void> {
    if (!manager) return;
    setManifestError(false);
    setCheck(undefined);
    try {
      setManifest(await manager.fetchManifest(packId));
      setFailure(undefined);
      setDialog('consent');
    } catch {
      setManifestError(true);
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
        setFailure(kind);
        setDialog('failed');
      }
    } finally {
      abortRef.current = null;
    }
  }

  function close(): void {
    abortRef.current?.abort();
    setDialog('closed');
  }

  async function runCheck(): Promise<void> {
    if (!manager || !installed) return;
    try {
      // Read every file back from Cache Storage (no network), then re-hash them all.
      for (const file of installed.manifest.files) await manager.file(packId, file.name);
      const result = await manager.verify(packId);
      setCheck(
        result.ok
          ? { kind: 'ok', count: installed.manifest.files.length }
          : { kind: 'failed', count: result.failed.length },
      );
    } catch {
      setCheck({ kind: 'failed', count: installed.manifest.files.length });
    }
  }

  async function remove(): Promise<void> {
    if (!manager) return;
    setCheck(undefined);
    await manager.remove(packId);
  }

  return (
    <div className="dev-packs" data-ready={ready ? 'true' : undefined}>
      {unsupported ? (
        <StatusMessage status="warning">{t('pages.devPacks.unsupported')}</StatusMessage>
      ) : null}
      <p data-pack-status={installed ? 'installed' : 'none'}>
        {installed
          ? t('pages.devPacks.statusInstalled', {
              name,
              version: installed.version,
              size: formatBytes(i18n.locale, installed.size),
            })
          : t('pages.devPacks.statusNone', { name })}
      </p>
      <div className="dev-packs-actions">
        <Button
          variant="primary"
          icon="download"
          disabled={!ready || unsupported}
          onClick={() => void openDialog()}
        >
          {t('pages.devPacks.install', { name })}
        </Button>
        <Button disabled={!installed} onClick={() => void runCheck()}>
          {t('pages.devPacks.check')}
        </Button>
        <Button variant="destructive" disabled={!installed} onClick={() => void remove()}>
          {t('pages.devPacks.remove', { name })}
        </Button>
      </div>
      {manifestError ? (
        <StatusMessage status="error" live>
          {t('pages.devPacks.manifestFailed', { name })}
        </StatusMessage>
      ) : null}
      {check ? (
        <div data-pack-check={check.kind}>
          <StatusMessage status={check.kind === 'ok' ? 'success' : 'error'} live>
            {check.kind === 'ok'
              ? t('pages.devPacks.checkOk', { count: check.count })
              : t('pages.devPacks.checkFailed', { count: check.count })}
          </StatusMessage>
        </div>
      ) : null}
      {manifest ? (
        <PackConsentDialog
          open={dialog !== 'closed'}
          name={name}
          bytes={packDownloadSize(manifest)}
          licences={manifest.licences}
          state={dialog === 'closed' ? 'consent' : dialog}
          loaded={loaded}
          failure={failure}
          onDownload={() => void download()}
          onCancel={close}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

export default function PackDemo(props: PackDemoProps) {
  return (
    <UiProvider i18n={props.i18n}>
      <Demo {...props} />
    </UiProvider>
  );
}
