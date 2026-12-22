/**
 * The /{locale}/viewer/ screen (P1-17): opens a PDF from the workspace storage (`?file=<id>`, or the
 * list of stored PDFs) or from file intake (P1-16: the file picker, drop anywhere, paste, "Open
 * with", shares; `IntakeHost`), then shows it in the {@link Viewer}. Files that come in are added to
 * the workspace, the first PDF opens at once (before its copy is stored), and the URL becomes
 * `?file=<id>` once it is stored, so a reload opens it again. Loaded lazily by the app shell, so
 * other app routes don't carry the viewer.
 *
 * Nothing leaves the browser: the file goes to a PDFium worker as a `File`/`Blob` (no copy on the
 * main thread) and is never uploaded.
 */
import { describeError, type ErrorAction } from '@anypdf/errors';
import { findLocaleBySegment, type IslandI18n } from '@anypdf/i18n';
import type { JobScheduler } from '@anypdf/jobs';
import type { AppStorage, FileRecord } from '@anypdf/storage';
import { isPasswordError, withPassword } from '@anypdf/tool-kit';
import { usePasswordPrompt } from '@anypdf/tool-kit/react';
import { Button, EmptyState, ErrorPanel, Progress, UiProvider } from '@anypdf/ui';
import '@anypdf/ui/ui.css';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useIntake, useIntakeHandler } from '../intake/IntakeHost.tsx';
import {
  EMPTY_REPORT,
  IntakeNotices,
  isEmptyReport,
  type IntakeReport,
} from '../intake/IntakeNotices.tsx';
import { sortFiles } from '../intake/kinds.ts';
import { keptFile, storeFiles } from '../intake/store.ts';
import { createAppScheduler, type AppPools } from '../jobs/scheduler.ts';
import { openAppStorage } from '../jobs/storage.ts';
import { LOCALE_STORAGE_KEY } from '../site/locale-preference.ts';
import { appPath } from '../site/routes.ts';
import '../styles/viewer.css';
import { errorCode } from './PageView.tsx';
import { ViewerSession } from './session.ts';
import type { ViewerT } from './types.ts';
import { Viewer } from './Viewer.tsx';

let scheduler: JobScheduler<AppPools> | undefined;

/** One scheduler for the app (P1-08): started on the first visit to the viewer and kept. */
function jobs(): JobScheduler<AppPools> {
  scheduler ??= createAppScheduler();
  return scheduler;
}

/** Starts the PDFium pool's workers one after another, each once the one before is ready. */
async function warmOneByOne(): Promise<void> {
  for (let n = 1; ; n++) {
    // `warm` stops at the pool size, so a count it can't reach ends the loop (as does a failure).
    if ((await jobs().warm('pdfium', n)) < n) return;
  }
}

type State =
  | { readonly kind: 'empty' }
  | { readonly kind: 'opening'; readonly name: string }
  | { readonly kind: 'ready'; readonly session: ViewerSession; readonly name: string }
  | {
      readonly kind: 'error';
      readonly code: string | undefined;
      /** The error, when it was a password the person didn't give (cancelled prompt). */
      readonly password?: { readonly error: unknown; readonly retry: () => void };
    };

export interface ViewerScreenProps {
  readonly i18n: IslandI18n;
  readonly t: ViewerT;
  readonly heading: string;
  /** This page's locale segment (`en`, `zh-hans`). */
  readonly segment: string;
}

/**
 * The language to show a launch or share in. "Open with" and shares always land on the default
 * locale's viewer (one manifest, ADR-0009); a person who picked another language (P1-29,
 * `anypdf.locale`) is sent to theirs.
 */
function preferredSegment(current: string): string | undefined {
  let saved: string | null;
  try {
    saved = localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return undefined;
  }
  if (saved === null || saved === current) return undefined;
  const locale = findLocaleBySegment(saved);
  return locale === undefined || locale.wave === 'pseudo' ? undefined : locale.segment;
}

/**
 * The locale a launch or share that arrives on this page is passed on to (`preferredSegment`), or
 * undefined when it opens here. Only "Open with" (`?source=file`) and shares (`?source=share`) move.
 */
function handOffSegment(current: string): string | undefined {
  const source = new URLSearchParams(window.location.search).get('source');
  return source === 'file' || source === 'share' ? preferredSegment(current) : undefined;
}

export default function ViewerScreen({ i18n, t, heading, segment }: ViewerScreenProps) {
  const [state, setState] = useState<State>({ kind: 'empty' });
  const [stored, setStored] = useState<readonly FileRecord[]>([]);
  const [report, setReport] = useState<IntakeReport>(EMPTY_REPORT);
  const intake = useIntake();
  const navigate = useNavigate();
  // One storage instance for the screen: opening a second one while the first starts up races it
  // (both probe OPFS, and one's reconcile can remove a blob the other just wrote).
  const storageRef = useRef<Promise<AppStorage> | undefined>(undefined);
  const storage = () => (storageRef.current ??= openAppStorage());
  const input = useRef<HTMLInputElement>(null);
  const opening = useRef<AbortController | undefined>(undefined);
  const sessionRef = useRef<ViewerSession | undefined>(undefined);
  const prompt = usePasswordPrompt();

  const open = async (source: Blob, name: string, key?: string) => {
    opening.current?.abort();
    const controller = new AbortController();
    opening.current = controller;
    await sessionRef.current?.close();
    sessionRef.current = undefined;
    performance.clearMarks('anypdf:viewer:open');
    performance.clearMarks('anypdf:viewer:first-page');
    performance.mark('anypdf:viewer:open');
    setState({ kind: 'opening', name });
    try {
      // An encrypted file asks for its password (P1-21), again after a wrong one. The password
      // stays in the session's document reference and nowhere else.
      const { value: session } = await withPassword(
        (password) => ViewerSession.open(jobs(), source, key, controller.signal, password),
        prompt.ask,
        { fileName: name, signal: controller.signal },
      );
      if (controller.signal.aborted) {
        await session.close();
        return;
      }
      sessionRef.current = session;
      setState({ kind: 'ready', session, name });
    } catch (error) {
      if (controller.signal.aborted) return;
      setState(
        isPasswordError(error)
          ? {
              kind: 'error',
              code: errorCode(error),
              password: { error, retry: () => void open(source, name, key) },
            }
          : { kind: 'error', code: errorCode(error) },
      );
    }
  };

  /** Files that came in (picker, drop, paste, "Open with", share). */
  const receive = async (files: File[]) => {
    const { accepted, rejected } = await sortFiles(files);
    const first = accepted.find((a) => a.kind === 'pdf')?.file;
    const report: IntakeReport = {
      refused: rejected.map((f) => f.name),
      more: first === undefined ? 0 : accepted.length - 1,
      notPdf: first === undefined ? accepted.length : 0,
      notKept: false,
    };
    setReport(report);
    if (accepted.length === 0) return;
    // "Open with" and shares arrive in the default locale: store first, then go to the saved one.
    const elsewhere = handOffSegment(segment);
    // The first PDF opens at once; its copy is stored beside it.
    const showing = elsewhere === undefined && first !== undefined ? open(first, first.name) : null;
    try {
      const store = await storage();
      const kept = await storeFiles(
        store,
        accepted.map((a) => a.file),
      );
      const record = kept.find((k) => k.file === first)?.record;
      if (record !== undefined && elsewhere !== undefined && store.files.persistent) {
        window.location.replace(
          `${appPath(elsewhere, 'viewer')}?file=${encodeURIComponent(record.id)}`,
        );
        return;
      }
      if (elsewhere !== undefined && first !== undefined) void open(first, first.name);
      if (record !== undefined) {
        // A reload opens the stored copy. Search changes don't remount this screen.
        void navigate({
          href: `${appPath(segment, 'viewer')}?file=${encodeURIComponent(record.id)}`,
          replace: true,
        });
      }
      setStored((await store.files.list()).filter(isPdf));
    } catch {
      setReport({ ...report, notKept: true });
      if (elsewhere !== undefined && first !== undefined) void open(first, first.name);
    }
    await showing;
  };
  useIntakeHandler((files) => {
    void receive(files);
  }, t('app.intake.overlay.open'));

  const close = () => {
    opening.current?.abort();
    void sessionRef.current?.close();
    sessionRef.current = undefined;
    setState({ kind: 'empty' });
  };

  useEffect(() => {
    // Start the PDFium workers while the person picks a file: compiling the engine takes
    // 80–240 ms per worker (P1-08), which would otherwise land on the first page. One worker at a
    // time: when two start together, Chromium can abort the streamed .wasm body of one of them and
    // the glue logs a warning before compiling again from bytes (P1-17; warming one and then the
    // rest together still did it in 7 of 80 loaded runs).
    // Not when this page only stores a launch or share and leaves for the person's language: the
    // workers would be thrown away, and the page would leave while their engine still downloads
    // (Playwright's WebKit can fail or hang such a navigation: e2e/intake.spec.ts, memory.md
    // 2026-12-22). If it opens the file here after all (no OPFS), `open` starts a worker itself.
    if (handOffSegment(segment) === undefined) void warmOneByOne();
    let live = true;
    const id = new URLSearchParams(window.location.search).get('file');
    storage()
      .then(async (opened) => {
        if (id !== null) {
          // A file that came in on this page: its own File (in the memory fallback, the only copy).
          const here = keptFile(id);
          const [record, file] = await Promise.all([
            opened.files.get(id),
            here ?? opened.files.open(id),
          ]);
          if (live) await open(file, file.name, `${id}@${String(record?.updatedAt ?? 0)}`);
        }
        const files = await opened.files.list();
        if (live) setStored(files.filter(isPdf));
      })
      .catch(() => {
        if (live && id !== null) setState({ kind: 'error', code: 'not-found' });
      });
    return () => {
      live = false;
      opening.current?.abort();
      void sessionRef.current?.close();
    };
    // Runs once per mount: the query is read on arrival only.
  }, []);

  const picker = (
    <input
      ref={input}
      type="file"
      accept="application/pdf,.pdf"
      hidden
      data-viewer-input=""
      onChange={(e) => {
        const files = Array.from(e.currentTarget.files ?? []);
        e.currentTarget.value = '';
        intake.take(files);
      }}
    />
  );
  const choose = () => input.current?.click();

  let body;
  switch (state.kind) {
    case 'ready':
      body = <Viewer session={state.session} name={state.name} t={t} onClose={close} />;
      break;
    case 'opening':
      body = (
        <div className="viewer-opening" data-viewer="opening">
          <h1>{heading}</h1>
          <Progress label={t('app.viewer.opening')} />
        </div>
      );
      break;
    case 'error':
      body = (
        <div className="viewer-opening" data-viewer="error" data-error={state.code}>
          <h1>{heading}</h1>
          {state.password === undefined ? (
            <OpenError code={state.code} t={t} onRetry={choose} />
          ) : (
            <PasswordOpenError
              error={state.password.error}
              onEnterPassword={state.password.retry}
              onChooseAnother={choose}
            />
          )}
        </div>
      );
      break;
    default:
      body = (
        <div className="viewer-empty" data-viewer="empty">
          <h1>{heading}</h1>
          <EmptyState
            level={2}
            title={t('app.viewer.empty.title')}
            actions={
              <Button variant="primary" icon="upload" onClick={choose}>
                {t('app.viewer.empty.open')}
              </Button>
            }
          >
            <p>{t('app.viewer.empty.body')}</p>
          </EmptyState>
          {stored.length > 0 && (
            <section className="viewer-stored">
              <h2>{t('app.viewer.empty.stored')}</h2>
              <ul>
                {stored.map((f) => (
                  <li key={f.id}>
                    <Button
                      icon="file"
                      variant="ghost"
                      aria-label={t('app.viewer.empty.storedFile', { name: f.name })}
                      onClick={() => {
                        void storage()
                          .then((s) => keptFile(f.id) ?? s.files.open(f.id))
                          .then((file) => open(file, f.name, `${f.id}@${String(f.updatedAt)}`))
                          .catch(() => {
                            setState({ kind: 'error', code: 'not-found' });
                          });
                      }}
                    >
                      {f.name}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      );
  }
  return (
    <UiProvider i18n={i18n}>
      <div className="viewer-screen" data-app-route="viewer">
        {picker}
        {isEmptyReport(report) ? null : (
          <IntakeNotices
            report={report}
            t={t}
            onChoose={choose}
            onWorkspace={() => {
              void navigate({ href: appPath(segment, 'workspace') });
            }}
          />
        )}
        {body}
        {prompt.dialog}
      </div>
    </UiProvider>
  );
}

function isPdf(f: FileRecord): boolean {
  return f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
}

/**
 * The file needs a password and the person closed the prompt (P1-21): `describeError`'s copy, with
 * "Enter password" (ask again) and "Choose another file".
 */
function PasswordOpenError({
  error,
  onEnterPassword,
  onChooseAnother,
}: {
  error: unknown;
  onEnterPassword: () => void;
  onChooseAnother: () => void;
}) {
  return (
    <ErrorPanel
      live
      error={describeError(error)}
      supportedActions={['enter-password', 'retry-password', 'choose-another-file']}
      onAction={(action: ErrorAction) => {
        if (action === 'choose-another-file') onChooseAnother();
        else onEnterPassword();
      }}
    />
  );
}

/** Open errors by engine code (TODO: still-open "Viewer: describe its errors with describeError"). */
function OpenError({
  code,
  t,
  onRetry,
}: {
  code: string | undefined;
  t: ViewerT;
  onRetry: () => void;
}) {
  const kind =
    code === 'password-required' || code === 'wrong-password'
      ? 'password'
      : code === 'damaged-file'
        ? 'damaged'
        : code === 'not-a-pdf'
          ? 'notPdf'
          : 'other';
  return (
    <ErrorPanel
      live
      title={t('app.viewer.openError.title')}
      why={t(`app.viewer.openError.${kind}Why`)}
      fix={t(`app.viewer.openError.${kind}Fix`)}
      actions={
        <Button variant="primary" icon="upload" onClick={onRetry}>
          {t('app.viewer.openError.another')}
        </Button>
      }
    />
  );
}
