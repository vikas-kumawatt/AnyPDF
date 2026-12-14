import { OPFS_FILES_DIR } from './constants';
import { fileHandlePrototype, storageManager } from './env';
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

export class OpfsBlobStore implements BlobStore {
  readonly kind = 'opfs';
  readonly #dir: FileSystemDirectoryHandle;

  private constructor(dir: FileSystemDirectoryHandle) {
    this.#dir = dir;
  }

  /** Opens the OPFS files folder. Throws `unsupported` if OPFS is missing or can't be written. */
  static async open(): Promise<OpfsBlobStore> {
    const storage = storageManager();
    if (typeof storage?.getDirectory !== 'function') {
      throw new StorageError('unsupported', 'OPFS is not available');
    }
    try {
      const root = await storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_FILES_DIR, { create: true });
      const store = new OpfsBlobStore(dir);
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
    try {
      const handle = await this.#dir.getFileHandle(key, { create: true });
      if (typeof handle.createWritable === 'function') return await writeWithWritable(handle, data);
      if (typeof handle.createSyncAccessHandle === 'function') {
        return await writeWithSyncHandle(handle, data);
      }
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

/** OPFS where it can be written, otherwise the memory fallback. */
export async function openBlobStore(): Promise<BlobStore> {
  if (!OpfsBlobStore.canWrite()) return new MemoryBlobStore();
  try {
    return await OpfsBlobStore.open();
  } catch (error) {
    if (error instanceof StorageError && error.code === 'unsupported') return new MemoryBlobStore();
    throw error;
  }
}
