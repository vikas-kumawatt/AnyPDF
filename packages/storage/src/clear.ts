import { KNOWN_DATABASES, OFFLINE_APP_DATABASES, PRECACHE_PREFIX } from './constants';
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

/**
 * Empties every object store of a database through a connection of our own. Unlike deleting it, this
 * isn't blocked by another open connection (the service worker's). True when it is empty.
 */
function emptyDatabase(factory: IDBFactory, name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request = factory.open(name);
    request.onerror = () => {
      resolve(false);
    };
    request.onsuccess = () => {
      const db = request.result;
      const stores = [...db.objectStoreNames];
      if (stores.length === 0) {
        db.close();
        resolve(true);
        return;
      }
      const tx = db.transaction(stores, 'readwrite');
      for (const store of stores) tx.objectStore(store).clear();
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(false);
      };
    };
  });
}

async function clearIndexedDb(timeoutMs: number, includeOfflineApp: boolean): Promise<string[]> {
  const factory = idb();
  if (!factory) return [];
  const left: string[] = [];
  const emptied = new Set<string>();
  for (const name of await databaseNames()) {
    if (!includeOfflineApp && OFFLINE_APP_DATABASES.includes(name)) {
      if (await emptyDatabase(factory, name)) emptied.add(name);
      else left.push(name);
      continue;
    }
    if (!(await deleteDatabase(factory, name, timeoutMs))) left.push(name);
  }
  if (typeof factory.databases === 'function')
    return (await databaseNames()).filter((n) => !emptied.has(n));
  return left;
}

/** How many times clear-all deletes the caches before it reports one as left. */
const CACHE_DELETE_PASSES = 3;

function cacheStorage(): CacheStorage | undefined {
  return (globalThis as { caches?: CacheStorage }).caches;
}

async function clearCaches(
  includeOfflineApp: boolean,
): Promise<{ left: string[]; kept: string[] }> {
  const store = cacheStorage();
  if (!store) return { left: [], kept: [] };
  const toDelete = (names: string[]) => names.filter((n) => includeOfflineApp || !isPrecache(n));
  // The service worker can write a runtime cache back while we delete it: a page or font it was
  // still caching for the first visit (`SW_MESSAGE.cacheUrls`) lands after the delete (P1-18: about
  // 1 clear in 100 under test load reported `anypdf-fonts` left). Such a write holds public files
  // only, so delete again; each pass needs another fetch in flight to lose the race.
  let remaining = await store.keys();
  for (let pass = 0; pass < CACHE_DELETE_PASSES && toDelete(remaining).length > 0; pass++) {
    for (const name of toDelete(remaining)) await store.delete(name);
    remaining = await store.keys();
  }
  return {
    left: toDelete(remaining),
    kept: includeOfflineApp ? [] : remaining.filter(isPrecache),
  };
}

async function unregisterServiceWorkers(): Promise<number> {
  const container = serviceWorkerContainer();
  if (typeof container?.getRegistrations !== 'function') return 0;
  const registrations = await container.getRegistrations();
  for (const registration of registrations) {
    try {
      await registration.unregister();
    } catch {
      // Counted below from what is left.
    }
  }
  // Count what is gone rather than trusting `unregister()`: under load Firefox resolves it `false`
  // for a registration it removes all the same (P1-18: `getRegistrations()` lists none afterwards).
  const left = new Set((await container.getRegistrations()).map((r) => r.scope));
  return registrations.filter((r) => !left.has(r.scope)).length;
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
 * localStorage and sessionStorage. The offline app's precache stays unless `includeOfflineApp`, and
 * so does the service worker's own database (`OFFLINE_APP_DATABASES`), emptied rather than deleted.
 * Then it checks each store and reports what is left, so the UI never claims more than was done.
 */
export async function clearAllData(options: ClearAllOptions = {}): Promise<ClearAllReport> {
  const includeOfflineApp = options.includeOfflineApp ?? false;
  for (const connection of options.close ?? []) connection.close();

  const opfsRemaining = await clearOpfs();
  const databasesRemaining = await clearIndexedDb(
    options.blockedTimeoutMs ?? 5_000,
    includeOfflineApp,
  );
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
