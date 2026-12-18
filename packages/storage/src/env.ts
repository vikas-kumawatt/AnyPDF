/**
 * Feature access that may be missing: in Node (unit tests), in workers, in insecure contexts
 * and in some private modes. The DOM types say these always exist; they don't.
 */

interface MaybeGlobals {
  navigator?: {
    storage?: Partial<StorageManager>;
    serviceWorker?: Partial<ServiceWorkerContainer>;
    locks?: Partial<LockManager>;
  };
  caches?: CacheStorage;
  crypto?: Partial<Crypto>;
  location?: { origin?: string };
  FileSystemFileHandle?: { prototype: Partial<FileSystemFileHandle> };
}

const g = globalThis as unknown as MaybeGlobals;

export function storageManager(): Partial<StorageManager> | undefined {
  return g.navigator?.storage;
}

export function serviceWorkerContainer(): Partial<ServiceWorkerContainer> | undefined {
  return g.navigator?.serviceWorker;
}

export function fileHandlePrototype(): Partial<FileSystemFileHandle> | undefined {
  return g.FileSystemFileHandle?.prototype;
}

export function lockManager(): Partial<LockManager> | undefined {
  return g.navigator?.locks;
}

/** Missing in insecure contexts and in Node. */
export function cacheStorage(): CacheStorage | undefined {
  return g.caches;
}

export function subtleCrypto(): SubtleCrypto | undefined {
  return g.crypto?.subtle;
}

export function locationOrigin(): string | undefined {
  return g.location?.origin;
}
