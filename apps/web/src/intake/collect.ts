/**
 * Getting `File`s out of the browser's ways in (P1-16): a drag and drop, a paste, a file input and
 * the File Handling API's `launchQueue`. Every one gives `File` objects that point at the bytes on
 * disk; nothing here reads them.
 */

/** True while what is dragged includes files (not text or a link from the page). */
export function dragHasFiles(data: DataTransfer | null): boolean {
  return data !== null && Array.from(data.types).includes('Files');
}

/**
 * The files of a drop or a paste. Folders are left out: Chromium lists a dropped folder as a `File`
 * of size 0 that can't be read.
 */
export function filesOf(data: DataTransfer | null): File[] {
  if (data === null) return [];
  const files: File[] = [];
  for (const item of Array.from(data.items)) {
    if (item.kind !== 'file') continue;
    const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
    if (entry?.isDirectory === true) continue;
    const file = item.getAsFile();
    if (file !== null) files.push(file);
  }
  // Some engines list no usable items for a pasted or synthetic transfer but do fill `files`.
  return files.length > 0 ? files : Array.from(data.files);
}

/** The File Handling API (Chromium desktop): files the OS opened with the installed app. */
interface LaunchParams {
  readonly files?: readonly { readonly kind: string; getFile?: () => Promise<File> }[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

function launchQueueOf(win: Window): LaunchQueue | undefined {
  const queue = (win as Window & { launchQueue?: unknown }).launchQueue;
  if (typeof queue !== 'object' || queue === null) return undefined;
  return typeof (queue as Partial<LaunchQueue>).setConsumer === 'function'
    ? (queue as LaunchQueue)
    : undefined;
}

/**
 * Hands the files of each launch to `onFiles`. Returns false where the browser has no `launchQueue`
 * (feature detection, Development.md §7). The browser keeps launches made before a consumer is set
 * and delivers them once it is.
 */
export function consumeLaunches(win: Window, onFiles: (files: File[]) => void): boolean {
  const queue = launchQueueOf(win);
  if (queue === undefined) return false;
  queue.setConsumer((params) => {
    const handles = (params.files ?? []).filter(
      (h): h is { kind: 'file'; getFile: () => Promise<File> } =>
        h.kind === 'file' && typeof h.getFile === 'function',
    );
    if (handles.length === 0) return;
    void Promise.all(handles.map((h) => h.getFile().catch(() => undefined))).then((files) => {
      const got = files.filter((f): f is File => f !== undefined);
      if (got.length > 0) onFiles(got);
    });
  });
  return true;
}
