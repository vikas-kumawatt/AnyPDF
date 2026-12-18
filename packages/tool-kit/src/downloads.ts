/**
 * Getting outputs onto the person's disk (design.md §6 "Downloads"): one file downloads directly;
 * several go into a ZIP (built in the worker, `zipOutputs`); where the File System Access API exists
 * (Chromium), "Save to folder…" writes each file into a folder they pick, never overwriting a file
 * already there. Nothing is uploaded: these are local blob URLs and local file handles.
 */
import { uniqueNames } from './naming';

/** Downloads one blob under a name through a temporary `blob:` URL and a hidden download link. */
export function saveBlob(blob: Blob, name: string, doc: Document = document): void {
  const url = URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  doc.body.append(link);
  link.click();
  link.remove();
  // The download has started from the URL; keep it a moment for browsers that read it late.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/** The bits of the File System Access API used here (not in TypeScript's DOM types everywhere). */
interface DirectoryHandle {
  keys(): AsyncIterable<string>;
  getFileHandle(
    name: string,
    options: { create: boolean },
  ): Promise<{
    createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  }>;
}

type DirectoryPicker = (options: { mode: 'readwrite'; id?: string }) => Promise<DirectoryHandle>;

function picker(): DirectoryPicker | undefined {
  const fn = (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  return typeof fn === 'function' ? fn.bind(globalThis) : undefined;
}

/** True where "Save to folder…" can work (Chromium on desktop). */
export function canSaveToFolder(): boolean {
  return picker() !== undefined;
}

/**
 * Asks for a folder and writes the files into it. Names already in the folder are kept: a clash
 * gets " (2)" (`uniqueNames`). Returns the names written, or undefined if the person cancelled.
 */
export async function saveToFolder(
  files: readonly { name: string; blob: Blob }[],
  pick: DirectoryPicker | undefined = picker(),
): Promise<string[] | undefined> {
  if (pick === undefined) throw new Error('Save to folder is not supported here');
  let dir: DirectoryHandle;
  try {
    dir = await pick({ mode: 'readwrite', id: 'anypdf-output' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined;
    throw error;
  }
  const existing: string[] = [];
  for await (const name of dir.keys()) existing.push(name);
  const names = uniqueNames(
    files.map((f) => f.name),
    existing,
  );
  for (const [i, file] of files.entries()) {
    const handle = await dir.getFileHandle(names[i] ?? file.name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(file.blob);
    await writable.close();
  }
  return names;
}
