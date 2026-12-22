import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { zipBlobs, zipInto, zipStream, type ZipReader } from './zip';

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

describe('zipInto', () => {
  /** A stored file read piece by piece, at most `step` bytes per read. */
  const reader = (bytes: Uint8Array, step: number, closed: string[], name: string): ZipReader => ({
    size: bytes.length,
    read: (into, at) => {
      const part = bytes.subarray(at, Math.min(at + step, at + into.length));
      into.set(part);
      return part.length;
    },
    close: () => closed.push(name),
  });

  it('writes the same archive as zipStream from stored files, through one reused buffer', async () => {
    const big = new Uint8Array(3 * 1024 * 1024 + 17).map((_, i) => i % 253);
    const small = new Uint8Array([1, 2, 3]);
    const closed: string[] = [];
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let at = 0;
    const size = await zipInto(
      [
        { name: 'a.pdf', open: () => Promise.resolve(reader(big, 1 << 20, closed, 'a')) },
        { name: 'A.pdf', open: () => Promise.resolve(reader(small, 2, closed, 'b')) },
        { name: 'e.pdf', open: () => Promise.resolve(reader(new Uint8Array(0), 1, closed, 'c')) },
      ],
      {
        write: (data, offset) => {
          expect(offset).toBe(at);
          parts.push(data.slice()); // copied: the buffer behind `data` is reused
          at += data.length;
          return data.length;
        },
        close: () => undefined,
      },
    );
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    expect(size).toBe(bytes.length);
    expect(closed).toEqual(['a', 'b', 'c']);
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['a.pdf', 'A (2).pdf', 'e.pdf']);
    expect(files['a.pdf']).toEqual(big);
    expect(files['A (2).pdf']).toEqual(small);
    const streamed = new Uint8Array(
      await new Response(
        zipStream([
          { name: 'a.pdf', blob: new Blob([big]) },
          { name: 'A.pdf', blob: new Blob([small]) },
          { name: 'e.pdf', blob: new Blob([]) },
        ]),
      ).arrayBuffer(),
    );
    expect(bytes).toEqual(streamed);
  });

  it('stops when aborted and closes what it opened', async () => {
    const closed: string[] = [];
    const controller = new AbortController();
    const entries = [
      {
        name: 'a.pdf',
        open: () => {
          controller.abort();
          return Promise.resolve(reader(new Uint8Array(10), 4, closed, 'a'));
        },
      },
    ];
    await expect(
      zipInto(entries, { write: (d) => d.length, close: () => undefined }, controller.signal),
    ).rejects.toThrow();
    expect(closed).toEqual(['a']);
  });
});
