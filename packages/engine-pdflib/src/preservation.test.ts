/**
 * P1-11: outlines, links and AcroForm fields survive assembly, on benchmark-corpus files
 * (synthetic, no personal data). Outputs are reopened with pdf-lib and, when the `qpdf` command
 * is installed (a dev tool, not the shipped WASM), checked with `qpdf --check` and read back with
 * `qpdf --json` as an independent parser.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Assembler, EngineAdapter, Loader } from '@anypdf/engine-api';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFPageLeaf, PDFRef } from '@cantoo/pdf-lib';
import { createPdfLibEngine } from '.';

const CORPUS = new URL('../../../bench/corpus/files/', import.meta.url);
const read = (file: string): Uint8Array => new Uint8Array(readFileSync(new URL(file, CORPUS)));

const OUTLINE = 'structure/outline-named-dests.pdf'; // 6 pages, 9 items, named destinations
const LINKS = 'structure/links.pdf'; // 3 pages, GoTo and URI links
const REPORT = 'text/report-en-1p.pdf';
const FILLED = 'forms/acroform-filled.pdf'; // 1 page, 11 widgets, 9 fields
const HIERARCHY = 'forms/hierarchical-names.pdf'; // 2 pages; `reference` has a widget on each
const CALC = 'forms/calculation-javascript.pdf'; // /CO calculation order
const XFA = 'forms/xfa-hybrid.pdf';
const ENCRYPTED = 'encrypted/aes-256-user-password.pdf'; // user password bench-user

const hasQpdf = spawnSync('qpdf', ['--version']).status === 0;
let scratch = '';

let engine: EngineAdapter;
let assembler: Assembler;
let loader: Loader;
beforeAll(() => {
  engine = createPdfLibEngine();
  assembler = engine.roles.assembler as Assembler;
  loader = engine.roles.loader as Loader;
  scratch = mkdtempSync(join(tmpdir(), 'anypdf-pdflib-'));
});
afterAll(async () => {
  await engine.dispose();
  rmSync(scratch, { recursive: true, force: true });
});

// ------------------------------------------------------------------ qpdf helpers

function qpdf(args: readonly string[], bytes: Uint8Array): { status: number; out: string } {
  const file = join(scratch, `${String(Math.random()).slice(2)}.pdf`);
  writeFileSync(file, bytes);
  const r = spawnSync('qpdf', [...args, file], { encoding: 'utf8', maxBuffer: 64 * 2 ** 20 });
  return { status: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}

/** `qpdf --check`: 0 is clean, 3 is warnings only. */
function expectQpdfCheck(bytes: Uint8Array): void {
  if (!hasQpdf) return;
  const { status, out } = qpdf(['--check'], bytes);
  expect(status, out).toBe(0);
}

interface QOutline {
  title: string;
  dest: unknown[] | null;
  destpageposfrom1: number | null;
  open: boolean;
  kids: QOutline[];
}
interface QField {
  fullname: string;
  value: unknown;
  pageposfrom1: number;
}
function qjson(bytes: Uint8Array): {
  outlines: QOutline[];
  acroform: { hasacroform: boolean; needappearances: boolean; fields: QField[] };
} {
  const { status, out } = qpdf(['--json=2', '--json-key=outlines', '--json-key=acroform'], bytes);
  expect(status, out).toBe(0);
  return JSON.parse(out) as ReturnType<typeof qjson>;
}

/** Outline items, depth-first: title, 1-based page, view parameters, open state, depth. */
function flatOutline(items: readonly QOutline[], depth = 0): unknown[] {
  return items.flatMap((i) => [
    [i.title, i.destpageposfrom1, i.dest?.slice(1) ?? null, i.open, depth],
    ...flatOutline(i.kids, depth + 1),
  ]);
}

// ------------------------------------------------------------------ pdf-lib helpers

async function reopen(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

/** Page objects in the file, reachable or not: orphans show that unselected pages leaked in. */
function pageObjects(doc: PDFDocument): number {
  return doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFPageLeaf).length;
}

/** For each link with a destination, the 0-based output page it goes to (-1 if not a page). */
function linkTargets(doc: PDFDocument): { page: number; target: number | null }[] {
  const pages = doc.getPages().map((p) => p.ref);
  const out: { page: number; target: number | null }[] = [];
  doc.getPages().forEach((page, index) => {
    for (const item of page.node.Annots()?.asArray() ?? []) {
      const annot = doc.context.lookup(item);
      if (!(annot instanceof PDFDict) || annot.get(PDFName.of('Subtype')) !== PDFName.of('Link'))
        continue;
      const action = annot.lookupMaybe(PDFName.of('A'), PDFDict);
      const isGoTo = action?.get(PDFName.of('S')) === PDFName.of('GoTo');
      const dest =
        annot.lookupMaybe(PDFName.of('Dest'), PDFArray) ??
        (isGoTo ? action.lookupMaybe(PDFName.of('D'), PDFArray) : undefined);
      if (dest === undefined && !isGoTo) {
        out.push({ page: index, target: null }); // URI and other actions
        continue;
      }
      const first = dest?.get(0);
      out.push({ page: index, target: first instanceof PDFRef ? pages.indexOf(first) : -1 });
    }
  });
  return out;
}

function fieldNames(doc: PDFDocument): string[] {
  return doc
    .getForm()
    .getFields()
    .map((f) => f.getName());
}

// ------------------------------------------------------------------ outlines

describe('outline preservation', () => {
  it('keeps every bookmark of each input, pointing at the right output pages', async () => {
    const out = await assembler.createFrom([
      { source: read(REPORT) },
      { source: read(OUTLINE) },
      { source: read(OUTLINE), pages: [5, 4, 3, 2, 1, 0] },
    ]);
    const doc = await reopen(out);
    expect(doc.getPageCount()).toBe(13);
    expectQpdfCheck(out);
    if (!hasQpdf) return;

    const source = flatOutline(qjson(read(OUTLINE)).outlines) as [
      string,
      number,
      unknown,
      boolean,
      number,
    ][];
    const merged = flatOutline(qjson(out).outlines);
    expect(source).toHaveLength(9);
    // The first copy: pages shifted by the one-page report.
    const first = source.map(([t, p, v, o, d]) => [t, p + 1, v, o, d]);
    // The reversed copy: source page p (1-based) is output page 7 + (6 - p) + 1.
    const second = source.map(([t, p, v, o, d]) => [t, 7 + (6 - p) + 1, v, o, d]);
    expect(merged).toEqual([...first, ...second]);
  });

  it('drops bookmarks to pages left out, keeping a parent whose children survive', async () => {
    // Page 4 (0-based 3) is the target of Chapter 2.2 only.
    const out = await assembler.createFrom([{ source: read(OUTLINE), pages: [3] }]);
    expectQpdfCheck(out);
    if (!hasQpdf) return;
    expect(flatOutline(qjson(out).outlines)).toEqual([
      ['Chapter 2 (named destination)', null, null, false, 0],
      ['Chapter 2.2', 1, ['/FitH', 700], true, 1],
    ]);
  });

  it('writes no outline when no bookmark survives', async () => {
    const out = await assembler.createFrom([{ source: read(REPORT) }]);
    const doc = await reopen(out);
    expect(doc.catalog.get(PDFName.of('Outlines'))).toBeUndefined();
  });
});

// ------------------------------------------------------------------ links and page copying

describe('links and copied objects', () => {
  it('re-points internal links at the output pages and keeps URI links', async () => {
    const sourceDoc = await reopen(read(LINKS));
    const sourceLinks = linkTargets(sourceDoc);
    expect(sourceLinks.some((l) => l.target !== null)).toBe(true);

    const out = await assembler.createFrom([{ source: read(REPORT) }, { source: read(LINKS) }]);
    expectQpdfCheck(out);
    const doc = await reopen(out);
    expect(linkTargets(doc)).toEqual(
      sourceLinks.map((l) => ({
        page: l.page + 1,
        target: l.target === null ? null : l.target + 1,
      })),
    );
  });

  it('copies only the selected pages: links to pages left out lose their destination', async () => {
    const out = await assembler.createFrom([{ source: read(LINKS), pages: [0] }]);
    expectQpdfCheck(out);
    const doc = await reopen(out);
    expect(pageObjects(doc), 'unselected pages leaked into the file').toBe(1);
    for (const link of linkTargets(doc)) expect([null, 0]).toContain(link.target);
  });

  it('a repeated page is a separate page object sharing content', async () => {
    const out = await assembler.createFrom([{ source: read(LINKS), pages: [1, 1] }]);
    expectQpdfCheck(out);
    const doc = await reopen(out);
    expect(doc.getPageCount()).toBe(2);
    expect(pageObjects(doc)).toBe(2);
    const [a, b] = doc.getPages();
    expect(a?.ref).not.toBe(b?.ref);
    expect(a?.node.get(PDFName.of('Contents'))).toEqual(b?.node.get(PDFName.of('Contents')));
  });
});

// ------------------------------------------------------------------ forms

describe('AcroForm preservation', () => {
  it('keeps fields and values across a merge, and renames clashes between inputs', async () => {
    const out = await assembler.createFrom([
      { source: read(FILLED) },
      { source: read(HIERARCHY) },
      { source: read(FILLED) },
    ]);
    expectQpdfCheck(out);
    const doc = await reopen(out);
    const names = fieldNames(doc);
    const filled = fieldNames(await reopen(read(FILLED)));
    expect(names).toEqual([
      ...filled,
      'address.street',
      'address.city',
      'reference',
      ...filled.map((n) => `${n}_2`),
    ]);
    expect(doc.getForm().getTextField('name').getText()).toBe('Sample Person A');
    expect(doc.getForm().getTextField('name_2').getText()).toBe('Sample Person A');
    if (!hasQpdf) return;
    const { acroform } = qjson(out);
    expect(acroform.hasacroform).toBe(true);
    expect(acroform.needappearances, 'NeedAppearances from hierarchical-names').toBe(true);
    const source = qjson(read(FILLED)).acroform.fields;
    const byName = (n: string) => acroform.fields.filter((f) => f.fullname === n);
    for (const f of source) {
      expect(byName(f.fullname).map((x) => x.value)).toContain(f.value);
      expect(byName(`${f.fullname}_2`).map((x) => x.value)).toContain(f.value);
    }
    // `reference` keeps both widgets, on output pages 2 and 3.
    expect(byName('reference').map((f) => f.pageposfrom1)).toEqual([2, 3]);
  });

  it('keeps only the fields on the selected pages and prunes their widgets', async () => {
    const out = await assembler.createFrom([{ source: read(HIERARCHY), pages: [1] }]);
    expectQpdfCheck(out);
    const doc = await reopen(out);
    expect(fieldNames(doc)).toEqual(['reference']);
    expect(doc.getForm().getTextField('reference').acroField.getWidgets()).toHaveLength(1);
    expect(doc.getForm().getTextField('reference').getText()).toBe('Shown on both pages');
  });

  it('a repeated page keeps its fields on the first occurrence only', async () => {
    const out = await assembler.createFrom([{ source: read(FILLED), pages: [0, 0] }]);
    expectQpdfCheck(out);
    const doc = await reopen(out);
    expect(fieldNames(doc)).toEqual(fieldNames(await reopen(read(FILLED))));
    const widgets = (i: number) =>
      (doc.getPage(i).node.Annots()?.asArray() ?? []).filter(
        (r) => doc.context.lookup(r, PDFDict).get(PDFName.of('Subtype')) === PDFName.of('Widget'),
      ).length;
    expect(widgets(0)).toBe(11);
    expect(widgets(1)).toBe(0);
  });

  it('keeps the calculation order and drops XFA', async () => {
    const out = await assembler.createFrom([{ source: read(CALC) }, { source: read(XFA) }]);
    expectQpdfCheck(out);
    const doc = await reopen(out);
    const form = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
    expect(form.lookup(PDFName.of('CO'), PDFArray).size()).toBe(1);
    expect(form.has(PDFName.of('XFA'))).toBe(false);
    expect(fieldNames(doc)).toEqual(['qty1', 'qty2', 'total', 'form1[0].name[0]']);
  });
});

// ------------------------------------------------------------------ encryption hand-off

describe('encrypted inputs', () => {
  it('writes decrypted output that qpdf can re-encrypt (the P1-12 hand-off)', async () => {
    const input = read(ENCRYPTED);
    const copy = input.slice();
    const handle = await loader.open(input, { password: 'bench-user' });
    expect(handle.encrypted, 'the loader tells the tool to re-encrypt').toBe(true);
    await loader.close(handle);

    const out = await assembler.createFrom([{ source: input, password: 'bench-user' }]);
    expect(input).toEqual(copy);
    const plain = await loader.open(out);
    expect(plain).toMatchObject({ encrypted: false, pageCount: 1 });
    await loader.close(plain);
    expectQpdfCheck(out);
    if (!hasQpdf) return;

    const encryptedOut = join(scratch, 'reencrypted.pdf');
    const inFile = join(scratch, 'plain.pdf');
    writeFileSync(inFile, out);
    const r = spawnSync('qpdf', ['--encrypt', 'u2', 'o2', '256', '--', inFile, encryptedOut]);
    expect(r.status).toBe(0);
    const again = await loader.open(new Uint8Array(readFileSync(encryptedOut)), {
      password: 'u2',
    });
    expect(again).toMatchObject({ encrypted: true, pageCount: 1 });
    await loader.close(again);
  });
});

// ------------------------------------------------------------------ progress

it('reports progress per output page', async () => {
  const seen: number[] = [];
  await assembler.createFrom([{ source: read(OUTLINE) }], {
    onProgress: ({ done, total }) => {
      expect(total).toBe(6);
      seen.push(done);
    },
  });
  expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
});
