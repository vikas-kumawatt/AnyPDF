import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAllData } from '../clear';
import { PRECACHE_PREFIX } from '../constants';
import { PackError } from './errors';
import {
  createPackManager,
  PACK_CACHE_PREFIX,
  packCacheName,
  parsePackCacheName,
  type PackProgress,
} from './manager';
import { buildPack, MemoryCacheStorage, syntheticBytes, type BuiltPack } from './testing';

const ORIGIN = 'https://anypdf.test';

interface Served {
  pack: BuiltPack;
  /** Paths requested, in order. */
  requests: string[];
  /** Replace a served path's body. */
  override: Map<string, Uint8Array<ArrayBuffer>>;
  /** Called before each response; may throw or wait. */
  before?: (path: string, init: RequestInit | undefined) => Promise<void> | void;
  responseUrl?: string;
  offline: boolean;
}

function server(packs: BuiltPack[]): Served & { fetch: typeof fetch } {
  const state: Served = {
    pack: packs[0] as BuiltPack,
    requests: [],
    override: new Map(),
    offline: false,
  };
  const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input : input.url,
    );
    if (state.offline) throw new TypeError('Failed to fetch');
    if (url.origin !== ORIGIN) throw new Error(`cross-origin request to ${url.origin}`);
    const path = url.pathname.replace(/^\/packs\//, '');
    state.requests.push(path);
    init?.signal?.throwIfAborted();
    await state.before?.(path, init);
    init?.signal?.throwIfAborted();
    for (const pack of packs) {
      if (path === `${pack.manifest.id}/manifest.json`)
        return new Response(JSON.stringify(pack.manifest), {
          headers: { 'content-type': 'application/json' },
        });
      const body = state.override.get(path) ?? pack.served.get(path);
      if (body) {
        const response = new Response(body.slice(0));
        if (state.responseUrl) Object.defineProperty(response, 'url', { value: state.responseUrl });
        return response;
      }
    }
    return new Response('not found', { status: 404 });
  };
  return Object.assign(state, { fetch: fetchFake });
}

const files = () => ({
  'LICENSE.txt': syntheticBytes(300, 7),
  'engine/payload.bin': syntheticBytes(10_000, 8),
  'engine/table.json': new TextEncoder().encode('{"synthetic":true}'),
});

function setup(version = '1.0.0', chunkSize = 4096) {
  const pack = buildPack('test-pack', version, files(), chunkSize);
  const srv = server([pack]);
  const caches = new MemoryCacheStorage();
  const manager = createPackManager({
    origin: ORIGIN,
    fetch: srv.fetch,
    caches: caches.asCacheStorage(),
    hasRoom: () => Promise.resolve(true),
  });
  return { pack, srv, caches, manager };
}

async function bytesOf(blob: Blob): Promise<number[]> {
  return [...new Uint8Array(await blob.arrayBuffer())];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pack manager', () => {
  it('installs with progress, checks every chunk and reads files back from the cache', async () => {
    const { pack, srv, caches, manager } = setup();
    expect(await manager.get('test-pack')).toBeUndefined();

    const manifest = await manager.fetchManifest('test-pack');
    const progress: PackProgress[] = [];
    const installed = await manager.install(manifest, {
      onProgress: (p) => progress.push({ ...p }),
    });

    expect(installed).toMatchObject({ id: 'test-pack', version: '1.0.0', size: 10_000 + 300 + 18 });
    expect(srv.requests).toEqual([
      'test-pack/manifest.json',
      'test-pack/1.0.0/LICENSE.txt',
      'test-pack/1.0.0/engine__payload.bin.part000',
      'test-pack/1.0.0/engine__payload.bin.part001',
      'test-pack/1.0.0/engine__payload.bin.part002',
      'test-pack/1.0.0/engine/table.json',
    ]);
    expect(progress[0]).toEqual({ loaded: 0, total: installed.size });
    expect(progress.at(-1)).toEqual({ loaded: installed.size, total: installed.size });
    for (let i = 1; i < progress.length; i++)
      expect((progress[i] as PackProgress).loaded).toBeGreaterThanOrEqual(
        (progress[i - 1] as PackProgress).loaded,
      );

    expect(await caches.keys()).toEqual(['anypdf-pack-test-pack@1.0.0']);
    const payload = await manager.file('test-pack', 'engine/payload.bin');
    expect(await bytesOf(payload)).toEqual([...(pack.files.get('engine/payload.bin') ?? [])]);
    expect((await manager.list()).map((p) => p.id)).toEqual(['test-pack']);
    expect(await manager.verify('test-pack')).toEqual({ ok: true, failed: [] });
  });

  it('works offline once installed and never touches the network to read', async () => {
    const { srv, manager } = setup();
    await manager.install(await manager.fetchManifest('test-pack'));
    srv.offline = true;
    const count = srv.requests.length;
    const table = await manager.file('test-pack', 'engine/table.json');
    expect(await table.text()).toBe('{"synthetic":true}');
    expect(table.type).toBe('application/json');
    expect((await manager.get('test-pack'))?.version).toBe('1.0.0');
    expect(srv.requests.length).toBe(count);
    await expect(manager.fetchManifest('test-pack')).rejects.toMatchObject({ code: 'network' });
  });

  it('rejects a corrupted chunk and leaves nothing behind', async () => {
    const { srv, caches, manager } = setup();
    const bad = syntheticBytes(4096, 99);
    srv.override.set('test-pack/1.0.0/engine__payload.bin.part001', bad);
    const error = await manager
      .install(await manager.fetchManifest('test-pack'))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PackError);
    expect((error as PackError).code).toBe('integrity');
    expect(await caches.keys()).toEqual([]);
    expect(await manager.get('test-pack')).toBeUndefined();
  });

  it('rejects a short or long body, and a joined file that does not match', async () => {
    const short = setup();
    short.srv.override.set('test-pack/1.0.0/LICENSE.txt', syntheticBytes(299, 7));
    await expect(short.manager.install(short.pack.manifest)).rejects.toMatchObject({
      code: 'integrity',
    });

    const long = setup();
    long.srv.override.set('test-pack/1.0.0/LICENSE.txt', syntheticBytes(301, 7));
    await expect(long.manager.install(long.pack.manifest)).rejects.toMatchObject({
      code: 'integrity',
    });

    const joined = setup();
    const manifest = structuredClone(joined.pack.manifest);
    const file = manifest.files.find((f) => f.chunks);
    if (!file) throw new Error('fixture');
    file.sha256 = '0'.repeat(64);
    await expect(joined.manager.install(manifest)).rejects.toMatchObject({ code: 'integrity' });
    expect(await joined.caches.keys()).toEqual([]);

    // A chunk whose own sha256 is wrong is caught even though the joined file would match.
    const chunk = setup();
    const m2 = structuredClone(chunk.pack.manifest);
    const part = m2.files.find((f) => f.chunks)?.chunks?.[1];
    if (!part) throw new Error('fixture');
    part.sha256 = '0'.repeat(64);
    await expect(chunk.manager.install(m2)).rejects.toMatchObject({ code: 'integrity' });
  });

  it('aborts mid-download and removes the partial cache', async () => {
    const { srv, caches, manager } = setup();
    const controller = new AbortController();
    srv.before = (path) => {
      if (path.endsWith('part001')) controller.abort();
    };
    const error = await manager
      .install(srv.pack.manifest, { signal: controller.signal })
      .catch((e: unknown) => e);
    expect((error as PackError).code).toBe('aborted');
    expect(await caches.keys()).toEqual([]);
  });

  it('refuses before downloading when there is no room', async () => {
    const { pack, srv, caches } = setup();
    const manager = createPackManager({
      origin: ORIGIN,
      fetch: srv.fetch,
      caches: caches.asCacheStorage(),
      hasRoom: () => Promise.resolve(false),
    });
    await expect(manager.install(pack.manifest)).rejects.toMatchObject({ code: 'quota-exceeded' });
    expect(srv.requests).toEqual([]);
    expect(await caches.keys()).toEqual([]);
  });

  it('updates to a new version, keeping the old one if the update fails', async () => {
    const v1 = setup('1.0.0');
    await v1.manager.install(v1.pack.manifest);
    const v2 = buildPack(
      'test-pack',
      '2.0.0',
      { ...files(), 'LICENSE.txt': syntheticBytes(300, 70) },
      4096,
    );
    const srv2 = server([v2]);
    const manager = createPackManager({
      origin: ORIGIN,
      fetch: srv2.fetch,
      caches: v1.caches.asCacheStorage(),
      hasRoom: () => Promise.resolve(true),
    });

    srv2.override.set('test-pack/2.0.0/engine/table.json', syntheticBytes(18, 1));
    await expect(manager.install(v2.manifest)).rejects.toMatchObject({ code: 'integrity' });
    expect((await manager.get('test-pack'))?.version).toBe('1.0.0');
    expect(await v1.caches.keys()).toEqual(['anypdf-pack-test-pack@1.0.0']);

    srv2.override.clear();
    await manager.install(v2.manifest);
    expect((await manager.get('test-pack'))?.version).toBe('2.0.0');
    expect(await v1.caches.keys()).toEqual(['anypdf-pack-test-pack@2.0.0']);

    // Installing the same version again downloads nothing.
    const before = srv2.requests.length;
    await manager.install(v2.manifest);
    expect(srv2.requests.length).toBe(before);
  });

  it('removes a pack and notifies subscribers', async () => {
    const { manager, caches } = setup();
    const listener = vi.fn();
    const unsubscribe = manager.subscribe(listener);
    await manager.install(await manager.fetchManifest('test-pack'));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(await manager.remove('test-pack')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    expect(await caches.keys()).toEqual([]);
    expect(await manager.remove('test-pack')).toBe(false);
    await expect(manager.file('test-pack', 'LICENSE.txt')).rejects.toMatchObject({
      code: 'not-installed',
    });
    await expect(manager.verify('test-pack')).rejects.toMatchObject({ code: 'not-installed' });
  });

  it('ignores an interrupted install (no marker) and reports tampering', async () => {
    const { pack, manager, caches } = setup();
    const partial = await caches.open(packCacheName('test-pack', '0.9.0'));
    await partial.put(`${ORIGIN}/packs/test-pack/0.9.0/LICENSE.txt`, new Response('x'));
    expect(await manager.get('test-pack')).toBeUndefined();

    await manager.install(pack.manifest);
    expect(await caches.keys()).toEqual(['anypdf-pack-test-pack@1.0.0']);
    const cache = await caches.open(packCacheName('test-pack', '1.0.0'));
    await cache.put(`${ORIGIN}/packs/test-pack/1.0.0/LICENSE.txt`, new Response('tampered'));
    expect(await manager.verify('test-pack')).toEqual({ ok: false, failed: ['LICENSE.txt'] });
    await expect(manager.file('test-pack', 'not-in-pack.bin')).rejects.toMatchObject({
      code: 'not-installed',
    });
  });

  it('stays on its own origin and packs folder', async () => {
    const { pack, srv, caches } = setup();
    expect(() => createPackManager({ origin: ORIGIN, basePath: '//evil.example/' })).toThrow(
      PackError,
    );
    expect(() => createPackManager({ origin: ORIGIN, basePath: 'packs/' })).toThrow(PackError);

    srv.responseUrl = 'https://cdn.example/packs/x';
    const manager = createPackManager({
      origin: ORIGIN,
      fetch: srv.fetch,
      caches: caches.asCacheStorage(),
      hasRoom: () => Promise.resolve(true),
    });
    await expect(manager.install(pack.manifest)).rejects.toMatchObject({ code: 'cross-origin' });

    const init: RequestInit[] = [];
    delete srv.responseUrl;
    srv.before = (_path, i) => {
      if (i) init.push(i);
    };
    await manager.install(pack.manifest);
    expect(init.every((i) => i.redirect === 'error' && i.credentials === 'same-origin')).toBe(true);
    expect(init.every((i) => i.cache === 'no-store')).toBe(true);
    await expect(manager.fetchManifest('../x')).rejects.toMatchObject({ code: 'invalid-manifest' });
  });

  it('reports a missing or invalid manifest', async () => {
    const { manager } = setup();
    await expect(manager.fetchManifest('missing')).rejects.toMatchObject({ code: 'network' });
    const srv = server([buildPack('other', '1', files(), 4096)]);
    const original = srv.fetch;
    const lying: typeof fetch = (input, init) =>
      (input as string).endsWith('/packs/test-pack/manifest.json')
        ? original(`${ORIGIN}/packs/other/manifest.json`, init)
        : original(input, init);
    const lyingManager = createPackManager({
      origin: ORIGIN,
      fetch: lying,
      caches: new MemoryCacheStorage().asCacheStorage(),
    });
    await expect(lyingManager.fetchManifest('test-pack')).rejects.toMatchObject({
      code: 'invalid-manifest',
    });
  });

  it('uses cache names that clear-all deletes by default', async () => {
    expect(PACK_CACHE_PREFIX.startsWith(PRECACHE_PREFIX)).toBe(false);
    expect(packCacheName('x', '1').startsWith(PRECACHE_PREFIX)).toBe(false);
    expect(parsePackCacheName('anypdf-pack-ocr-eng@4.1.0')).toEqual({
      id: 'ocr-eng',
      version: '4.1.0',
    });
    expect(parsePackCacheName(`${PRECACHE_PREFIX}-v1`)).toBeUndefined();

    const { pack, caches, manager } = setup();
    await manager.install(pack.manifest);
    await caches.open(`${PRECACHE_PREFIX}-v1`);
    vi.stubGlobal('caches', caches.asCacheStorage());
    const report = await clearAllData();
    expect(report.precacheKept).toEqual([`${PRECACHE_PREFIX}-v1`]);
    expect(await caches.keys()).toEqual([`${PRECACHE_PREFIX}-v1`]);
    expect(await manager.get('test-pack')).toBeUndefined();
  });
});
