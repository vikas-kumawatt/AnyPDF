/**
 * Damaged and malformed files for repair (OPT-03), robustness and fuzzing seeds. Each one starts
 * from the same valid 3-page document and breaks one thing; `expect.defect` names it.
 */
import { deflateSync } from 'node:zlib';
import { info } from '../../gen/doc.ts';
import type { Stream } from '../../gen/pdf.ts';
import { PdfDoc, Raw, flateStream, n, ref, type SaveResult } from '../../gen/pdf.ts';
import { at, concat, latin1, utf8 } from '../../gen/util.ts';
import type { Expectation, Spec } from '../types.ts';
import { gen } from './common.ts';

const G = gen('damaged.ts');
const TEXTS = [
  'Damaged file test, page one',
  'Damaged file test, page two',
  'Damaged file test, page three',
];

interface Base {
  doc: PdfDoc;
  saved: SaveResult;
  pagesNum: number;
  pageNums: number[];
  contentNums: number[];
  rootNum: number;
}

function base(
  mutate?: (doc: PdfDoc, refs: { pages: number; pageNums: number[]; font: number }) => void,
  xref: 'table' | 'stream' = 'table',
): Base {
  const doc = new PdfDoc();
  const pages = doc.alloc();
  const font = doc.add({
    Type: n('Font'),
    Subtype: n('Type1'),
    BaseFont: n('Helvetica'),
    Encoding: n('WinAnsiEncoding'),
  });
  const pageNums: number[] = [];
  const contentNums: number[] = [];
  for (const t of TEXTS) {
    const c = doc.add(
      flateStream({}, utf8(`BT /F1 20 Tf 72 760 Td (${t}) Tj ET\n0 0 1 rg 72 600 200 100 re f`)),
    );
    contentNums.push(c.num);
    pageNums.push(
      doc.add({
        Type: n('Page'),
        Parent: pages,
        MediaBox: [0, 0, 595.28, 841.89],
        Resources: { Font: { F1: font } },
        Contents: c,
      }).num,
    );
  }
  doc.set(pages, { Type: n('Pages'), Kids: pageNums.map((k) => ref(k)), Count: 3 });
  const root = doc.add({ Type: n('Catalog'), Pages: pages });
  mutate?.(doc, { pages: pages.num, pageNums, font: font.num });
  const saved = doc.save({
    root,
    info: doc.add(info('damaged base')),
    id: utf8('damaged-base-id!'),
    xref,
  });
  return { doc, saved, pagesNum: pages.num, pageNums, contentNums, rootNum: root.num };
}

const str = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const bytes = (s: string) => latin1(s);

function replaceOnce(b: Uint8Array, from: string, to: string): Uint8Array {
  const s = str(b);
  const i = s.indexOf(from);
  if (i < 0) throw new Error(`pattern not found: ${from}`);
  return bytes(s.slice(0, i) + to + s.slice(i + from.length));
}
function replaceLast(b: Uint8Array, from: string, to: string): Uint8Array {
  const s = str(b);
  const i = s.lastIndexOf(from);
  if (i < 0) throw new Error(`pattern not found: ${from}`);
  return bytes(s.slice(0, i) + to + s.slice(i + from.length));
}

interface Case {
  id: string;
  defect: string;
  description: string;
  tags: string[];
  expect: Partial<Expectation>;
  build: () => Uint8Array;
  ext?: string;
  truthPages?: string[] | null;
}

const recoverable = { opens: true, errorClass: 'damaged' as const };

function cases(): Case[] {
  return [
    {
      id: 'truncated-half',
      defect: 'truncated',
      description: 'The file is cut at 50%: no xref, no trailer, page 3 missing.',
      tags: ['truncated', 'no-xref', 'no-trailer'],
      expect: { ...recoverable },
      build: () => {
        const b = base().saved.bytes;
        return b.slice(0, Math.floor(b.length / 2));
      },
      truthPages: null,
    },
    {
      id: 'truncated-no-eof',
      defect: 'missing-eof',
      description: 'The last bytes are cut: %%EOF and part of startxref are missing.',
      tags: ['truncated', 'missing-eof'],
      expect: { ...recoverable },
      build: () => {
        const b = base().saved.bytes;
        return b.slice(0, b.length - 12);
      },
    },
    {
      id: 'bad-startxref',
      defect: 'wrong-startxref',
      description: 'startxref points 100 bytes before the real xref table.',
      tags: ['wrong-startxref'],
      expect: { ...recoverable },
      build: () => {
        const r = base().saved;
        return replaceLast(
          r.bytes,
          `startxref\n${String(r.xrefOffset)}`,
          `startxref\n${String(r.xrefOffset - 100)}`,
        );
      },
    },
    {
      id: 'xref-offsets-shifted',
      defect: 'wrong-xref-offsets',
      description:
        'Seventeen bytes of comment were inserted after the header, so every xref offset is off by 17.',
      tags: ['wrong-xref-offsets'],
      expect: { ...recoverable },
      build: () => {
        const b = base().saved.bytes;
        const s = str(b);
        const i = s.indexOf('\n', s.indexOf('\n') + 1) + 1;
        return bytes(s.slice(0, i) + '%inserted-junk--\n' + s.slice(i));
      },
    },
    {
      id: 'no-xref-table',
      defect: 'missing-xref',
      description: 'The xref table is removed; the trailer and startxref remain.',
      tags: ['missing-xref', 'needs-reconstruction'],
      expect: { ...recoverable },
      build: () => {
        const s = str(base().saved.bytes);
        const a = s.lastIndexOf('xref\n0 ');
        const t = s.lastIndexOf('trailer');
        return bytes(s.slice(0, a) + s.slice(t));
      },
    },
    {
      id: 'trailer-root-missing-object',
      defect: 'dangling-root',
      description: 'The trailer /Root points at an object that does not exist.',
      tags: ['dangling-reference', 'bad-trailer'],
      expect: { opens: false, errorClass: 'damaged' },
      build: () => {
        const r = base();
        return replaceLast(r.saved.bytes, `/Root ${String(r.rootNum)} 0 R`, '/Root 999 0 R');
      },
      truthPages: null,
    },
    {
      id: 'stream-length-wrong',
      defect: 'wrong-stream-length',
      description: "Page 2's content stream declares /Length 5 bytes longer than its data.",
      tags: ['wrong-length'],
      expect: { ...recoverable },
      build: () => {
        const r = base();
        const doc = r.doc;
        const st = doc.get(ref(at(r.contentNums, 1))) as Stream;
        st.lengthOverride = st.data.length + 5;
        return doc.save({ root: ref(r.rootNum), id: utf8('damaged-base-id!') }).bytes;
      },
    },
    {
      id: 'corrupt-flate-stream',
      defect: 'corrupt-flate',
      description:
        "Bytes in the middle of page 1's Flate content stream are overwritten; pages 2-3 are intact.",
      tags: ['corrupt-stream', 'flate-error'],
      expect: { ...recoverable },
      build: () => {
        const r = base();
        const st = r.doc.get(ref(at(r.contentNums, 0))) as Stream;
        const data = st.data.slice();
        for (let i = 4; i < Math.min(data.length - 4, 24); i++) data[i] = 0xa5;
        st.data = data;
        return r.doc.save({ root: ref(r.rootNum), id: utf8('damaged-base-id!') }).bytes;
      },
      truthPages: [TEXTS[1] ?? '', TEXTS[2] ?? ''],
    },
    {
      id: 'missing-page-object',
      defect: 'dangling-page',
      description: 'Pages /Kids lists an object number that is not in the file (Count still 3).',
      tags: ['dangling-reference', 'missing-object'],
      expect: { ...recoverable },
      build: () => {
        const r = base();
        return replaceOnce(
          r.saved.bytes,
          `${String(r.pageNums[1])} 0 R ${String(r.pageNums[2])} 0 R]`,
          `777 0 R ${String(r.pageNums[2])} 0 R]`,
        );
      },
    },
    {
      id: 'page-tree-cycle',
      defect: 'page-tree-cycle',
      description: 'A Pages node lists itself as a kid: an infinite loop for naive walkers.',
      tags: ['cycle', 'infinite-loop-risk'],
      expect: { ...recoverable },
      build: () => {
        const r = base();
        return replaceOnce(
          r.saved.bytes,
          `${String(r.pageNums[2])} 0 R]`,
          `${String(r.pageNums[2])} 0 R ${String(r.pagesNum)} 0 R]`,
        );
      },
    },
    {
      id: 'page-count-wrong',
      defect: 'wrong-count',
      description: 'The page tree /Count says 10 but there are 3 pages.',
      tags: ['wrong-count'],
      expect: { ...recoverable },
      build: () => replaceOnce(base().saved.bytes, '/Count 3', '/Count 10'),
    },
    {
      id: 'garbage-before-header',
      defect: 'leading-garbage',
      description:
        '1 KiB of junk before %PDF- (as some mail gateways produce). Offsets are relative to the file start, so they are off.',
      tags: ['leading-garbage', 'header-offset'],
      expect: { ...recoverable },
      build: () => concat([utf8('X-Junk: '.padEnd(1024, '#')), utf8('\n'), base().saved.bytes]),
    },
    {
      id: 'no-header',
      defect: 'missing-header',
      description: 'The %PDF- header line is missing; the rest is intact.',
      tags: ['missing-header'],
      expect: { ...recoverable },
      build: () => {
        const s = str(base().saved.bytes);
        return bytes(s.slice(s.indexOf('\n', s.indexOf('\n') + 1) + 1));
      },
    },
    {
      id: 'zero-pages',
      defect: 'zero-pages',
      description: 'A structurally valid PDF whose page tree is empty (Count 0).',
      tags: ['zero-pages', 'valid-syntax'],
      expect: { opens: true, pages: 0, errorClass: 'empty' },
      build: () => {
        const doc = new PdfDoc();
        const pages = doc.add({ Type: n('Pages'), Kids: [], Count: 0 });
        const root = doc.add({ Type: n('Catalog'), Pages: pages });
        return doc.save({ root, info: doc.add(info('zero pages')), id: utf8('zero-pages-id-01') })
          .bytes;
      },
      truthPages: [],
    },
    {
      id: 'empty-file',
      defect: 'empty',
      description: 'A zero-byte file with a .pdf name.',
      tags: ['empty-file'],
      expect: { opens: false, errorClass: 'not-pdf' },
      build: () => new Uint8Array(0),
      truthPages: null,
    },
    {
      id: 'not-a-pdf-html',
      defect: 'wrong-format',
      description: 'An HTML error page saved with a .pdf name (a common failed download).',
      tags: ['wrong-format', 'html'],
      expect: { opens: false, errorClass: 'not-pdf' },
      build: () =>
        utf8(
          '<!doctype html><html><head><title>404 Not Found</title></head><body><h1>Not Found</h1><p>Synthetic error page.</p></body></html>\n',
        ),
      truthPages: null,
    },
    {
      id: 'not-a-pdf-zip',
      defect: 'wrong-format',
      description: 'A ZIP archive (an office document) with a .pdf name.',
      tags: ['wrong-format', 'zip'],
      expect: { opens: false, errorClass: 'not-pdf' },
      build: () => utf8('PK\u0003\u0004 synthetic, not a real archive'),
      truthPages: null,
    },
    {
      id: 'deep-nesting',
      defect: 'deep-nesting',
      description:
        'A page dictionary holds an array nested 20,000 levels deep (parser stack exhaustion).',
      tags: ['deep-nesting', 'stack-overflow-risk', 'resource-limit'],
      expect: { ...recoverable },
      build: () =>
        base((doc, refs) => {
          const p = doc.get(ref(at(refs.pageNums, 0))) as Record<string, unknown>;
          p['PieceInfo'] = new Raw('['.repeat(20000) + ']'.repeat(20000));
        }).saved.bytes,
    },
    {
      id: 'decompression-bomb',
      defect: 'decompression-bomb',
      description:
        "Page 2's content stream inflates from about 250 KB to 256 MiB of spaces (memory and time limits).",
      tags: ['decompression-bomb', 'resource-limit', 'zip-bomb'],
      expect: { ...recoverable },
      build: () => {
        const r = base();
        const st = r.doc.get(ref(at(r.contentNums, 1))) as Stream;
        const chunk = new Uint8Array(1 << 20).fill(0x20);
        const parts = [utf8('BT /F1 20 Tf 72 760 Td (Damaged file test, page two) Tj ET\n')];
        for (let i = 0; i < 256; i++) parts.push(chunk);
        st.data = new Uint8Array(deflateSync(concat(parts), { level: 9 }));
        return r.doc.save({ root: ref(r.rootNum), id: utf8('damaged-base-id!') }).bytes;
      },
    },
    {
      id: 'duplicate-object-numbers',
      defect: 'duplicate-objects',
      description:
        'Object 1 is defined twice with different content; the xref points at the second.',
      tags: ['duplicate-objects', 'ambiguous'],
      expect: { opens: true },
      build: () => {
        const r = base();
        const s = str(r.saved.bytes);
        const i = s.indexOf('\n', s.indexOf('\n') + 1) + 1;
        return fixOffsets(s, i);
      },
    },
    {
      id: 'xref-stream-bad-w',
      defect: 'bad-xref-stream',
      description: 'A cross-reference stream whose /W array does not match its data.',
      tags: ['xref-stream', 'bad-xref-stream'],
      expect: { ...recoverable },
      build: () => replaceLast(base(undefined, 'stream').saved.bytes, '/W [1 4 2]', '/W [1 2 2]'),
    },
    {
      id: 'broken-prev-chain',
      defect: 'bad-prev',
      description: 'An incremental update whose /Prev points into the middle of an object.',
      tags: ['incremental-update', 'bad-prev'],
      expect: { ...recoverable },
      build: () => {
        const r = base();
        const doc = r.doc;
        const c = doc.add(flateStream({}, utf8('BT /F1 20 Tf 72 700 Td (Added later) Tj ET')));
        const up = doc.saveIncremental({ ...r.saved, xrefOffset: 37 }, [c.num], {
          root: ref(r.rootNum),
          id: utf8('damaged-base-id!'),
        });
        return up.bytes;
      },
    },
    {
      id: 'objects-only-no-structure',
      defect: 'no-trailer-no-xref',
      description:
        'Objects only: no xref, no trailer, no startxref. A reader must rebuild from object scan.',
      tags: ['missing-xref', 'no-trailer', 'needs-reconstruction'],
      expect: { ...recoverable },
      build: () => {
        const s = str(base().saved.bytes);
        return bytes(s.slice(0, s.lastIndexOf('xref\n0 ')));
      },
    },
  ];
}

/** Re-inserts a duplicate object and shifts every xref offset so only the duplication is wrong. */
function fixOffsets(s: string, at: number): Uint8Array {
  const dup = '1 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n';
  const out = s.slice(0, at) + dup + s.slice(at);
  const xrefAt = out.lastIndexOf('xref\n0 ');
  const head = out.slice(0, xrefAt);
  let tail = out
    .slice(xrefAt)
    .replace(
      /(\d{10}) 00000 n/g,
      (_m, off: string) => `${String(Number(off) + dup.length).padStart(10, '0')} 00000 n`,
    );
  tail = tail.replace(
    /startxref\n(\d+)/,
    (_m, off: string) => `startxref\n${String(Number(off) + dup.length)}`,
  );
  return bytes(head + tail);
}

export function damagedSpecs(): Spec[] {
  return cases().map((c) => ({
    id: `damaged-${c.id}`,
    file: `damaged/${c.id}.${c.ext ?? 'pdf'}`,
    category: 'damaged' as const,
    generator: G,
    purposes: ['open', 'repair', 'fuzz-seed'],
    tags: ['damaged', ...c.tags],
    description: c.description,
    expect: { opens: false, ...c.expect, defect: c.defect },
    build: () => {
      const b = c.build();
      const pages = c.truthPages === null ? undefined : (c.truthPages ?? TEXTS);
      return pages ? { bytes: b, truth: { pages } } : { bytes: b };
    },
  }));
}
