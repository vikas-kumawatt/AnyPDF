import { isEngineError } from '@anypdf/engine-api';
import { describeError, RepairFailedError, type ErrorAction } from '@anypdf/errors';
import { formatList, type IslandI18n, type MessageParams } from '@anypdf/i18n';
import { isCancellation, type JobProgress } from '@anypdf/jobs';
import {
  Batch,
  acceptAttribute,
  canSaveToFolder,
  checkInputs,
  defaultOptions,
  defaultPattern,
  describeOptions,
  handOff,
  hasHandoff,
  inputOf,
  outputName,
  patternProblem,
  PresetStore,
  receiveHandoff,
  runTool,
  saveBlob,
  saveToFolder,
  validateOptions,
  zipOutputs,
  type InputProblem,
  type ToolJobs,
  type ToolManifest,
  type ToolResult,
} from '@anypdf/tool-kit';
import {
  BatchReport,
  NamingField,
  OptionsForm,
  PresetBar,
  ResultPanel,
  RunProgress,
  useLooseT,
  usePasswordPrompt,
  type OutputPreview,
} from '@anypdf/tool-kit/react';
import {
  Button,
  DropOverlay,
  DropZone,
  ErrorPanel,
  FileCard,
  StatusMessage,
  Toggle,
  UiProvider,
  useUi,
} from '@anypdf/ui';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { JobScheduler } from '@anypdf/jobs';
import { usePageIntake } from '../intake/usePageIntake.ts';
import { appHasQpdf, createAppScheduler, type AppPools } from '../jobs/scheduler.ts';
import { beginJob } from '../pwa/update.ts';
import { catalogue } from '../tools/manifests.ts';
import { renderPreview } from '../tools/preview.ts';
import { useT } from './useT.ts';

/**
 * The interactive tool area (ADR-0001 §3 point 2, design.md §4.2), generated from the tool's
 * manifest (P1-13): files, options with presets and the output name, the run with progress and
 * cancel, then the result panel with downloads and "Continue with…". Batch tools (P1-22: `batchable`
 * and one file per run, such as Rotate; not Merge) also offer batch mode: each file its own run,
 * with a per-file report and a ZIP of everything (`BatchReport`). Hydrates with `client:idle`.
 * Files come from the drop zone, a drop anywhere on the page or a paste (P1-16, `usePageIntake`);
 * files dropped before it hydrated are kept by the page's drop guard and added when it starts.
 * Files from the workspace's "Use in tool…" arrive as copies (the stored file is left as it is), and
 * then the result can be saved back to the workspace as new files ("Save to workspace").
 * Never pass a `style` prop to anything this renders on the server: the CSP has style-src 'self'
 * (ADR-0001 §6 question 1).
 */
export interface ContinueLink {
  readonly id: string;
  readonly name: string;
  /** The target tool's page in this locale. */
  readonly href: string;
}

export interface ToolAppProps {
  toolId: string;
  /** Messages for the `ui`, `app`, `tools` and `errors` namespaces, from `islandMessages(locale, […])`. */
  i18n: IslandI18n;
  /** Tools that take this tool's output, with their names and URLs (built by ToolLayout). */
  continueWith?: readonly ContinueLink[];
  /** Every framework tool's name in this locale, from the content collection (P1-31). */
  toolNames?: Readonly<Record<string, string>>;
}

const NO_NAMES: Readonly<Record<string, string>> = {};
const noSubscription = () => () => undefined;

export default function ToolApp({
  toolId,
  i18n,
  continueWith = [],
  toolNames = NO_NAMES,
}: ToolAppProps) {
  const t = useT(i18n);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  const manifest = catalogue.get(toolId);

  return (
    <section
      className="tool-app tk-tool"
      aria-label={t('app.toolApp.label')}
      data-tool-id={toolId}
      data-locale={i18n.locale}
      data-state={hydrated ? 'ready' : 'static'}
    >
      {/* Rendered the same on the server and after hydration, so the page doesn't shift (CLS). */}
      {manifest === undefined ? (
        <p data-tool-unavailable="">{t('app.toolApp.unavailable')}</p>
      ) : (
        <UiProvider i18n={i18n}>
          <ToolWorkbench manifest={manifest} continueWith={continueWith} toolNames={toolNames} />
        </UiProvider>
      )}
    </section>
  );
}

// One scheduler per page, started on first use: workers only start when a file is added.
let scheduler: JobScheduler<AppPools> | undefined;
function jobs(): JobScheduler<AppPools> {
  scheduler ??= createAppScheduler();
  return scheduler;
}

function toolJobs(): ToolJobs {
  return {
    runTool: (id, inputs, options, o, spillKey) =>
      spillKey === undefined
        ? jobs().run('tools', 'run', [id, inputs, options], o)
        : jobs().run('tools', 'run', [id, inputs, options, spillKey], o),
    zip: (entries, o, spillKey) =>
      spillKey === undefined
        ? jobs().run('tools', 'zip', [entries], o)
        : jobs().run('tools', 'zip', [entries, spillKey], o),
    discard: (prefix) => jobs().run('tools', 'discard', [prefix], { priority: 'batch' }),
    // Putting a password back on a result needs qpdf (P1-12); without it the prompt says the
    // result won't have one, and the result panel warns (P1-21).
    ...(appHasQpdf()
      ? { encrypt: (source, options, o) => jobs().run('qpdf', 'encrypt', [source, options], o) }
      : {}),
  };
}

/** What the tool's error panel can do here (`describeError` actions; the rest are not offered). */
function supportedActions(): readonly ErrorAction[] {
  return [
    'enter-password',
    'retry-password',
    'retry',
    'choose-another-file',
    'reload',
    // Repairing a copy needs qpdf (packages/errors README, "Repair flow").
    ...(appHasQpdf() ? (['try-repair'] as const) : []),
  ];
}

type Phase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running'; readonly progress: JobProgress | undefined }
  | { readonly kind: 'done'; readonly result: ToolResult }
  | { readonly kind: 'failed'; readonly error: unknown };

interface Notice {
  readonly status: 'success' | 'info' | 'error';
  readonly message: string;
}

function ToolWorkbench({
  manifest,
  continueWith,
  toolNames,
}: {
  manifest: ToolManifest;
  continueWith: readonly ContinueLink[];
  toolNames: Readonly<Record<string, string>>;
}) {
  const t = useLooseT();
  const { locale } = useUi();
  const fields = useMemo(() => describeOptions(manifest.id, manifest.options), [manifest]);
  const store = useMemo(() => new PresetStore(manifest.id, manifest.options), [manifest]);
  const [files, setFiles] = useState<File[]>([]);
  // The server renders the defaults; the remembered options and presets (localStorage) are applied
  // once hydrated, so the server HTML and the first client render match.
  const [options, setOptions] = useState<Record<string, unknown>>(() =>
    defaultOptions(manifest.options),
  );
  const [pattern, setPattern] = useState('');
  const [presets, setPresets] = useState<string[]>([]);
  useEffect(() => {
    const last = store.last();
    setOptions(last.options);
    setPattern(last.pattern ?? '');
    setPresets(store.list().map((p) => p.name));
  }, [store]);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [preview, setPreview] = useState<OutputPreview | undefined>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>();
  const [invalid, setInvalid] = useState<string[]>([]);
  // Set when the inputs came from the workspace: the result can then go back there as new files.
  const [fromWorkspace, setFromWorkspace] = useState(false);
  // The result already saved to the workspace, so the button doesn't add it twice.
  const [savedResult, setSavedResult] = useState<ToolResult | undefined>();
  const controller = useRef<AbortController | undefined>(undefined);
  // Batch mode (P1-22): only for tools that run one file at a time.
  const canBatch = manifest.batchable && manifest.inputs.min <= 1;
  const [batchMode, setBatchMode] = useState(false);
  const [batch, setBatch] = useState<Batch | undefined>();
  // A replaced batch, or the island going away, cancels it and removes its working files.
  useEffect(
    () => () => {
      void batch?.dispose();
    },
    [batch],
  );
  const filesPane = useRef<HTMLDivElement>(null);
  const prompt = usePasswordPrompt();
  const numbered = manifest.outputs.cardinality === 'many';
  const usedPattern = pattern === '' || patternProblem(pattern) !== undefined ? undefined : pattern;

  // Files handed over by "Continue with…" on the previous page (this tab only).
  useEffect(() => {
    if (!hasHandoff(sessionStorage)) return;
    const state = { live: true };
    void (async () => {
      try {
        const { openAppStorage } = await import('../jobs/storage.ts');
        const storage = await openAppStorage();
        const received = await receiveHandoff(storage.files, sessionStorage, manifest.id);
        storage.db.close();
        if (!state.live || received === undefined) return;
        setFiles((current) => [...current, ...received.files]);
        if (received.kept) setFromWorkspace(true);
        setNotice({
          status: 'info',
          message: received.kept
            ? t('app.tool.handoff.fromWorkspace', { count: received.files.length })
            : t('app.tool.handoff.received', {
                count: received.files.length,
                tool: toolNames[received.from] ?? received.from,
              }),
        });
      } catch {
        if (state.live) setNotice({ status: 'error', message: t('app.tool.handoff.failed') });
      }
    })();
    return () => {
      state.live = false;
    };
  }, [manifest.id, t, toolNames]);

  // Start the worker and its engines once there is something to work on.
  const hasFiles = files.length > 0;
  useEffect(() => {
    if (!hasFiles) return;
    void jobs()
      .run('tools', 'warm', [manifest.id], { priority: 'batch' })
      .catch(() => undefined);
  }, [hasFiles, manifest.id]);

  // Free the preview picture when it is replaced or the island goes away.
  useEffect(
    () => () => {
      if (preview !== undefined) URL.revokeObjectURL(preview.src);
    },
    [preview],
  );

  const reset = () => {
    setPhase({ kind: 'idle' });
    setPreview(undefined);
    setNotice(undefined);
    // A finished batch's report goes; a batch still running keeps going.
    setBatch((current) => (current?.getSnapshot().active === true ? current : undefined));
  };

  // In batch mode each file is a run of its own: no upper limit, and files the tool can't read
  // are skipped in the report instead of blocking the batch.
  const problem: InputProblem | undefined = batchMode
    ? files.length === 0
      ? { code: 'too-few', min: 1 }
      : undefined
    : checkInputs(manifest, files);
  const batchActive = useSyncExternalStore(
    batch?.subscribe ?? noSubscription,
    () => batch?.getSnapshot().active === true,
    () => false,
  );

  const runBatch = (value: Record<string, unknown>) => {
    const next = new Batch(toolJobs(), manifest, value, {
      pattern: usedPattern,
      passwords: prompt.ask,
    });
    setPhase({ kind: 'idle' });
    setPreview(undefined);
    setNotice(undefined);
    setBatch(next);
    next.add(files);
    // A pending "Reload" (P1-04) waits until the batch has finished.
    const endJob = beginJob();
    void next.settled().then(endJob);
  };

  // Every way in (drop zone, drop anywhere, paste: P1-16) adds files here.
  const addFiles = (added: File[]) => {
    const max = manifest.inputs.max ?? Infinity;
    const accepted = batchMode || max > 1 ? added : added.slice(0, 1);
    setFiles((current) => [...current, ...accepted]);
    // Files added while a batch runs join it (P1-22).
    if (batch !== undefined && batchActive) batch.add(accepted);
    else reset();
  };
  // Drop anywhere on the page and paste (P1-16). Not while a run uses the files.
  const dragging = usePageIntake({ onFiles: addFiles, enabled: phase.kind !== 'running' });

  const run = async (inputs: readonly File[] = files) => {
    const checked = validateOptions(manifest.options, options);
    if (!checked.ok) {
      setInvalid(checked.fields);
      return;
    }
    setInvalid([]);
    if (problem !== undefined) return;
    store.remember({ options: checked.value, pattern: usedPattern });
    if (batchMode) {
      runBatch(checked.value);
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setPreview(undefined);
    setNotice(undefined);
    setPhase({ kind: 'running', progress: undefined });
    // A pending "Reload" (P1-04) waits until this run has finished.
    const endJob = beginJob();
    try {
      const result = await runTool(toolJobs(), manifest, inputs, checked.value, {
        pattern: usedPattern,
        signal: abort.signal,
        passwords: prompt.ask,
        onProgress: (progress) => {
          setPhase((p) => (p.kind === 'running' ? { kind: 'running', progress } : p));
        },
      });
      setPhase({ kind: 'done', result });
      const first = result.outputs[0];
      if (first?.type === 'application/pdf') {
        renderPreview(jobs(), first.blob, abort.signal)
          .then((p) => {
            if (!abort.signal.aborted) setPreview(p);
          })
          .catch(() => undefined); // A preview is a bonus; the result stands without it.
      }
    } catch (error) {
      if (isCancellation(error)) {
        setPhase({ kind: 'idle' });
        setNotice({ status: 'info', message: t('app.tool.cancelled') });
      } else {
        setPhase({ kind: 'failed', error });
      }
    } finally {
      endJob();
      if (controller.current === abort) controller.current = undefined;
    }
  };

  /**
   * "Repair a copy" (P1-20) of the input the error names, then the run again with the copy. The file
   * on the device is untouched; the copy replaces it in this tool's list only.
   */
  const repairAndRun = async (index: number) => {
    const file = files[index];
    if (file === undefined) return;
    setPhase({ kind: 'running', progress: undefined });
    let next: File[];
    try {
      const repaired = await jobs().run('qpdf', 'repair', [file], { priority: 'interactive' });
      const copy = new File([repaired.bytes as Uint8Array<ArrayBuffer>], file.name, {
        type: file.type,
      });
      next = files.map((f, i) => (i === index ? copy : f));
    } catch (error) {
      // qpdf couldn't rebuild it: `repair/failed`. Anything else (cancelled, no engine) as it is.
      const unrepairable =
        isEngineError(error, 'damaged-file') || isEngineError(error, 'not-a-pdf');
      setPhase({ kind: 'failed', error: unrepairable ? new RepairFailedError() : error });
      return;
    }
    setFiles(next);
    setNotice({ status: 'info', message: t('errors.repair.done') });
    await run(next);
  };

  const onErrorAction = (action: ErrorAction, error: unknown) => {
    const index = inputOf(error);
    switch (action) {
      case 'enter-password':
      case 'retry-password':
      case 'retry':
        void run();
        return;
      case 'try-repair':
        if (index !== undefined) void repairAndRun(index);
        return;
      case 'choose-another-file':
        // Take out the file that failed (when the error names it), then open the picker.
        if (index !== undefined) setFiles((current) => current.filter((_, i) => i !== index));
        reset();
        filesPane.current?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
        return;
      case 'reload':
        window.location.reload();
        return;
      default:
        return;
    }
  };

  const result = phase.kind === 'done' ? phase.result : undefined;

  const download = (index: number) => {
    const output = result?.outputs[index];
    if (output !== undefined) saveBlob(output.blob, output.name);
  };
  const downloadZip = async () => {
    if (result === undefined) return;
    setBusy(true);
    try {
      const zip = await zipOutputs(toolJobs(), result.outputs);
      saveBlob(zip.blob, zip.name);
    } catch {
      setNotice({ status: 'error', message: t('app.tool.result.zipFailed') });
    } finally {
      setBusy(false);
    }
  };
  const downloadBatchZip = async () => {
    if (batch === undefined) return;
    setBusy(true);
    try {
      const zip = await batch.zip();
      saveBlob(zip.blob, zip.name);
    } catch {
      setNotice({ status: 'error', message: t('app.tool.result.zipFailed') });
    } finally {
      setBusy(false);
    }
  };
  const toFolder = async () => {
    const outputs = result?.outputs ?? batch?.getSnapshot().outputs;
    if (outputs === undefined) return;
    setBusy(true);
    try {
      const names = await saveToFolder(outputs);
      if (names !== undefined) {
        setNotice({
          status: 'success',
          message: t('app.tool.result.savedToFolder', { count: names.length }),
        });
      }
    } catch {
      setNotice({ status: 'error', message: t('app.tool.result.folderFailed') });
    } finally {
      setBusy(false);
    }
  };
  /**
   * Adds the outputs to the workspace as new files, named as they would download. Never as versions
   * of the input: a run can take several inputs and give several outputs (Merge, Split), and the
   * workspace file the tool started from must stay exactly as it was.
   */
  const toWorkspace = async () => {
    if (result === undefined) return;
    setBusy(true);
    try {
      const { openAppStorage } = await import('../jobs/storage.ts');
      const storage = await openAppStorage();
      try {
        for (const output of result.outputs) {
          await storage.files.put({ name: output.name, type: output.type, data: output.blob });
        }
      } finally {
        storage.db.close();
      }
      setSavedResult(result);
      setNotice({
        status: 'success',
        message: t('app.tool.result.savedToWorkspace', { count: result.outputs.length }),
      });
    } catch {
      setNotice({ status: 'error', message: t('app.tool.result.workspaceFailed') });
    } finally {
      setBusy(false);
    }
  };
  const continueTo = async (toolId: string) => {
    const target = continueWith.find((c) => c.id === toolId);
    if (result === undefined || target === undefined) return;
    setBusy(true);
    try {
      const { openAppStorage } = await import('../jobs/storage.ts');
      const storage = await openAppStorage();
      await handOff(storage.files, sessionStorage, manifest.id, toolId, result.outputs);
      storage.db.close();
      window.location.assign(target.href);
    } catch {
      setBusy(false);
      setNotice({ status: 'error', message: t('app.tool.handoff.failed') });
    }
  };

  const example = outputName(pattern === '' ? defaultPattern(numbered) : pattern, {
    inputName: files[0]?.name ?? t('app.tool.naming.sampleName'),
    suffix: manifest.outputs.suffix,
    n: 1,
    type: manifest.outputs.types[0] ?? '',
  });

  const running = phase.kind === 'running' || batchActive;
  const accepts = manifest.inputs.extensions.map((e) => e.slice(1).toUpperCase()).join(', ');

  return (
    <>
      <div className="tk-panes">
        <div className="tk-pane tk-files" data-tk-files="" ref={filesPane}>
          <DropZone
            accept={acceptAttribute(manifest.inputs)}
            acceptLabel={accepts}
            multiple={batchMode || (manifest.inputs.max ?? Infinity) > 1}
            onFiles={addFiles}
          />
          <DropOverlay
            active={dragging}
            title={t('app.intake.overlay.tool')}
            hint={t('ui.dropZone.accepts', { types: accepts })}
          />
          {canBatch ? (
            <div data-tk-batch-mode="">
              <Toggle
                label={t('app.tool.batch.mode')}
                hint={t('app.tool.batch.modeHint')}
                checked={batchMode}
                disabled={running}
                onChange={(on) => {
                  setBatchMode(on);
                  reset();
                }}
              />
            </div>
          ) : null}
          <p data-file-count={files.length}>{t('app.toolApp.files', { count: files.length })}</p>
          {files.length > 0 ? (
            <ul className="tk-file-list">
              {files.map((file, i) => (
                <li key={`${file.name}-${String(i)}-${String(file.lastModified)}`}>
                  <FileCard
                    name={file.name}
                    bytes={file.size}
                    onRemove={
                      running
                        ? undefined
                        : () => {
                            setFiles((current) => current.filter((_, j) => j !== i));
                            reset();
                          }
                    }
                  />
                </li>
              ))}
            </ul>
          ) : null}
          {problem !== undefined && files.length > 0 ? (
            <StatusMessage status="warning">{inputProblemText(t, locale, problem)}</StatusMessage>
          ) : null}
        </div>
        <div className="tk-pane">
          <OptionsForm
            fields={fields}
            values={options}
            invalid={invalid}
            onChange={(name, value) => {
              setOptions((current) => ({ ...current, [name]: value }));
              reset();
            }}
            advancedExtra={
              <NamingField
                value={pattern}
                defaultPattern={defaultPattern(numbered)}
                example={example}
                onChange={setPattern}
              />
            }
          />
          <PresetBar
            presets={presets}
            onApply={(name) => {
              const preset = store.list().find((p) => p.name === name);
              if (preset === undefined) return;
              setOptions(preset.options);
              setPattern(preset.pattern ?? '');
              reset();
            }}
            onSave={(name) => {
              const checked = validateOptions(manifest.options, options);
              if (!checked.ok) return false;
              const saved = store.save(name, { options: checked.value, pattern: usedPattern });
              setPresets(store.list().map((p) => p.name));
              return saved;
            }}
            onRemove={(name) => {
              store.remove(name);
              setPresets(store.list().map((p) => p.name));
            }}
          />
          <div className="tk-actions">
            <Button
              variant="primary"
              disabled={running || problem !== undefined}
              onClick={() => {
                void run();
              }}
              data-tk-run=""
            >
              {t(`tools.${manifest.id}.action`)}
            </Button>
          </div>
        </div>
      </div>
      {notice !== undefined ? (
        <StatusMessage status={notice.status} live>
          {notice.message}
        </StatusMessage>
      ) : null}
      {phase.kind === 'running' ? (
        <RunProgress
          progress={phase.progress}
          onCancel={() => {
            controller.current?.abort();
          }}
        />
      ) : null}
      {phase.kind === 'failed' ? (
        <FailurePanel
          error={phase.error}
          onAction={(action) => {
            onErrorAction(action, phase.error);
          }}
        />
      ) : null}
      {batch !== undefined ? (
        <BatchReport
          batch={batch}
          busy={busy}
          canSaveToFolder={canSaveToFolder()}
          onDownload={(output) => {
            saveBlob(output.blob, output.name);
          }}
          onDownloadZip={() => {
            void downloadBatchZip();
          }}
          onSaveToFolder={() => {
            void toFolder();
          }}
        />
      ) : null}
      {prompt.dialog}
      {result !== undefined ? (
        <ResultPanel
          outputs={result.outputs}
          inputBytes={result.inputBytes}
          warnings={result.warnings}
          inputNames={files.map((f) => f.name)}
          preserves={manifest.preserves}
          drops={manifest.drops}
          preview={preview}
          busy={busy}
          canSaveToFolder={canSaveToFolder()}
          onDownload={download}
          onDownloadZip={() => {
            void downloadZip();
          }}
          onSaveToFolder={() => {
            void toFolder();
          }}
          onSaveToWorkspace={
            fromWorkspace && savedResult !== result
              ? () => {
                  void toWorkspace();
                }
              : undefined
          }
          continueTargets={continueWith}
          onContinue={(id) => {
            void continueTo(id);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * A failed run, through `describeError` (P1-20): what happened, why, what you can do, and the
 * actions this island can carry out. `data-tk-error` holds the error class for tests.
 */
function FailurePanel({
  error,
  onAction,
}: {
  error: unknown;
  onAction: (action: ErrorAction) => void;
}) {
  const description = describeError(error);
  return (
    <div data-tk-error={description.errorClass}>
      <ErrorPanel
        live
        error={description}
        onAction={onAction}
        supportedActions={supportedActions()}
      />
    </div>
  );
}

function inputProblemText(
  t: (key: string, params?: MessageParams) => string,
  locale: string,
  problem: InputProblem,
): string {
  switch (problem.code) {
    case 'too-few':
      return t('app.tool.inputs.tooFew', { min: problem.min });
    case 'too-many':
      return t('app.tool.inputs.tooMany', { max: problem.max });
    case 'wrong-type':
      return t('app.tool.inputs.wrongType', {
        count: problem.names.length,
        names: formatList(locale, problem.names),
      });
  }
}
