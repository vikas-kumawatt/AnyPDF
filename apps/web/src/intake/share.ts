/**
 * Files shared to the installed app (P1-16, Web Share Target, ADR-0009 §3 point 8). The OS posts
 * them to `SHARE_TARGET_ACTION`; a static host can't take a POST, so the service worker answers it:
 * it keeps the files in their own cache (`SHARE_CACHE`), one batch per share, and redirects to the
 * viewer with the batch id. The viewer takes the batch and removes it. A batch nobody takes (the tab
 * was closed) is removed by the next share after `SHARE_TTL_MS`, and by "Clear all data".
 *
 * Used by both sides, so it needs only Cache Storage, `Request` and `Response`: no DOM, no Workbox.
 * Nothing leaves the device. The file name is kept in a header of the cached entry, on the device,
 * because the cache key is a random id; it is never logged.
 */
import { SHARE_TARGET_ACTION } from '../pwa/config.ts';

/** Not a Workbox cache: the worker writes it, the page empties it. "Clear all data" removes it. */
export const SHARE_CACHE = 'anypdf-share';
/** The viewer's query parameter that names a batch. */
export const SHARE_QUERY = 'share';
/** A batch older than this is removed by the next share. */
export const SHARE_TTL_MS = 60 * 60 * 1000;

const NAME_HEADER = 'X-AnyPDF-Name';
const AT_HEADER = 'X-AnyPDF-At';
const BATCH = /^[0-9a-f-]{36}$/;
const FILES_PATH = `${SHARE_TARGET_ACTION}files/`;

/** `/share-target/files/<batch>/<n>`, on `origin`. */
function entryUrl(origin: string, batch: string, n: number): string {
  return new URL(`${FILES_PATH}${batch}/${String(n)}`, origin).href;
}

/** The batch and position of a cache entry, or undefined for anything else. */
function parseEntry(href: string): { batch: string; n: number } | undefined {
  const path = new URL(href).pathname;
  if (!path.startsWith(FILES_PATH)) return undefined;
  const [batch, n, ...rest] = path.slice(FILES_PATH.length).split('/');
  if (batch === undefined || !BATCH.test(batch) || rest.length > 0) return undefined;
  const index = Number(n);
  return Number.isInteger(index) && index >= 0 ? { batch, n: index } : undefined;
}

/** True if `value` can name a batch (a UUID): anything else in the query is ignored. */
export function isBatchId(value: string | null): value is string {
  return value !== null && BATCH.test(value);
}

/**
 * Service worker side: keeps `files` as a new batch and returns its id, or undefined when there are
 * none. Removes batches older than {@link SHARE_TTL_MS} first.
 */
export async function keepShared(
  caches: CacheStorage,
  origin: string,
  files: readonly File[],
  batch: string,
  now: number,
): Promise<string | undefined> {
  const cache = await caches.open(SHARE_CACHE);
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    const at = Number(response?.headers.get(AT_HEADER));
    if (!Number.isFinite(at) || now - at > SHARE_TTL_MS || at > now) await cache.delete(request);
  }
  if (files.length === 0) return undefined;
  await Promise.all(
    files.map((file, n) =>
      cache.put(
        entryUrl(origin, batch, n),
        // The File is the body: the bytes go from the form to the cache without a copy here.
        new Response(file, {
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            [NAME_HEADER]: encodeURIComponent(file.name),
            [AT_HEADER]: String(now),
          },
        }),
      ),
    ),
  );
  return batch;
}

/**
 * Page side: the files of a batch, in the order they were shared, removed from the cache once read.
 * Empty if the batch is gone (already taken, or cleared).
 */
export async function takeShared(caches: CacheStorage, batch: string): Promise<File[]> {
  if (!isBatchId(batch) || !(await caches.has(SHARE_CACHE))) return [];
  const cache = await caches.open(SHARE_CACHE);
  const entries = (await cache.keys())
    .map((request) => ({ request, entry: parseEntry(request.url) }))
    .filter((e) => e.entry?.batch === batch)
    .sort((a, b) => (a.entry?.n ?? 0) - (b.entry?.n ?? 0));
  const files: File[] = [];
  for (const { request } of entries) {
    const response = await cache.match(request);
    if (response === undefined) continue;
    const blob = await response.blob();
    let name: string;
    try {
      name = decodeURIComponent(response.headers.get(NAME_HEADER) ?? '');
    } catch {
      name = '';
    }
    files.push(new File([blob], name, { type: blob.type }));
  }
  await Promise.all(entries.map(({ request }) => cache.delete(request)));
  return files;
}
