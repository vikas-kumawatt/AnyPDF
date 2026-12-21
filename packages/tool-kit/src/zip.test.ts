import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { zipBlobs } from './zip';

describe('zipBlobs', () => {
  it('stores every entry under a unique name, byte for byte', async () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array(1000).fill(7);
    const zip = await zipBlobs([
      { name: 'x.pdf', blob: new Blob([a]) },
      { name: 'X.pdf', blob: new Blob([b]) },
      { name: 'x.pdf', blob: new Blob([]) },
    ]);
    expect(zip.type).toBe('application/zip');
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['x.pdf', 'X (2).pdf', 'x (3).pdf']);
    expect(files['x.pdf']).toEqual(a);
    expect(files['X (2).pdf']).toEqual(b);
    // Stored, not deflated: the archive is larger than its contents.
    expect(zip.size).toBeGreaterThan(1003);
  });

  it('is the same bytes for the same inputs, and stops when aborted', async () => {
    const entries = [{ name: 'a.pdf', blob: new Blob(['%PDF']) }];
    const one = new Uint8Array(await (await zipBlobs(entries)).arrayBuffer());
    const two = new Uint8Array(await (await zipBlobs(entries)).arrayBuffer());
    expect(one).toEqual(two);
    await expect(zipBlobs(entries, AbortSignal.abort())).rejects.toThrow();
  });
});
