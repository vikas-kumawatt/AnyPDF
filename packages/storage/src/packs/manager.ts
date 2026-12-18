import { cacheStorage, lockManager, locationOrigin, subtleCrypto } from '../env';
import { getStorageEstimate, hasRoomFor } from '../quota';
import { PackError, toPackError } from './errors';
import { packDownloadSize, parsePackManifest, type PackFile, type PackManifest } from './manifest';

/**
 * The pack manager (P1-07, PLAT-02, architecture §7, ADR-0004 §3.3): fetches a pack's manifest,
 * downloads its files from this site with progress and an AbortSignal, checks every chunk's and
 * every joined file's sha256, and keeps the pack in Cache Storage. Installed packs are read back
 * from the cache only, so they work offline.
 *
 * Storage layout: one cache per installed pack version, `anypdf-pack-<id>@<version>`, holding each
 * file (joined) under its URL `<origin>/packs/<id>/<version>/<name>`, plus a marker entry
 * `…/<version>/.installed.json` (the manifest and the install time) written last. A cache without the
 * marker is an interrupted install and counts as not installed. "Clear all data" deletes these
 * caches by default, since only `anypdf-precache*` is kept (ADR-0004 §6 question 1).
 *
 * Hooks for later tickets:
 * - P1-08 (job system): an engine worker loads its files with `file(id, name)` (cache only, never the
 *   network) and asks the UI for consent through `PackConsentDialog` when `get(id)` is undefined.
 * - P1-18 (Settings → Offline packs): `list()`, `remove(id)`, `verify(id)` and `subscribe()`, which
 *   also hears installs and removals from other tabs.
 */

/** Every pack cache starts with this. It must never start with `PRECACHE_PREFIX`. */
export const PACK_CACHE_PREFIX = 'anypdf-pack-';
/** Where the site serves packs (apps/web/public/_headers has the caching rules). */
export const PACKS_BASE_PATH = '/packs/';
const MARKER = '.installed.json';
const CHANNEL = 'anypdf-packs';

export interface PackProgress {
  /** Bytes received and checked so far. */
  loaded: number;
  /** Bytes in the whole download (`packDownloadSize`). */
  total: number;
}

export interface InstalledPack {
  id: string;
  version: string;
  manifest: PackManifest;
  /** Bytes the pack's files take (before the browser's own storage overhead). */
  size: number;
  /** `Date.now()` when the install finished. */
  installedAt: number;
}

export interface InstallOptions {
  signal?: AbortSignal;
  onProgress?: (progress: PackProgress) => void;
}

export interface VerifyResult {
  ok: boolean;
  /** Names of files that are missing or no longer match their sha256. */
  failed: string[];
}

export interface PackManager {
  /** Fetches `/packs/<id>/manifest.json` (revalidated every time) and validates it. */
  fetchManifest(id: string, options?: { signal?: AbortSignal }): Promise<PackManifest>;
  /** The installed version of a pack, or undefined. Reads only Cache Storage. */
  get(id: string): Promise<InstalledPack | undefined>;
  /** Every installed pack, sorted by id. */
  list(): Promise<InstalledPack[]>;
  /**
   * Downloads and checks every file, then marks the pack installed and removes its older versions.
   * Call it only after the person agreed in the consent dialog. On any error nothing is left behind.
   */
  install(manifest: PackManifest, options?: InstallOptions): Promise<InstalledPack>;
  /** One file of an installed pack, from Cache Storage only (works offline). */
  file(id: string, name: string): Promise<Blob>;
  /** Re-hashes every file of an installed pack (Settings → Offline packs → check). */
  verify(id: string): Promise<VerifyResult>;
  /** Deletes every version of a pack. True if anything was removed. */
  remove(id: string): Promise<boolean>;
  /** Called after an install or removal in this tab or another. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export interface PackManagerOptions {
  /** The site's origin; requests anywhere else are refused. Default: `location.origin`. */
  origin?: string;
  /** Path the packs are served under. Default `/packs/`. */
  basePath?: string;
  /** For tests. Default: the global `fetch`. */
  fetch?: typeof fetch;
  /** For tests. Default: the global `caches`. */
  caches?: CacheStorage;
  /** Requests in flight at once for a chunked file. Default 3. */
  concurrency?: number;
  /** Whether `bytes` more will fit. Default: `navigator.storage.estimate()` with the critical margin. */
  hasRoom?: (bytes: number) => Promise<boolean>;
}

/** The pack's cache name for a version. */
export function packCacheName(id: string, version: string): string {
  return `${PACK_CACHE_PREFIX}${id}@${version}`;
}

/** Parses a cache name made by `packCacheName`, or undefined for any other cache. */
export function parsePackCacheName(name: string): { id: string; version: string } | undefined {
  if (!name.startsWith(PACK_CACHE_PREFIX)) return undefined;
  const rest = name.slice(PACK_CACHE_PREFIX.length);
  const at = rest.indexOf('@');
  if (at <= 0 || at === rest.length - 1) return undefined;
  return { id: rest.slice(0, at), version: rest.slice(at + 1) };
}

/** Lowercase hex sha256 through WebCrypto. */
export async function sha256Hex(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  const subtle = subtleCrypto();
  if (!subtle) throw new PackError('unsupported', 'WebCrypto is not available');
  const digest = new Uint8Array(await subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

const TYPES: Record<string, string> = {
  wasm: 'application/wasm',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  txt: 'text/plain; charset=utf-8',
};

function contentType(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return TYPES[ext] ?? 'application/octet-stream';
}

function sameFiles(a: PackManifest, b: PackManifest): boolean {
  return (
    a.files.length === b.files.length &&
    a.files.every((f, i) => f.name === b.files[i]?.name && f.sha256 === b.files[i].sha256)
  );
}

/** True when the installed pack is the manifest's version with the same files. */
export function isUpToDate(installed: InstalledPack | undefined, manifest: PackManifest): boolean {
  return (
    installed !== undefined &&
    installed.version === manifest.version &&
    sameFiles(installed.manifest, manifest)
  );
}

async function defaultHasRoom(bytes: number): Promise<boolean> {
  return hasRoomFor(await getStorageEstimate(), bytes);
}

/** Runs `tasks` with at most `limit` in flight; rejects with the first error. */
async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await (tasks[i] as () => Promise<T>)();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

export function createPackManager(options: PackManagerOptions = {}): PackManager {
  const origin = options.origin ?? locationOrigin();
  const basePath = options.basePath ?? PACKS_BASE_PATH;
  const fetchImpl = options.fetch ?? (globalThis as { fetch?: typeof fetch }).fetch;
  const concurrency = Math.max(1, options.concurrency ?? 3);
  const hasRoom = options.hasRoom ?? defaultHasRoom;
  const listeners = new Set<() => void>();
  let channel: BroadcastChannel | undefined;

  if (!/^\/(?!\/)(?:[A-Za-z0-9._-]+\/)*$/.test(basePath))
    throw new PackError('cross-origin', `basePath must be a same-origin path ending in /`);

  function store(): CacheStorage {
    const caches = options.caches ?? cacheStorage();
    if (!caches) throw new PackError('unsupported', 'Cache Storage is not available');
    return caches;
  }

  /** Absolute same-origin URL for a path under the packs folder. */
  function url(path: string): string {
    if (!origin || !/^https?:\/\/[^/]+$/.test(origin))
      throw new PackError('unsupported', 'no http(s) origin to load packs from');
    const resolved = new URL(path, `${origin}${basePath}`);
    if (resolved.origin !== origin || !resolved.pathname.startsWith(basePath))
      throw new PackError('cross-origin', 'pack URL leaves the packs folder');
    return resolved.href;
  }

  const fileUrl = (m: { id: string; version: string }, name: string): string =>
    url(`${m.id}/${m.version}/${name}`);

  function notify(remote = false): void {
    for (const listener of listeners) listener();
    if (!remote) channel?.postMessage('changed');
  }

  /** Runs `fn` holding a per-pack Web Lock, so two tabs never write the same pack at once. */
  async function withLock<T>(
    id: string,
    signal: AbortSignal | undefined,
    fn: () => Promise<T>,
  ): Promise<T> {
    const locks = lockManager();
    if (typeof locks?.request !== 'function') return fn();
    const lockOptions: LockOptions = signal ? { signal } : {};
    return locks.request(`${PACK_CACHE_PREFIX}${id}`, lockOptions, fn);
  }

  async function request(
    path: string,
    signal: AbortSignal | undefined,
    cache: RequestCache,
  ): Promise<Response> {
    if (!fetchImpl) throw new PackError('unsupported', 'fetch is not available');
    const target = url(path);
    const init: RequestInit = { credentials: 'same-origin', redirect: 'error', cache };
    if (signal) init.signal = signal;
    const response = await fetchImpl(target, init);
    if (response.url && new URL(response.url).origin !== origin)
      throw new PackError('cross-origin', 'pack response came from another origin');
    if (!response.ok)
      throw new PackError('network', `HTTP ${String(response.status)} for a pack file`);
    return response;
  }

  /** Downloads one served unit (a whole file or a chunk), checking its size and sha256. */
  async function download(
    path: string,
    size: number,
    sha256: string,
    signal: AbortSignal | undefined,
    onBytes: (n: number) => void,
  ): Promise<Uint8Array<ArrayBuffer>> {
    // no-store: the pack is kept in Cache Storage; a second copy in the HTTP cache would waste space.
    const response = await request(path, signal, 'no-store');
    const out = new Uint8Array(new ArrayBuffer(size));
    let offset = 0;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > size) {
          await reader.cancel();
          throw new PackError('integrity', 'pack file is larger than its manifest says');
        }
        out.set(value, offset);
        offset += value.byteLength;
        onBytes(value.byteLength);
      }
    }
    if (offset !== size)
      throw new PackError('integrity', 'pack file is shorter than its manifest says');
    if ((await sha256Hex(out)) !== sha256)
      throw new PackError('integrity', 'pack file sha256 mismatch');
    return out;
  }

  /** Downloads a file (whole or in chunks), checks it and returns it joined. */
  async function downloadFile(
    m: PackManifest,
    file: PackFile,
    signal: AbortSignal | undefined,
    onBytes: (n: number) => void,
  ): Promise<Blob> {
    const prefix = `${m.id}/${m.version}/`;
    if (!file.chunks) {
      const bytes = await download(prefix + file.name, file.size, file.sha256, signal, onBytes);
      return new Blob([bytes]);
    }
    const parts = await pool(
      file.chunks.map((c) => () => download(prefix + c.name, c.size, c.sha256, signal, onBytes)),
      concurrency,
    );
    const joined = new Blob(parts);
    // The chunks passed, so this catches a manifest whose chunks don't make up the file.
    if ((await sha256Hex(await joined.arrayBuffer())) !== file.sha256)
      throw new PackError('integrity', 'joined pack file sha256 mismatch');
    return joined;
  }

  async function readMarker(
    cache: Cache,
    id: string,
    version: string,
  ): Promise<InstalledPack | undefined> {
    const response = await cache.match(fileUrl({ id, version }, MARKER));
    if (!response) return undefined;
    try {
      const data = (await response.json()) as { manifest: unknown; installedAt: unknown };
      const manifest = parsePackManifest(data.manifest, id);
      if (manifest.version !== version || typeof data.installedAt !== 'number') return undefined;
      return {
        id,
        version,
        manifest,
        size: packDownloadSize(manifest),
        installedAt: data.installedAt,
      };
    } catch {
      return undefined;
    }
  }

  /** Installed versions by id (normally one each; two only if a tab closed mid-swap). */
  async function scan(onlyId?: string): Promise<Map<string, InstalledPack>> {
    const caches = store();
    const found = new Map<string, InstalledPack>();
    for (const name of await caches.keys()) {
      const parsed = parsePackCacheName(name);
      if (!parsed || (onlyId !== undefined && parsed.id !== onlyId)) continue;
      const installed = await readMarker(await caches.open(name), parsed.id, parsed.version);
      const current = found.get(parsed.id);
      if (installed && (!current || installed.installedAt > current.installedAt))
        found.set(parsed.id, installed);
    }
    return found;
  }

  async function get(id: string): Promise<InstalledPack | undefined> {
    return (await scan(id)).get(id);
  }

  async function install(
    manifestIn: PackManifest,
    opts: InstallOptions = {},
  ): Promise<InstalledPack> {
    const { signal, onProgress } = opts;
    const manifest = parsePackManifest(manifestIn);
    const total = packDownloadSize(manifest);
    const caches = store();
    const name = packCacheName(manifest.id, manifest.version);
    // Stops the other downloads in flight when one fails, as well as on the caller's abort.
    const inner = new AbortController();
    const onAbort = (): void => {
      inner.abort(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const installed = await withLock(manifest.id, signal, async () => {
        signal?.throwIfAborted();
        const existing = await get(manifest.id);
        if (existing && isUpToDate(existing, manifest)) {
          onProgress?.({ loaded: total, total });
          return existing;
        }
        if (!(await hasRoom(total)))
          throw new PackError('quota-exceeded', 'not enough storage for the pack');

        await caches.delete(name); // an interrupted earlier attempt
        const cache = await caches.open(name);
        try {
          let loaded = 0;
          onProgress?.({ loaded, total });
          const onBytes = (n: number): void => {
            loaded += n;
            onProgress?.({ loaded, total });
          };
          for (const file of manifest.files) {
            signal?.throwIfAborted();
            const blob = await downloadFile(manifest, file, inner.signal, onBytes);
            signal?.throwIfAborted();
            await cache.put(
              fileUrl(manifest, file.name),
              new Response(blob, {
                headers: {
                  'content-type': contentType(file.name),
                  'content-length': String(file.size),
                },
              }),
            );
          }
          signal?.throwIfAborted();
          const installed: InstalledPack = {
            id: manifest.id,
            version: manifest.version,
            manifest,
            size: total,
            installedAt: Date.now(),
          };
          await cache.put(
            fileUrl(manifest, MARKER),
            new Response(JSON.stringify({ manifest, installedAt: installed.installedAt }), {
              headers: { 'content-type': 'application/json' },
            }),
          );
          // Only now drop the older versions, so a failed update keeps the working one.
          for (const other of await caches.keys()) {
            const parsed = parsePackCacheName(other);
            if (parsed?.id === manifest.id && other !== name) await caches.delete(other);
          }
          return installed;
        } catch (error) {
          inner.abort();
          await caches.delete(name);
          throw error;
        }
      });
      notify();
      return installed;
    } catch (error) {
      throw toPackError(error, signal);
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    async fetchManifest(id, { signal } = {}) {
      try {
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
          throw new PackError('invalid-manifest', 'bad pack id');
        const response = await request(`${id}/manifest.json`, signal, 'no-cache');
        let json: unknown;
        try {
          json = await response.json();
        } catch (error) {
          throw new PackError('invalid-manifest', 'manifest is not JSON', { cause: error });
        }
        return parsePackManifest(json, id);
      } catch (error) {
        throw toPackError(error, signal);
      }
    },

    get,

    async list() {
      return [...(await scan()).values()].sort((a, b) => a.id.localeCompare(b.id));
    },

    install,

    async file(id, name) {
      const installed = await get(id);
      if (!installed?.manifest.files.some((f) => f.name === name))
        throw new PackError('not-installed', 'pack or file not installed');
      const cache = await store().open(packCacheName(id, installed.version));
      const response = await cache.match(fileUrl(installed, name));
      if (!response) throw new PackError('not-installed', 'pack file missing from the cache');
      return response.blob();
    },

    async verify(id) {
      const installed = await get(id);
      if (!installed) throw new PackError('not-installed', 'pack not installed');
      const cache = await store().open(packCacheName(id, installed.version));
      const failed: string[] = [];
      for (const file of installed.manifest.files) {
        const response = await cache.match(fileUrl(installed, file.name));
        const bytes = response ? await response.arrayBuffer() : undefined;
        const ok = bytes?.byteLength === file.size && (await sha256Hex(bytes)) === file.sha256;
        if (!ok) failed.push(file.name);
      }
      return { ok: failed.length === 0, failed };
    },

    async remove(id) {
      const caches = store();
      const removed = await withLock(id, undefined, async () => {
        let any = false;
        for (const name of await caches.keys())
          if (parsePackCacheName(name)?.id === id) any = (await caches.delete(name)) || any;
        return any;
      });
      notify();
      return removed;
    },

    subscribe(listener) {
      listeners.add(listener);
      if (!channel && typeof BroadcastChannel === 'function') {
        channel = new BroadcastChannel(CHANNEL);
        channel.onmessage = () => {
          notify(true);
        };
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          channel?.close();
          channel = undefined;
        }
      };
    },
  };
}
