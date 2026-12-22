/**
 * Drop anywhere and paste (P1-16, PLAT-03): one set of window listeners for a page, used by the app
 * shell and by tool pages. Files dropped on the page outside any drop zone, or pasted anywhere (a
 * text field can't take files), go to `onFiles`; a paste of text is left alone. A drop zone that handles its own drop calls `preventDefault()`, and such
 * drops are left to it.
 *
 * Before an island hydrates, a drop would make the browser open the file in place of the page. The
 * inline guard (`early-drop.js`, tool pages) stops that and keeps the files on `window`; this hook
 * takes them when it starts.
 */
import { useEffect, useRef, useState } from 'react';
import { dragHasFiles, filesOf } from './collect.ts';
import { EARLY_DROPS, INTAKE_READY } from './early-drop-keys.ts';

type IntakeWindow = Window & { [EARLY_DROPS]?: File[] | undefined; [INTAKE_READY]?: boolean };

export interface PageIntakeOptions {
  /** Called with the files of each drop or paste. Keep it stable or not: the latest one is used. */
  readonly onFiles: (files: File[]) => void;
  /** Off while the page can't take files (a run in progress). Default true. */
  readonly enabled?: boolean;
}

/** Listens on the window; returns true while files are dragged over the page. */
export function usePageIntake({ onFiles, enabled = true }: PageIntakeOptions): boolean {
  const [dragging, setDragging] = useState(false);
  const latest = useRef(onFiles);
  latest.current = onFiles;
  const on = useRef(enabled);
  on.current = enabled;

  useEffect(() => {
    const win = window as IntakeWindow;
    win[INTAKE_READY] = true;
    const early = win[EARLY_DROPS];
    win[EARLY_DROPS] = undefined;
    if (early !== undefined && early.length > 0) latest.current(early);

    // dragenter and dragleave fire for every element crossed: count them to know when the drag
    // has left the page.
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return;
      e.preventDefault();
      depth++;
      setDragging(on.current);
    };
    const over = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return;
      // Without this the browser opens the file itself.
      e.preventDefault();
      if (e.dataTransfer !== null) e.dataTransfer.dropEffect = on.current ? 'copy' : 'none';
    };
    const leave = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      setDragging(false);
      if (!dragHasFiles(e.dataTransfer)) return;
      const handled = e.defaultPrevented;
      e.preventDefault();
      if (handled || !on.current) return;
      const files = filesOf(e.dataTransfer);
      if (files.length > 0) latest.current(files);
    };
    const paste = (e: ClipboardEvent) => {
      if (!on.current || e.defaultPrevented) return;
      const files = filesOf(e.clipboardData);
      if (files.length === 0) return;
      // Files on the clipboard come in even inside a text field: a field can't take them.
      e.preventDefault();
      latest.current(files);
    };
    const end = () => {
      depth = 0;
      setDragging(false);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('dragend', end);
    window.addEventListener('paste', paste);
    return () => {
      win[INTAKE_READY] = false;
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragend', end);
      window.removeEventListener('paste', paste);
    };
  }, []);

  return dragging && enabled;
}
