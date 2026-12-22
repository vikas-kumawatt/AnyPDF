import { OPFS_FILES_DIR, type OPFS_TEMP_DIR } from './constants';
import { fileHandlePrototype, storageManager } from './env';
import type { BlobWorkerLike, BlobWriter } from './blob-writer';
import { workerBlobWriter } from './blob-writer';
import { StorageError, toStorageError } from './errors';

export type BlobData =
  Blob | ArrayBuffer | ArrayBufferView<ArrayBuffer> | ReadableStream<Uint8Array>;

/**
 * Where file bytes live. Keys are opaque ids chosen by the caller (`FileRepository` uses
 * `crypto.randomUUID()`), never user file names, so no file name reaches OPFS or a log.
 */
export interface BlobStore {
  /** `opfs` survives a reload; `memory` is the fallback that doesn't (ADR-0004 §4). */
  readonly kind: 'opfs' | 'memory';
  write(key: string, data: BlobData): Promise<number>;
  /** A read-only `File` backed by storage: read it with `slice()` to avoid loading it all. */
  read(key: string): Promise<File>;
  has(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

const PROBE_KEY = '__probe';
const KEY_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function checkKey(key: string): void {
  if (!KEY_PATTERN.test(key)) throw new StorageError('unknown', 'Invalid storage key');
}

function toStream(data: BlobData): ReadableStream<Uint8Array> {
  if (data instanceof ReadableStream) return data;
  if (data instanceof Blob) return data.stream();
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Blob([bytes]).stream();
}

/** Writes through a sync access handle (workers only), one chunk at a time. */
async function writeWithSyncHandle(handle: FileSystemFileHandle, data: BlobData): Promise<number> {
  const access = await handle.createSyncAccessHandle();
  try {
    access.truncate(0);
    if (!(data instanceof Blob) && !(data instanceof ReadableStream)) {
      // Bytes go straight to the file: wrapping them in a Blob first would put a copy in the
      // browser's blob storage until this context's next garbage collection (P1-22: a batch of
      // 3 MB outputs grew Chromium's browser process by about 2 MB per file that way).
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
      const written = access.write(bytes, { at: 0 });
      access.flush();
      return written;
    }
    let at = 0;
    const reader = toStream(data).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      at += access.write(value, { at });
    }
    access.flush();
    return at;
  } finally {
    access.close();
  }
}

async function writeWithWritable(handle: FileSystemFileHandle, data: BlobData): Promise<number> {
  const writable = await handle.createWritable();
  let size = 0;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  // pipeTo closes the writable on success and aborts it (discarding the swap file) on error.
  await toStream(data).pipeThrough(counter).pipeTo(writable);
  return size;
}

/** Reads an entry into the caller's buffer, synchronously (workers only; see `OpfsBlobStore.openReader`). */
export interface SyncReader {
  readonly size: number;
  /** Reads up to `into.length` bytes at `at`; returns how many were read (0 at the end). */
  read(into: Uint8Array, at: number): number;
  close(): void;
}

/** Writes an entry from the caller's buffers, synchronously (workers only; see `OpfsBlobStore.openWriter`). */
export interface SyncWriter {
  /** Writes `data` at `at`; returns how many bytes were written. */
  write(data: Uint8Array, at: number): number;
  /** Flushes and releases the file. */
  close(): void;
}

export interface OpfsOpenOptions {
  /**
   * Writes entries elsewhere (a storage worker, blob-writer.ts) for a context that can read OPFS
   * but not write it: the main thread in Safari before 26.
   */
  readonly writer?: BlobWriter;
  /** The OPFS folder to use. Default `OPFS_FILES_DIR`; working files use `OPFS_TEMP_DIR`. */
  readonly dir?: typeof OPFS_FILES_DIR | typeof OPFS_TEMP_DIR;
}

export class OpfsBlobStore implements BlobStore {
  readonly kind = 'opfs';
  readonly #dir: FileSystemDirectoryHandle;
  readonly #writer: BlobWriter | undefined;

  private constructor(dir: FileSystemDirectoryHandle, writer: BlobWriter | undefined) {
    this.#dir = dir;
    this.#writer = writer;
  }

  /** Opens the OPFS files folder. Throws `unsupported` if OPFS is missing or can't be written. */
  static async open(options: OpfsOpenOptions = {}): Promise<OpfsBlobStore> {
    const storage = storageManager();
    if (typeof storage?.getDirectory !== 'function') {
      throw new StorageError('unsupported', 'OPFS is not available');
    }
    let root: FileSystemDirectoryHandle;
    try {
      root = await storage.getDirectory();
    } catch (error) {
      // No OPFS root at all means OPFS is unusable here, whatever the exception says: WebKit's
      // ephemeral sessions (Playwright's default context; Safari private browsing, Inferred) reject
      // with `UnknownError` (WebKit 26.6, e2e/storage.spec.ts). Report it as missing, not as a fault.
      throw new StorageError('unsupported', 'OPFS is not available in this context', {
        cause: error,
      });
    }
    if (options.writer !== undefined && (options.dir ?? OPFS_FILES_DIR) !== OPFS_FILES_DIR) {
      // The storage worker's writer always writes `files/`.
      throw new StorageError('unknown', 'A writer can only be used for the files folder');
    }
    try {
      const dir = await root.getDirectoryHandle(options.dir ?? OPFS_FILES_DIR, { create: true });
      const store = new OpfsBlobStore(dir, options.writer);
      // Some private modes expose OPFS but refuse writes (Inferred): probe once.
      await store.write(PROBE_KEY, new Uint8Array(1));
      await store.remove(PROBE_KEY);
      return store;
    } catch (error) {
      throw toStorageError(error, 'OPFS could not be opened');
    }
  }

  /** True if this context can write OPFS files (main thread needs `createWritable`). */
  static canWrite(): boolean {
    const proto = fileHandlePrototype();
    return (
      typeof proto?.createWritable === 'function' ||
      typeof proto?.createSyncAccessHandle === 'function'
    );
  }

  async write(key: string, data: BlobData): Promise<number> {
    checkKey(key);
    if (this.#writer !== undefined) return this.#writer(key, data);
    try {
      const handle = await this.#dir.getFileHandle(key, { create: true });
      // In a worker, prefer the sync access handle: it is the one write API every browser with OPFS
      // has there (Safari before 26 has no createWritable), so the storage worker takes the same
      // path everywhere. It exists only in dedicated workers.
      if (typeof handle.createSyncAccessHandle === 'function') {
        return await writeWithSyncHandle(handle, data);
      }
      if (typeof handle.createWritable === 'function') return await writeWithWritable(handle, data);
      throw new StorageError('unsupported', 'No OPFS write API in this context');
    } catch (error) {
      throw toStorageError(error, 'OPFS write failed');
    }
  }

  async read(key: string): Promise<File> {
    checkKey(key);
    try {
      const handle = await this.#dir.getFileHandle(key);
      return await handle.getFile();
    } catch (error) {
      throw toStorageError(error, 'OPFS read failed');
    }
  }

  async has(key: string): Promise<boolean> {
    checkKey(key);
    try {
      await this.#dir.getFileHandle(key);
      return true;
    } catch (error) {
      if (toStorageError(error, '').code === 'not-found') return false;
      throw toStorageError(error, 'OPFS lookup failed');
    }
  }

  async remove(key: string): Promise<void> {
    checkKey(key);
    try {
      await this.#dir.removeEntry(key);
    } catch (error) {
      const mapped = toStorageError(error, 'OPFS remove failed');
      if (mapped.code !== 'not-found') throw mapped;
    }
  }

  async keys(): Promise<string[]> {
    const out: string[] = [];
    for await (const name of this.#dir.keys()) out.push(name);
    return out;
  }

  /**
   * Opens an entry for reading through a sync access handle, so a large file can be read in pieces
   * into one reused buffer instead of a new chunk per read (no garbage for the collector). Workers
   * only: undefined where there is no sync access handle. The handle locks the entry until `close()`.
   */
  async openReader(key: string): Promise<SyncReader | undefined> {
    checkKey(key);
    try {
      const handle = await this.#dir.getFileHandle(key);
      if (typeof handle.createSyncAccessHandle !== 'function') return undefined;
      const access = await handle.createSyncAccessHandle();
      return {
        size: access.getSize(),
        read: (into, at) => access.read(into, { at }),
        close: () => {
          access.close();
        },
      };
    } catch (error) {
      throw toStorageError(error, 'OPFS read failed');
    }
  }

  /** Creates (or empties) an entry for writing through a sync access handle. Workers only, like `openReader`. */
  async openWriter(key: string): Promise<SyncWriter | undefined> {
    checkKey(key);
    if (this.#writer !== undefined) return undefined;
    try {
      const handle = await this.#dir.getFileHandle(key, { create: true });
      if (typeof handle.createSyncAccessHandle !== 'function') return undefined;
      const access = await handle.createSyncAccessHandle();
      access.truncate(0);
      return {
        write: (data, at) => access.write(data, { at }),
        close: () => {
          access.flush();
          access.close();
        },
      };
    } catch (error) {
      throw toStorageError(error, 'OPFS write failed');
    }
  }

  /**
   * Removes entries last written before `before` (ms since the epoch). For working folders whose
   * owner may have gone away without cleaning up (a tab closed mid-batch). Returns how many went.
   * Entries another context holds open can't be removed and are left for next time.
   */
  async removeStale(before: number): Promise<number> {
    let removed = 0;
    for (const key of await this.keys()) {
      try {
        const file = await (await this.#dir.getFileHandle(key)).getFile();
        if (file.lastModified >= before) continue;
        await this.#dir.removeEntry(key);
        removed++;
      } catch {
        // Gone already, or open elsewhere: nothing to do.
      }
    }
    return removed;
  }
}

/** Fallback when OPFS is missing (some private modes): works, but nothing survives a reload. */
export class MemoryBlobStore implements BlobStore {
  readonly kind = 'memory';
  readonly #files = new Map<string, File>();

  async write(key: string, data: BlobData): Promise<number> {
    checkKey(key);
    const blob = data instanceof Blob ? data : await new Response(toStream(data)).blob();
    this.#files.set(key, new File([blob], key, { type: blob.type }));
    return blob.size;
  }

  read(key: string): Promise<File> {
    checkKey(key);
    const file = this.#files.get(key);
    return file
      ? Promise.resolve(file)
      : Promise.reject(new StorageError('not-found', 'No such entry'));
  }

  has(key: string): Promise<boolean> {
    checkKey(key);
    return Promise.resolve(this.#files.has(key));
  }

  remove(key: string): Promise<void> {
    checkKey(key);
    this.#files.delete(key);
    return Promise.resolve();
  }

  keys(): Promise<string[]> {
    return Promise.resolve([...this.#files.keys()]);
  }

  clear(): void {
    this.#files.clear();
  }
}

export interface OpenBlobStoreOptions {
  /**
   * Creates the storage worker (`@anypdf/storage/blob-worker`) used when this context can read OPFS
   * but not write it (Safari's main thread before 26). Without it, such a context gets the memory
   * fallback. Created only when needed.
   */
  readonly worker?: () => BlobWorkerLike;
}

/**
 * OPFS where it can be written; OPFS with writes in a storage worker where only a worker can write;
 * otherwise the memory fallback.
 */
export async function openBlobStore(options: OpenBlobStoreOptions = {}): Promise<BlobStore> {
  if (OpfsBlobStore.canWrite()) {
    try {
      return await OpfsBlobStore.open();
    } catch (error) {
      if (error instanceof StorageError && error.code === 'unsupported')
        return new MemoryBlobStore();
      throw error;
    }
  }
  if (options.worker !== undefined && typeof storageManager()?.getDirectory === 'function') {
    let worker: BlobWorkerLike | undefined;
    try {
      worker = options.worker();
      // The probe in open() goes through the worker, so a worker that can't write fails here.
      return await OpfsBlobStore.open({ writer: workerBlobWriter(worker) });
    } catch {
      worker?.terminate();
    }
  }
  return new MemoryBlobStore();
}
