/**
 * ZIP output (design.md §6 "Downloads": several outputs go into a ZIP). Runs in the tools worker, so
 * the main thread never holds the archive while it is built. Entries are stored, not deflated: PDFs
 * and images are already compressed, and storing is many times faster. Names are made unique first
 * (`uniqueNames`), so no entry overwrites another (memory.md quick rule 8).
 *
 * fflate (MIT, 0.8.4) builds the archive; its asynchronous API starts workers from blob URLs, which
 * the CSP and Trusted Types forbid, so only `zipSync` is used.
 */
import { Zip, ZipPassThrough, zipSync, type Zippable } from 'fflate';
import { uniqueNames } from './naming';

export interface ZipEntry {
  readonly name: string;
  readonly blob: Blob;
  /** The working-folder key holding the same bytes (batch outputs), if any. */
  readonly stored?: string | undefined;
}

/** Reads a stored file in pieces into the caller's buffer (an OPFS sync access handle). */
export interface ZipReader {
  readonly size: number;
  read(into: Uint8Array, at: number): number;
  close(): void;
}

/** Writes the archive synchronously, piece by piece (an OPFS sync access handle). */
export interface ZipWriter {
  write(data: Uint8Array, at: number): number;
  close(): void;
}

/** Bytes read at a time by {@link zipInto}. */
const CHUNK = 1024 * 1024;

/**
 * The archive written straight from stored files into a writer, synchronously chunk by chunk with
 * one reused buffer (P1-22): nothing is allocated per chunk, so a 300 MB batch ZIP leaves no
 * garbage behind (reading entries as streams left 0–170 MiB for the collector in Chromium). fflate
 * hands each pushed chunk on before `push` returns when entries are added one after another, so the
 * buffer can be reused. Same entries and names as {@link zipStream}. Returns the archive's size.
 */
export async function zipInto(
  entries: readonly { readonly name: string; open(): Promise<ZipReader> }[],
  writer: ZipWriter,
  signal?: AbortSignal,
): Promise<number> {
  const names = uniqueNames(entries.map((e) => e.name));
  const state: { at: number; failure: Error | undefined; finished: boolean } = {
    at: 0,
    failure: undefined,
    finished: false,
  };
  const zip = new Zip((error, chunk, final) => {
    if (error !== null) {
      state.failure = error;
      return;
    }
    state.at += writer.write(chunk, state.at);
    if (final) state.finished = true;
  });
  const buffer = new Uint8Array(CHUNK);
  for (const [i, entry] of entries.entries()) {
    signal?.throwIfAborted();
    const file = new ZipPassThrough(names[i] ?? entry.name);
    file.mtime = ZIP_EPOCH;
    zip.add(file);
    const reader = await entry.open();
    try {
      for (let at = 0; at < reader.size;) {
        signal?.throwIfAborted();
        const read = reader.read(buffer, at);
        if (read === 0) break;
        file.push(buffer.subarray(0, read), false);
        at += read;
      }
    } finally {
      reader.close();
    }
    file.push(new Uint8Array(0), true);
    if (state.failure !== undefined) throw state.failure;
  }
  zip.end();
  if (state.failure !== undefined) throw state.failure;
  if (!state.finished) throw new Error('The ZIP ended without its final chunk');
  return state.at;
}

/** Fixed timestamp for every entry, so the same outputs give the same archive bytes. */
const ZIP_EPOCH = new Date(1980, 0, 1);

export async function zipBlobs(entries: readonly ZipEntry[], signal?: AbortSignal): Promise<Blob> {
  const names = uniqueNames(entries.map((e) => e.name));
  const files: Zippable = {};
  for (const [i, entry] of entries.entries()) {
    signal?.throwIfAborted();
    files[names[i] ?? entry.name] = [
      new Uint8Array(await entry.blob.arrayBuffer()),
      { level: 0, mtime: ZIP_EPOCH },
    ];
  }
  signal?.throwIfAborted();
  const bytes = zipSync(files, { level: 0, mtime: ZIP_EPOCH });
  return new Blob([bytes], { type: 'application/zip' });
}

/**
 * The same archive as a stream, for outputs too large to hold together (a batch, P1-22): entries are
 * read in the blob's own chunks and stored as they come (fflate's streaming `Zip` with
 * `ZipPassThrough`, synchronous and worker-free), so memory holds one chunk at a time whatever the
 * total. Pull-based: nothing is read until the consumer asks, so a slow writer can't make it queue.
 * Entries use data descriptors (sizes after the data), which every unzip tool reads.
 */
export function zipStream(
  entries: readonly ZipEntry[],
  signal?: AbortSignal,
): ReadableStream<Uint8Array> {
  const names = uniqueNames(entries.map((e) => e.name));
  // Written by fflate's callback, which runs synchronously inside `add`, `push` and `end`; read
  // through `state` so the checks below aren't narrowed away.
  const state: { pending: Uint8Array[]; failure: Error | undefined; finished: boolean } = {
    pending: [],
    failure: undefined,
    finished: false,
  };
  let ending = false;
  const zip = new Zip((error, chunk, final) => {
    if (error !== null) {
      state.failure = error;
      return;
    }
    state.pending.push(chunk);
    if (final) state.finished = true;
  });
  let index = 0;
  let current:
    { file: ZipPassThrough; reader: ReadableStreamDefaultReader<Uint8Array> } | undefined;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (state.pending.length === 0 && !state.finished) {
          signal?.throwIfAborted();
          if (current === undefined) {
            const entry = entries[index];
            if (entry === undefined) {
              if (ending) throw new Error('The ZIP stream ended without its final chunk');
              ending = true;
              zip.end();
            } else {
              const file = new ZipPassThrough(names[index] ?? entry.name);
              file.mtime = ZIP_EPOCH;
              zip.add(file);
              current = { file, reader: entry.blob.stream().getReader() };
            }
          } else {
            const { done, value } = await current.reader.read();
            if (done) {
              current.file.push(new Uint8Array(0), true);
              current = undefined;
              index++;
            } else {
              current.file.push(value, false);
            }
          }
          if (state.failure !== undefined) throw state.failure;
        }
        const out = state.pending;
        state.pending = [];
        for (const chunk of out) controller.enqueue(chunk);
        if (state.finished) controller.close();
      } catch (error) {
        void current?.reader.cancel().catch(() => undefined);
        current = undefined;
        controller.error(error);
      }
    },
    cancel() {
      void current?.reader.cancel().catch(() => undefined);
      current = undefined;
    },
  });
}
