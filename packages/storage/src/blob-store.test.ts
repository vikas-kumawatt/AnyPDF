import { afterEach, describe, expect, it, vi } from 'vitest';

import { MemoryBlobStore, openBlobStore } from './blob-store';
import { exposeBlobWriter, workerBlobWriter } from './blob-writer';
import { StorageError, toStorageError } from './errors';

describe('MemoryBlobStore', () => {
  it('writes every input kind and reads it back', async () => {
    const store = new MemoryBlobStore();
    const bytes = new TextEncoder().encode('synthetic test bytes');
    expect(await store.write('a', new Blob([bytes]))).toBe(bytes.byteLength);
    expect(await store.write('b', bytes.buffer)).toBe(bytes.byteLength);
    expect(await store.write('c', new Blob([bytes]).stream())).toBe(bytes.byteLength);
    for (const key of ['a', 'b', 'c']) {
      expect(new Uint8Array(await (await store.read(key)).arrayBuffer())).toEqual(bytes);
    }
    expect((await store.keys()).sort()).toEqual(['a', 'b', 'c']);
    await store.remove('a');
    expect(await store.has('a')).toBe(false);
    await expect(store.read('a')).rejects.toMatchObject({ code: 'not-found' });
  });

  it('rejects keys that could be paths or file names', async () => {
    const store = new MemoryBlobStore();
    await expect(store.write('../x', new Blob())).rejects.toBeInstanceOf(StorageError);
    await expect(store.write('report.pdf', new Blob())).rejects.toBeInstanceOf(StorageError);
  });
});

describe('openBlobStore', () => {
  it('falls back to memory where OPFS is missing (Node)', async () => {
    expect((await openBlobStore()).kind).toBe('memory');
  });

  it('starts no storage worker where OPFS is missing', async () => {
    let created = 0;
    const store = await openBlobStore({
      worker: () => {
        created++;
        throw new Error('not expected');
      },
    });
    expect(store.kind).toBe('memory');
    expect(created).toBe(0);
  });

  describe('where getDirectory() rejects (WebKit ephemeral sessions)', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('falls back to memory instead of throwing, with or without the storage worker', async () => {
      // WebKit 26.6 rejects with UnknownError in Playwright's default (ephemeral) context, although
      // getDirectory and createWritable exist (e2e/storage.spec.ts).
      const getDirectory = vi.fn(() =>
        Promise.reject(new DOMException('transient', 'UnknownError')),
      );
      vi.stubGlobal('navigator', { storage: { getDirectory } });
      vi.stubGlobal('FileSystemFileHandle', { prototype: { createWritable: () => undefined } });
      expect((await openBlobStore()).kind).toBe('memory');

      vi.stubGlobal('FileSystemFileHandle', { prototype: {} });
      let terminated = 0;
      const store = await openBlobStore({
        worker: () => ({
          postMessage: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          terminate: () => {
            terminated++;
          },
        }),
      });
      expect(store.kind).toBe('memory');
      expect(terminated).toBe(1);
      expect(getDirectory).toHaveBeenCalledTimes(2);
    });
  });
});

describe('workerBlobWriter', () => {
  it('sends the StorageError code back from the worker', async () => {
    const { port1, port2 } = new MessageChannel();
    exposeBlobWriter(port2);
    const write = workerBlobWriter(
      Object.assign(port1, {
        terminate: () => {
          port1.close();
        },
      }),
    );
    // Node has no OPFS, so the worker side reports `unsupported`.
    await expect(write('k', new Uint8Array(4))).rejects.toMatchObject({
      name: 'StorageError',
      code: 'unsupported',
    });
    port1.close();
    port2.close();
  });
});

describe('toStorageError', () => {
  it('maps DOMException names to codes', () => {
    expect(toStorageError(new DOMException('x', 'QuotaExceededError'), 'm').code).toBe(
      'quota-exceeded',
    );
    expect(toStorageError(new DOMException('x', 'NotFoundError'), 'm').code).toBe('not-found');
    expect(toStorageError(new DOMException('x', 'NoModificationAllowedError'), 'm').code).toBe(
      'busy',
    );
    expect(toStorageError(new Error('x'), 'm').code).toBe('unknown');
  });
});
