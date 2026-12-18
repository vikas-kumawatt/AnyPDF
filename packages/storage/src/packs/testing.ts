/**
 * Test helpers for the pack manager: an in-memory Cache Storage and a synthetic pack builder. Not
 * exported from the package; unit tests only. Every byte is synthetic.
 */
import { createHash } from 'node:crypto';
import type { PackFile, PackManifest } from './manifest';

const sha = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

function key(request: RequestInfo | URL): string {
  return typeof request === 'string'
    ? request
    : request instanceof URL
      ? request.href
      : request.url;
}

class MemoryCache {
  readonly entries = new Map<string, { body: ArrayBuffer; headers: [string, string][] }>();

  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    this.entries.set(key(request), {
      body: await response.arrayBuffer(),
      headers: [...response.headers],
    });
  }

  match(request: RequestInfo | URL): Promise<Response | undefined> {
    const entry = this.entries.get(key(request));
    return Promise.resolve(
      entry ? new Response(entry.body.slice(0), { headers: entry.headers }) : undefined,
    );
  }
}

/** Enough of `CacheStorage` for the manager: open, keys, delete. */
export class MemoryCacheStorage {
  readonly caches = new Map<string, MemoryCache>();

  open(name: string): Promise<Cache> {
    let cache = this.caches.get(name);
    if (!cache) {
      cache = new MemoryCache();
      this.caches.set(name, cache);
    }
    return Promise.resolve(cache as unknown as Cache);
  }

  keys(): Promise<string[]> {
    return Promise.resolve([...this.caches.keys()]);
  }

  delete(name: string): Promise<boolean> {
    return Promise.resolve(this.caches.delete(name));
  }

  has(name: string): Promise<boolean> {
    return Promise.resolve(this.caches.has(name));
  }

  asCacheStorage(): CacheStorage {
    return this as unknown as CacheStorage;
  }
}

/** Deterministic synthetic bytes. */
export function syntheticBytes(size: number, seed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(size));
  let x = seed >>> 0 || 1;
  for (let i = 0; i < size; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  return out;
}

export interface BuiltPack {
  manifest: PackManifest;
  /** Served path under the packs folder (`<id>/<version>/<name>`) → bytes. */
  served: Map<string, Uint8Array<ArrayBuffer>>;
  /** File name → whole bytes. */
  files: Map<string, Uint8Array<ArrayBuffer>>;
}

/** Builds a pack the way the site serves one: files over `chunkSize` only as chunks. */
export function buildPack(
  id: string,
  version: string,
  files: Record<string, Uint8Array<ArrayBuffer>>,
  chunkSize: number,
): BuiltPack {
  const served = new Map<string, Uint8Array<ArrayBuffer>>();
  const list: PackFile[] = [];
  for (const [name, data] of Object.entries(files)) {
    const file: PackFile = { name, size: data.byteLength, sha256: sha(data) };
    if (data.byteLength > chunkSize) {
      file.chunks = [];
      for (let offset = 0, i = 0; offset < data.byteLength; offset += chunkSize, i++) {
        const part = data.slice(offset, offset + chunkSize);
        const partName = `${name.replaceAll('/', '__')}.part${String(i).padStart(3, '0')}`;
        file.chunks.push({ name: partName, size: part.byteLength, sha256: sha(part) });
        served.set(`${id}/${version}/${partName}`, part);
      }
    } else {
      served.set(`${id}/${version}/${name}`, data);
    }
    list.push(file);
  }
  const manifest: PackManifest = {
    schema: 1,
    id,
    version,
    files: list,
    licences: [
      {
        name: 'Synthetic test data',
        version,
        spdx: 'Apache-2.0',
        copyright: 'AnyPDF contributors',
        sourceUrl: 'https://github.com/vikas-kumawatt/AnyPDF',
        sourceCommit: null,
        noticeFile: list[0]?.name ?? '',
        sourceOffer: false,
        modified: false,
      },
    ],
  };
  return { manifest, served, files: new Map(Object.entries(files)) };
}
