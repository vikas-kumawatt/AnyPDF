/**
 * OPFS writes through a worker (still-open.md, P1-06 → P1-08). Safari before 26 has no
 * `createWritable` on the main thread (Inferred, ADR-0004 §5), but every browser with OPFS has
 * `createSyncAccessHandle` in a dedicated worker. When the main thread can't write, `openStorage`
 * can route writes to a small storage worker; reads, listing and removal stay on the main thread,
 * where they work everywhere.
 *
 * Main side: {@link workerBlobWriter}. Worker side: `@anypdf/storage/blob-worker` (an entry file
 * that calls {@link exposeBlobWriter}). Create the worker through the Trusted Types policy
 * (`createModuleWorker` in @anypdf/jobs).
 */
import { expose, wrap, type Endpoint } from 'comlink';
import { OpfsBlobStore, type BlobData } from './blob-store';
import { StorageError, toStorageError, type StorageErrorCode } from './errors';

/** Writes one entry; the store's `write` delegates to it. */
export type BlobWriter = (key: string, data: BlobData) => Promise<number>;

/** A Worker, or anything shaped like one. */
export interface BlobWorkerLike extends Endpoint {
  terminate(): void;
}

type Reply =
  | { readonly ok: true; readonly bytes: number }
  | { readonly ok: false; readonly code: StorageErrorCode; readonly message: string };

interface BlobWriterApi {
  write(key: string, data: Blob): Promise<Reply>;
}

/** Worker side: writes with OPFS from inside the worker (sync access handle where needed). */
export function exposeBlobWriter(endpoint?: Endpoint): void {
  let store: Promise<OpfsBlobStore> | undefined;
  const api: BlobWriterApi = {
    async write(key, data) {
      try {
        store ??= OpfsBlobStore.open();
        const opened = await store.catch((error: unknown) => {
          store = undefined;
          throw error;
        });
        return { ok: true, bytes: await opened.write(key, data) };
      } catch (error) {
        const mapped = toStorageError(error, 'OPFS write in the storage worker failed');
        return { ok: false, code: mapped.code, message: mapped.message };
      }
    },
  };
  expose(api, endpoint);
}

/**
 * Main side: a writer that sends each entry to `worker` as a `Blob`. A `Blob` crosses without a
 * copy; bytes and streams become a `Blob` first (Safari can't transfer streams).
 */
export function workerBlobWriter(worker: BlobWorkerLike): BlobWriter {
  const remote = wrap<BlobWriterApi>(worker);
  return async (key, data) => {
    const blob =
      data instanceof Blob
        ? data
        : data instanceof ReadableStream
          ? await new Response(data).blob()
          : new Blob([data]);
    const reply = await remote.write(key, blob);
    if (!reply.ok) throw new StorageError(reply.code, reply.message);
    return reply.bytes;
  };
}
