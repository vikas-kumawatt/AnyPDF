/**
 * Keeping files that came in (P1-16) in the workspace storage (P1-06, `FileRepository`: OPFS, or
 * memory where the browser has no OPFS). The bytes are streamed from the `File` into OPFS, never
 * read whole on the main thread.
 *
 * Each screen opens its own storage (`openAppStorage()`), and in the memory fallback the bytes live
 * in that instance only: the next screen's start-up would find the record without its bytes. So the
 * `File` itself is also kept here, in this page, by file id: the viewer takes it from here first,
 * which also spares it a read back from OPFS. A full page load starts empty.
 */
import type { AppStorage, FileRecord } from '@anypdf/storage';

const kept = new Map<string, File>();

/** The `File` a file id was stored from, if it came in on this page. */
export function keptFile(id: string): File | undefined {
  return kept.get(id);
}

export interface Stored {
  readonly record: FileRecord;
  readonly file: File;
}

/**
 * Stores each file and returns what was stored, in order. Stops at the first failure (quota) and
 * throws it; files stored before it stay stored.
 */
export async function storeFiles(
  storage: Pick<AppStorage, 'files'>,
  files: readonly File[],
): Promise<Stored[]> {
  const out: Stored[] = [];
  for (const file of files) {
    const record = await storage.files.put({ name: file.name, type: file.type, data: file });
    kept.set(record.id, file);
    out.push({ record, file });
  }
  return out;
}

/** For tests. */
export function forgetKept(): void {
  kept.clear();
}
