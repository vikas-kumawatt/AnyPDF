import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { zipBlobs, zipStream } from './zip';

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

describe('zipStream', () => {
  const collect = async (stream: ReadableStream<Uint8Array>) =>
    new Uint8Array(await new Response(stream).arrayBuffer());

  it('streams the same entries as zipBlobs, under unique names', async () => {
    const a = new Uint8Array([1, 2, 3]);
    // Several chunks: a blob made of parts streams in more than one read.
    const big = new Blob([new Uint8Array(70_000).fill(5), new Uint8Array(70_000).fill(6)]);
    const bytes = await collect(
      zipStream([
        { name: 'x.pdf', blob: new Blob([a]) },
        { name: 'X.pdf', blob: big },
        { name: 'x.pdf', blob: new Blob([]) },
        { name: 'r\u00e9sum\u00e9.pdf', blob: new Blob(['%PDF']) },
      ]),
    );
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['x.pdf', 'X (2).pdf', 'x (3).pdf', 'r\u00e9sum\u00e9.pdf']);
    expect(files['x.pdf']).toEqual(a);
    expect(files['X (2).pdf']).toEqual(new Uint8Array(await big.arrayBuffer()));
    expect(files['x (3).pdf']).toEqual(new Uint8Array(0));
  });

  it('gives the same bytes for the same inputs, and an empty archive for none', async () => {
    const entries = [{ name: 'a.pdf', blob: new Blob(['%PDF-1.7']) }];
    expect(await collect(zipStream(entries))).toEqual(await collect(zipStream(entries)));
    expect(Object.keys(unzipSync(await collect(zipStream([]))))).toEqual([]);
  });

  it('reads nothing until asked, and fails when aborted', async () => {
    let reads = 0;
    const counted = new Blob(['%PDF']);
    const entry = {
      name: 'a.pdf',
      blob: Object.assign(counted, {
        stream: () => {
          reads++;
          return Blob.prototype.stream.call(counted);
        },
      }),
    };
    const stream = zipStream([entry]);
    expect(reads).toBe(0);
    await collect(stream);
    expect(reads).toBe(1);
    const controller = new AbortController();
    controller.abort();
    await expect(collect(zipStream([entry], controller.signal))).rejects.toThrow();
  });
});
