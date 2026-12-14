import { describe, expect, it } from 'vitest';

import { MemoryBlobStore, openBlobStore } from './blob-store';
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
