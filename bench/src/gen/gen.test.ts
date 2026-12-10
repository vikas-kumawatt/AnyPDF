import { describe, expect, it } from 'vitest';
import { rc4 } from './pdf-crypt.ts';
import { PdfDoc, n, s } from './pdf.ts';
import { latin1 } from './util.ts';
import { unzip, zip } from './zip.ts';

describe('rc4', () => {
  it('matches the classic test vector', () => {
    const out = rc4(latin1('Key'), latin1('Plaintext'));
    expect(Buffer.from(out).toString('hex')).toBe('bbf316e8d940af0ad3');
  });
});

describe('zip', () => {
  it('round-trips stored and deflated entries, deterministically', () => {
    const entries = [
      { name: 'mimetype', data: 'application/epub+zip', store: true },
      { name: 'dir/ünïcode.txt', data: 'hello '.repeat(100) },
    ];
    const a = zip(entries);
    expect(Buffer.from(zip(entries)).equals(Buffer.from(a))).toBe(true);
    const m = unzip(a);
    expect(Buffer.from(m.get('mimetype') ?? []).toString()).toBe('application/epub+zip');
    expect(Buffer.from(m.get('dir/ünïcode.txt') ?? []).toString()).toBe('hello '.repeat(100));
  });
});

describe('PdfDoc', () => {
  it('writes a file whose xref offsets point at the objects', () => {
    const doc = new PdfDoc();
    const pages = doc.alloc();
    const page = doc.add({ Type: n('Page'), Parent: pages, MediaBox: [0, 0, 200, 200] });
    doc.set(pages, { Type: n('Pages'), Kids: [page], Count: 1 });
    const cat = doc.add({ Type: n('Catalog'), Pages: pages });
    const info = doc.add({ Title: s('Test') });
    const { bytes, offsets } = doc.save({ root: cat, info });
    const text = Buffer.from(bytes).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    const startxref = Number(/startxref\s+(\d+)/.exec(text)?.[1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const rows = text
      .slice(startxref)
      .split('\n')
      .slice(2)
      .filter((l) => /^\d{10} \d{5} n/.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const [i, row] of rows.entries()) {
      const off = Number(row.slice(0, 10));
      expect(off).toBe(offsets.get(i + 1));
      expect(text.slice(off).startsWith(`${String(i + 1)} 0 obj`)).toBe(true);
    }
  });
});
