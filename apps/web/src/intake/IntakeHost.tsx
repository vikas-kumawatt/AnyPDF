/**
 * File intake for the app shell (P1-16, PLAT-03): every way a file comes into the app routes goes
 * through here and on to the screen that is showing.
 *
 * - Drop anywhere and paste: `usePageIntake` (window listeners) and the page-wide `DropOverlay`.
 * - "Open with AnyPDF" (File Handling API): the browser's `launchQueue`, read once per page.
 * - Shares (Web Share Target): the service worker keeps them (`share.ts`) and redirects to the
 *   viewer with `?share=<batch>`; the batch is taken from the cache here and removed.
 * - The screens' own file buttons call the same handler (`useIntake().take`).
 *
 * A screen says what it does with files by registering a handler (`useIntakeHandler`): the viewer
 * opens them, the workspace adds them to the tray, the other routes store them and go to the viewer.
 * The newest registered handler wins. Files that come before any screen has registered (a launch
 * while the viewer's chunk loads) wait here and are handed over when one does.
 */
import { DropOverlay } from '@anypdf/ui';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { consumeLaunches } from './collect.ts';
import { SHARE_QUERY, isBatchId, takeShared } from './share.ts';
import { usePageIntake } from './usePageIntake.ts';

export type IntakeHandler = (files: File[]) => void;

/** What a screen registers: what to do with files, and what the overlay says. */
export interface IntakeTarget {
  readonly onFiles: IntakeHandler;
  /** Overlay title while files are dragged over the page. */
  readonly overlay: string;
}

interface IntakeContext {
  readonly register: (target: IntakeTarget) => () => void;
  /** Hands files to the screen showing (or keeps them until one registers). */
  readonly take: IntakeHandler;
  /** Keeps files for the next screen to register: call before navigating to it. */
  readonly park: IntakeHandler;
}

const Intake = createContext<IntakeContext | null>(null);

export interface IntakeHostProps {
  /** The overlay's line under the title (what the app takes, and that files stay on the device). */
  readonly hint: string;
  readonly children: ReactNode;
}

export function IntakeHost({ hint, children }: IntakeHostProps) {
  const targets = useRef<IntakeTarget[]>([]);
  const waiting = useRef<File[]>([]);
  const [overlay, setOverlay] = useState<string | undefined>(undefined);

  const take = useCallback<IntakeHandler>((files) => {
    if (files.length === 0) return;
    const target = targets.current.at(-1);
    if (target === undefined) waiting.current.push(...files);
    else target.onFiles(files);
  }, []);

  const park = useCallback<IntakeHandler>((files) => {
    waiting.current.push(...files);
  }, []);

  const register = useCallback((target: IntakeTarget) => {
    targets.current.push(target);
    setOverlay(target.overlay);
    if (waiting.current.length > 0) {
      const files = waiting.current;
      waiting.current = [];
      target.onFiles(files);
    }
    return () => {
      targets.current = targets.current.filter((t) => t !== target);
      setOverlay(targets.current.at(-1)?.overlay);
    };
  }, []);

  // Always on: files dropped before a screen has registered (its effect runs after it paints)
  // wait in `waiting` rather than being lost.
  const dragging = usePageIntake({ onFiles: take });

  useEffect(() => {
    // "Open with": Chromium keeps the launch until a consumer is set, then delivers it.
    consumeLaunches(window, take);
    // A share the service worker kept for this page.
    const batch = new URLSearchParams(window.location.search).get(SHARE_QUERY);
    if (isBatchId(batch) && typeof caches !== 'undefined') {
      takeShared(caches, batch).then(take, () => undefined);
    }
  }, [take]);

  const value = useMemo(() => ({ register, take, park }), [register, take, park]);
  return (
    <Intake.Provider value={value}>
      {children}
      <DropOverlay active={dragging && overlay !== undefined} title={overlay ?? ''} hint={hint} />
    </Intake.Provider>
  );
}

/** The host: `take` hands files from a screen's own file button to the same path. */
export function useIntake(): IntakeContext {
  const ctx = useContext(Intake);
  if (!ctx) throw new Error('IntakeHost missing');
  return ctx;
}

/** Registers what this screen does with files that come in, while it is mounted. */
export function useIntakeHandler(onFiles: IntakeHandler, overlay: string): void {
  const { register } = useIntake();
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(
    () =>
      register({
        onFiles: (files) => {
          latest.current(files);
        },
        overlay,
      }),
    [register, overlay],
  );
}
