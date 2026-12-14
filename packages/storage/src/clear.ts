import { KNOWN_DATABASES, PRECACHE_PREFIX } from './constants';
import { serviceWorkerContainer, storageManager } from './env';

export interface ClearAllOptions {
  /**
   * Also remove the offline app: the service-worker precache and the registration.
   * Off by default (ADR-0004 §6, question 1): the precache holds only public app code, no user
   * data, and removing it stops the installed app from opening offline until it is online again.
   */
  includeOfflineApp?: boolean;
  /** Open connections to close first (our Dexie instance), so deletion isn't blocked. */
  close?: readonly { close(): void }[];
  /** How long to wait for another tab to release a database before reporting it. Default 5 s. */
  blockedTimeoutMs?: number;
}

export interface ClearAllReport {
  /** Everything that should be gone is gone (the precache excepted unless asked for). */
  complete: boolean;
  /** Entries left at the OPFS root after clearing. */
  opfsRemaining: number;
  /** IndexedDB databases left (names are ours, never user data). */
  databasesRemaining: string[];
  /** Cache Storage caches left, other than a kept precache. */
  cachesRemaining: string[];
  /** Precache caches kept on purpose. */
  precacheKept: string[];
  serviceWorkersUnregistered: number;
}

function isPrecache(name: string): boolean {
  return name.startsWith(PRECACHE_PREFIX);
}

async function opfsRoot(): Promise<FileSystemDirectoryHandle | undefined> {
  const storage = storageManager();
  if (typeof storage?.getDirectory !== 'function') return undefined;
  try {
    return await storage.getDirectory();
  } catch {
    return undefined;
  }
}

async function opfsEntries(root: FileSystemDirectoryHandle | undefined): Promise<string[]> {
  const names: string[] = [];
  if (root) for await (const name of root.keys()) names.push(name);
  return names;
}

async function clearOpfs(): Promise<number> {
  const root = await opfsRoot();
  for (const name of await opfsEntries(root)) {
    try {
      await root?.removeEntry(name, { recursive: true });
    } catch {
      // An open writable or sync handle in another context blocks removal; it's reported below.
    }
  }
  return (await opfsEntries(root)).length;
}

function idb(): IDBFactory | undefined {
  return (globalThis as { indexedDB?: IDBFactory }).indexedDB;
}

async function databaseNames(): Promise<string[]> {
  const factory = idb();
  if (!factory) return [];
  if (typeof factory.databases === 'function') {
    const list = await factory.databases();
    return list.map((d) => d.name).filter((n): n is string => typeof n === 'string');
  }
  return [...KNOWN_DATABASES];
}

function deleteDatabase(factory: IDBFactory, name: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const request = factory.deleteDatabase(name);
    const timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
    request.onsuccess = () => {
      clearTimeout(timer);
      resolve(true);
    };
    request.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    // `blocked` means another connection is open; the request still completes once it closes,
    // so keep waiting until the timeout.
  });
}

async function clearIndexedDb(timeoutMs: number): Promise<string[]> {
  const factory = idb();
  if (!factory) return [];
  const left: string[] = [];
  for (const name of await databaseNames()) {
    if (!(await deleteDatabase(factory, name, timeoutMs))) left.push(name);
  }
  if (typeof factory.databases === 'function') return databaseNames();
  return left;
}

function cacheStorage(): CacheStorage | undefined {
  return (globalThis as { caches?: CacheStorage }).caches;
}

async function clearCaches(
  includeOfflineApp: boolean,
): Promise<{ left: string[]; kept: string[] }> {
  const store = cacheStorage();
  if (!store) return { left: [], kept: [] };
  for (const name of await store.keys()) {
    if (includeOfflineApp || !isPrecache(name)) await store.delete(name);
  }
  const remaining = await store.keys();
  return {
    left: remaining.filter((n) => includeOfflineApp || !isPrecache(n)),
    kept: includeOfflineApp ? [] : remaining.filter(isPrecache),
  };
}

async function unregisterServiceWorkers(): Promise<number> {
  const container = serviceWorkerContainer();
  if (typeof container?.getRegistrations !== 'function') return 0;
  const registrations = await container.getRegistrations();
  let count = 0;
  for (const registration of registrations) if (await registration.unregister()) count++;
  return count;
}

function clearWebStorage(): void {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    try {
      (globalThis as Partial<Record<typeof key, Storage>>)[key]?.clear();
    } catch {
      // Unavailable (worker, or blocked by browser settings): nothing to clear.
    }
  }
}

/**
 * "Clear all data" (PLAT-11, PRD §6.3, ADR-0004 §3.6): deletes every OPFS entry, every IndexedDB
 * database and every Cache Storage cache for the origin (downloaded packs included), plus
 * localStorage and sessionStorage. The offline app's precache stays unless `includeOfflineApp`.
 * Then it checks each store and reports what is left, so the UI never claims more than was done.
 */
export async function clearAllData(options: ClearAllOptions = {}): Promise<ClearAllReport> {
  const includeOfflineApp = options.includeOfflineApp ?? false;
  for (const connection of options.close ?? []) connection.close();

  const opfsRemaining = await clearOpfs();
  const databasesRemaining = await clearIndexedDb(options.blockedTimeoutMs ?? 5_000);
  const caches = await clearCaches(includeOfflineApp);
  const serviceWorkersUnregistered = includeOfflineApp ? await unregisterServiceWorkers() : 0;
  clearWebStorage();

  return {
    complete: opfsRemaining === 0 && databasesRemaining.length === 0 && caches.left.length === 0,
    opfsRemaining,
    databasesRemaining,
    cachesRemaining: caches.left,
    precacheKept: caches.kept,
    serviceWorkersUnregistered,
  };
}
