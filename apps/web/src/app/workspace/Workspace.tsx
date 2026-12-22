import { formatBytes, formatDate, type IslandI18n, type MessageKey } from '@anypdf/i18n';
import {
  createStorageEstimateStore,
  StorageError,
  type AppStorage,
  type FileRecord,
  type StorageEstimateStore,
  type VersionRecord,
} from '@anypdf/storage';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorPanel,
  FileCard,
  Input,
  StatusMessage,
  UiProvider,
} from '@anypdf/ui';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useIntake, useIntakeHandler } from '../../intake/IntakeHost.tsx';
import {
  EMPTY_REPORT,
  IntakeNotices,
  isEmptyReport,
  type IntakeReport,
} from '../../intake/IntakeNotices.tsx';
import { sortFiles } from '../../intake/kinds.ts';
import { openAppStorage } from '../../jobs/storage.ts';
import { useT } from '../../islands/useT.ts';
import { ToolPicker } from './ToolPicker.tsx';
import type { ToolChoice } from './tool-choices.ts';

export type { ToolChoice } from './tool-choices.ts';

/**
 * The workspace (P1-25, PLAT-04, design.md §4.3): a file tray kept in OPFS through `@anypdf/storage`
 * (ADR-0004), with version history, rename, delete and the quota. Files survive a reload; where the
 * browser gives no OPFS (WebKit ephemeral sessions, some private modes) the storage package falls back
 * to memory and this screen says the files won't be kept.
 *
 * Privacy (PRD §6.3): file names are shown, never logged. Errors are mapped to messages, not printed.
 * Files come in through the app's intake (P1-16, `IntakeHost`): "Add files", a drop anywhere on the
 * page and a paste all add to the tray; types AnyPDF can't take are refused with a message.
 * "Open" goes to the viewer (P1-17); "Use in
 * tool…" lists the tools that read the file (`ToolPicker`) and opens the chosen one with it, leaving
 * the stored file and its versions as they are (`handOffStored` in `@anypdf/tool-kit`).
 * The app shell wires `hooks`; a hook left out hides its button.
 */
export interface WorkspaceHooks {
  /** Opens a file in the viewer (P1-17: `/{locale}/viewer/?file=<id>`). */
  readonly open?: (fileId: string) => void;
  /**
   * "Use in tool…": every framework tool with its localised name (the picker keeps those that read
   * the file), and `start`, which opens the chosen tool's page with the file. `start` must leave the
   * stored file alone. Hidden while files are kept in memory only: a new page can't read them.
   */
  readonly useInTool?: {
    readonly tools: readonly ToolChoice[];
    readonly start: (fileId: string, toolId: string) => Promise<void>;
  };
}

export interface WorkspaceProps {
  /** `islandMessages(locale, ['common', 'app', 'ui'])`. */
  readonly i18n: IslandI18n;
  readonly hooks?: WorkspaceHooks;
}

interface Entry {
  readonly file: FileRecord;
  readonly versions: VersionRecord[];
}

type Phase = 'loading' | 'ready' | 'unavailable';

function failureKey(error: unknown): MessageKey {
  return error instanceof StorageError && error.code === 'quota-exceeded'
    ? 'app.workspace.failed.quota'
    : 'app.workspace.failed.other';
}

export default function Workspace({ i18n, hooks = {} }: WorkspaceProps) {
  return (
    <UiProvider i18n={i18n}>
      <Screen i18n={i18n} hooks={hooks} />
    </UiProvider>
  );
}

function Screen({ i18n, hooks }: Required<WorkspaceProps>) {
  const t = useT(i18n);
  const locale = i18n.locale;
  const headingId = useId();
  const quotaId = useId();
  const [phase, setPhase] = useState<Phase>('loading');
  const [storage, setStorage] = useState<AppStorage | undefined>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [usage, setUsage] = useState(0);
  const [message, setMessage] = useState<{ error: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<FileRecord | undefined>();
  const [deleting, setDeleting] = useState<FileRecord | undefined>();
  const [picking, setPicking] = useState<FileRecord | undefined>();
  const [starting, setStarting] = useState(false);
  // Back from a tool page through the back/forward cache: the picker must not stay open and disabled.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setStarting(false);
      setPicking(undefined);
    };
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
    };
  }, []);
  const addInput = useRef<HTMLInputElement>(null);
  const versionInput = useRef<HTMLInputElement>(null);
  const versionTarget = useRef<string | undefined>(undefined);
  const [report, setReport] = useState<IntakeReport>(EMPTY_REPORT);
  const intake = useIntake();

  const [quotaStore] = useState<StorageEstimateStore>(() => createStorageEstimateStore());
  const quota = useSyncExternalStore(quotaStore.subscribe, quotaStore.getSnapshot);

  const load = useCallback(
    async (s: AppStorage) => {
      const files = await s.files.list();
      const next = await Promise.all(
        files.map(async (file) => ({ file, versions: await s.files.versions(file.id) })),
      );
      setEntries(next);
      setUsage(await s.files.usage());
      void quotaStore.refresh();
    },
    [quotaStore],
  );

  useEffect(() => {
    let live = true;
    // Read through a function: TypeScript narrows `live` to true after the first check below.
    const stale = () => !live;
    let opened: AppStorage | undefined;
    openAppStorage().then(
      async (s) => {
        opened = s;
        if (!live) {
          s.db.close();
          return;
        }
        try {
          await load(s);
        } catch (error) {
          // Leaving the route closes the database under a read still in flight (DatabaseClosedError).
          if (stale()) return;
          throw error;
        }
        setStorage(s);
        setPhase('ready');
      },
      () => {
        if (live) setPhase('unavailable');
      },
    );
    return () => {
      live = false;
      opened?.db.close();
    };
  }, [load]);

  /** Runs one change, then re-reads the tray and announces the outcome. */
  const run = async (change: (s: AppStorage) => Promise<unknown>, done: string) => {
    if (!storage) return;
    setBusy(true);
    try {
      await change(storage);
      setMessage({ error: false, text: done });
    } catch (error) {
      setMessage({ error: true, text: t(failureKey(error)) });
    } finally {
      try {
        await load(storage);
      } catch {
        setPhase('unavailable');
      }
      setBusy(false);
    }
  };

  const addFiles = (files: File[]) => {
    void run(
      async (s) => {
        for (const file of files) await s.files.put({ name: file.name, data: file });
      },
      t('app.workspace.done.added', { count: files.length }),
    );
  };

  /** Files that came in: the ones AnyPDF takes are added, the rest refused with a message. */
  const receive = async (files: File[]) => {
    const { accepted, rejected } = await sortFiles(files);
    setReport({ ...EMPTY_REPORT, refused: rejected.map((f) => f.name) });
    if (accepted.length > 0) addFiles(accepted.map((a) => a.file));
  };

  const addVersion = (fileId: string, file: File) => {
    void run((s) => s.files.update(fileId, file), t('app.workspace.done.versionAdded'));
  };

  const date = (ms: number) => formatDate(locale, ms, { dateStyle: 'medium', timeStyle: 'short' });

  if (phase === 'unavailable') {
    return (
      <div className="workspace" data-workspace="unavailable">
        <ErrorPanel
          title={t('app.workspace.unavailable.title')}
          why={t('app.workspace.unavailable.why')}
          fix={t('app.workspace.unavailable.fix')}
        />
      </div>
    );
  }

  if (phase === 'loading' || !storage) {
    return (
      <div className="workspace" data-workspace="loading">
        <p role="status">{t('app.workspace.loading')}</p>
      </div>
    );
  }

  const persistent = storage.files.persistent;
  const useInTool = persistent ? hooks.useInTool : undefined;

  return (
    <div
      className="workspace"
      data-workspace="ready"
      data-storage={persistent ? 'opfs' : 'memory'}
      aria-busy={busy || undefined}
    >
      <p className="workspace-intro">{t('app.workspace.intro')}</p>
      <WorkspaceIntake
        overlay={t('app.intake.overlay.workspace')}
        onFiles={(files) => {
          void receive(files);
        }}
      />

      {persistent ? null : (
        <StatusMessage status="warning" title={t('app.workspace.memory.title')}>
          {t('app.workspace.memory.body')}
        </StatusMessage>
      )}

      <div className="workspace-toolbar">
        <Button
          variant="primary"
          icon="upload"
          disabled={busy}
          onClick={() => {
            addInput.current?.click();
          }}
        >
          {t('app.workspace.add')}
        </Button>
        <input
          ref={addInput}
          type="file"
          multiple
          hidden
          data-workspace-input="add"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            intake.take(files);
          }}
        />
        <input
          ref={versionInput}
          type="file"
          hidden
          data-workspace-input="version"
          onChange={(e) => {
            const file = e.target.files?.[0];
            const target = versionTarget.current;
            e.target.value = '';
            if (file && target) addVersion(target, file);
          }}
        />
      </div>

      {/* The outcome of the last change, announced politely (errors assertively). */}
      <p
        className="workspace-message"
        role={message?.error ? 'alert' : 'status'}
        data-workspace-message
      >
        {message ? message.text : null}
      </p>
      {isEmptyReport(report) ? null : (
        <IntakeNotices
          report={report}
          t={t}
          onChoose={() => {
            addInput.current?.click();
          }}
        />
      )}

      <section aria-labelledby={headingId} className="workspace-section">
        <h2 id={headingId}>{t('app.workspace.tray')}</h2>
        {entries.length === 0 ? (
          <EmptyState title={t('app.workspace.empty.title')}>
            <p>{t('app.workspace.empty.body')}</p>
          </EmptyState>
        ) : (
          <ul className="workspace-tray">
            {entries.map(({ file, versions }) => (
              <li key={file.id} data-file-id={file.id}>
                <FileCard
                  name={file.name}
                  bytes={file.size}
                  actions={
                    <>
                      {hooks.open ? (
                        <Button
                          disabled={busy}
                          onClick={() => {
                            hooks.open?.(file.id);
                          }}
                        >
                          {t('app.workspace.file.open')}
                        </Button>
                      ) : null}
                      {useInTool ? (
                        <Button
                          disabled={busy}
                          aria-label={t('app.workspace.file.useInToolLabel', { name: file.name })}
                          aria-haspopup="dialog"
                          onClick={() => {
                            setPicking(file);
                          }}
                        >
                          {t('app.workspace.file.useInTool')}
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        disabled={busy}
                        aria-label={t('app.workspace.file.renameLabel', { name: file.name })}
                        onClick={() => {
                          setRenaming(file);
                        }}
                      >
                        {t('app.workspace.file.rename')}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        aria-label={t('app.workspace.file.addVersionLabel', { name: file.name })}
                        onClick={() => {
                          versionTarget.current = file.id;
                          versionInput.current?.click();
                        }}
                      >
                        {t('app.workspace.file.addVersion')}
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={busy}
                        aria-label={t('app.workspace.file.deleteLabel', { name: file.name })}
                        onClick={() => {
                          setDeleting(file);
                        }}
                      >
                        {t('app.workspace.file.delete')}
                      </Button>
                    </>
                  }
                >
                  <p className="workspace-changed">
                    {t('app.workspace.file.changed', { date: date(file.updatedAt) })}
                  </p>
                  <Versions
                    versions={versions}
                    busy={busy}
                    summary={t('app.workspace.versions.summary', { count: versions.length })}
                    item={(v) =>
                      t('app.workspace.versions.item', {
                        date: date(v.createdAt),
                        size: formatBytes(locale, v.size),
                      })
                    }
                    restoreText={t('app.workspace.versions.restore')}
                    restoreLabel={(v) =>
                      t('app.workspace.versions.restoreLabel', { date: date(v.createdAt) })
                    }
                    onRestore={(v) => {
                      void run(
                        (s) => s.files.restore(file.id, v.id),
                        t('app.workspace.done.restored'),
                      );
                    }}
                  />
                </FileCard>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={quotaId} className="workspace-section" data-workspace-quota>
        <h2 id={quotaId}>{t('app.workspace.quota.label')}</h2>
        <p>
          {quota.level === 'unknown'
            ? t('app.workspace.quota.unknown')
            : t('app.workspace.quota.value', {
                used: formatBytes(locale, quota.usage),
                total: formatBytes(locale, quota.quota),
              })}
        </p>
        <p>{t('app.workspace.quota.files', { size: formatBytes(locale, usage) })}</p>
        {quota.level === 'low' || quota.level === 'critical' ? (
          <StatusMessage status={quota.level === 'critical' ? 'error' : 'warning'}>
            {t(
              quota.level === 'critical'
                ? 'app.workspace.quota.critical'
                : 'app.workspace.quota.low',
            )}
          </StatusMessage>
        ) : null}
      </section>

      <RenameDialog
        file={renaming}
        t={t}
        onClose={() => {
          setRenaming(undefined);
        }}
        onSave={(id, name) => {
          setRenaming(undefined);
          void run((s) => s.files.rename(id, name), t('app.workspace.done.renamed'));
        }}
      />

      {useInTool ? (
        <ToolPicker
          file={picking}
          tools={useInTool.tools}
          busy={starting}
          t={t}
          onClose={() => {
            setPicking(undefined);
          }}
          onChoose={(file, toolId) => {
            setStarting(true);
            // On success the page goes to the tool; only a failure comes back here.
            useInTool.start(file.id, toolId).catch(() => {
              setStarting(false);
              setPicking(undefined);
              setMessage({ error: true, text: t('app.workspace.failed.handoff') });
            });
          }}
        />
      ) : null}

      <Dialog
        open={deleting !== undefined}
        title={t('app.workspace.deleteDialog.title')}
        onClose={() => {
          setDeleting(undefined);
        }}
        footer={
          <>
            <Button
              onClick={() => {
                setDeleting(undefined);
              }}
            >
              {t('app.workspace.deleteDialog.cancel')}
            </Button>
            <Button
              variant="destructive"
              data-workspace-confirm="delete"
              onClick={() => {
                const target = deleting;
                setDeleting(undefined);
                if (target) {
                  void run((s) => s.files.remove(target.id), t('app.workspace.done.deleted'));
                }
              }}
            >
              {t('app.workspace.deleteDialog.confirm')}
            </Button>
          </>
        }
      >
        <p>{deleting ? t('app.workspace.deleteDialog.body', { name: deleting.name }) : null}</p>
      </Dialog>
    </div>
  );
}

interface VersionsProps {
  versions: VersionRecord[];
  busy: boolean;
  summary: string;
  item: (v: VersionRecord) => string;
  restoreText: string;
  restoreLabel: (v: VersionRecord) => string;
  onRestore: (v: VersionRecord) => void;
}

/** Earlier versions, newest first, each with "Restore". */
function Versions({
  versions,
  busy,
  summary,
  item,
  restoreText,
  restoreLabel,
  onRestore,
}: VersionsProps) {
  if (versions.length === 0) return <p className="workspace-versions-none">{summary}</p>;
  return (
    <details className="workspace-versions" data-workspace-versions>
      <summary>{summary}</summary>
      <ol className="workspace-version-list">
        {[...versions].reverse().map((v) => (
          <li key={v.id} className="workspace-version" data-version-id={v.id}>
            <span>{item(v)}</span>
            <Button
              variant="ghost"
              disabled={busy}
              aria-label={restoreLabel(v)}
              onClick={() => {
                onRestore(v);
              }}
            >
              {restoreText}
            </Button>
          </li>
        ))}
      </ol>
    </details>
  );
}

interface RenameDialogProps {
  file: FileRecord | undefined;
  t: ReturnType<typeof useT>;
  onClose: () => void;
  onSave: (id: string, name: string) => void;
}

function RenameDialog({ file, t, onClose, onSave }: RenameDialogProps) {
  const formId = useId();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();
  useEffect(() => {
    if (file) {
      setName(file.name);
      setError(undefined);
    }
  }, [file]);
  return (
    <Dialog
      open={file !== undefined}
      title={t('app.workspace.renameDialog.title')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('app.workspace.renameDialog.cancel')}</Button>
          <Button variant="primary" type="submit" form={formId}>
            {t('app.workspace.renameDialog.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = name.trim();
          if (!file) return;
          if (trimmed === '') {
            setError(t('app.workspace.renameDialog.empty'));
            return;
          }
          onSave(file.id, trimmed);
        }}
      >
        <Input
          label={t('app.workspace.renameDialog.label')}
          value={name}
          error={error}
          data-autofocus
          translate="no"
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </form>
    </Dialog>
  );
}

/**
 * Takes the page's drops and pastes once the tray is ready. Until then the intake host keeps them, so
 * nothing dropped while storage opens is lost.
 */
function WorkspaceIntake({
  onFiles,
  overlay,
}: {
  onFiles: (files: File[]) => void;
  overlay: string;
}) {
  useIntakeHandler(onFiles, overlay);
  return null;
}
