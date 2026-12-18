/**
 * @anypdf/storage: the only way the app touches OPFS, IndexedDB and storage quota (ADR-0004 §3.7).
 * Engine packs in Cache Storage are managed by the pack manager in `src/packs/` (P1-07, `createPackManager`).
 */
import {
  MemoryBlobStore,
  openBlobStore,
  type BlobStore,
  type OpenBlobStoreOptions,
} from './blob-store';
import { clearAllData, type ClearAllOptions, type ClearAllReport } from './clear';
import { openDb, type AnyPdfDb } from './db';
import { FileRepository } from './files';

export * from './blob-store';
export * from './blob-writer';
export * from './clear';
export * from './constants';
export * from './db';
export * from './errors';
export * from './files';
export * from './persist';
export * from './quota';
export * from './packs';

export interface AppStorage {
  readonly db: AnyPdfDb;
  readonly blobs: BlobStore;
  readonly files: FileRepository;
  /** Clears everything, closing this instance's database first. The instance is unusable after. */
  clearAll(options?: Omit<ClearAllOptions, 'close'>): Promise<ClearAllReport>;
}

export interface OpenStorageOptions {
  /** See {@link OpenBlobStoreOptions.worker}: OPFS writes through a worker where needed (Safari). */
  readonly blobWorker?: OpenBlobStoreOptions['worker'];
}

/**
 * Opens storage for this context and reconciles the two stores (ADR-0004 §4).
 * `files.persistent` is false when only the in-memory fallback was available.
 */
export async function openStorage(options: OpenStorageOptions = {}): Promise<AppStorage> {
  const db = openDb();
  await db.open();
  const blobs = await openBlobStore(
    options.blobWorker === undefined ? {} : { worker: options.blobWorker },
  );
  const files = new FileRepository(db, blobs);
  await files.reconcile();
  return {
    db,
    blobs,
    files,
    async clearAll(options = {}) {
      if (blobs instanceof MemoryBlobStore) blobs.clear();
      return clearAllData({ ...options, close: [db] });
    },
  };
}
