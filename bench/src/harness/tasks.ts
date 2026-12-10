/** Which files each task runs on, and how its output is scored against the truth. */
import { inflateSync } from 'node:zlib';
import type { ManifestEntry, Truth } from '../corpus/types.ts';
import {
  cellF1,
  cer,
  clamp01,
  pageCer,
  compressionRatio,
  fidelity,
  leakage,
  matchBoxes,
  readingOrder,
  wer,
} from '../metrics/index.ts';
import type { Score, TaskKind, TaskOutput } from './types.ts';

const isPdf = (e: ManifestEntry) => e.format === 'pdf';

/** Files a task runs on. */
export function selects(task: TaskKind, e: ManifestEntry, truth: Truth | undefined): boolean {
  const has = (p: string) => (e.purposes as string[]).includes(p);
  switch (task) {
    case 'open':
      return isPdf(e);
    case 'extract-text':
      return isPdf(e) && has('extract-text') && !!truth?.pages && e.expect?.opens !== false;
    case 'ocr':
      return isPdf(e) && has('ocr') && !!truth?.pages;
    case 'tables':
      return isPdf(e) && has('tables') && !!truth?.tables?.length;
    case 'pdf-to-docx':
      return isPdf(e) && has('pdf-to-docx') && !!truth?.pages;
    case 'compress':
      return isPdf(e) && has('compress');
    case 'redaction':
      return isPdf(e) && has('redaction') && !!truth?.secrets?.length;
    case 'convert-to-pdf':
      return has('office-to-pdf') || has('images-to-pdf');
  }
}

const joinPages = (p: readonly string[] | undefined) => (p ?? []).join('\n');

/** Text strings in a PDF output: raw Latin-1, raw UTF-16BE, and every stream that inflates. */
export function pdfHaystacks(bytes: Uint8Array): string[] {
  const buf = Buffer.from(bytes);
  const raw = buf.toString('latin1');
  const out = [raw, utf16be(buf)];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    try {
      const inflated = inflateSync(buf.subarray(start, end));
      out.push(inflated.toString('latin1'), utf16be(inflated));
    } catch {
      // not Flate, or not compressed
    }
    re.lastIndex = end;
  }
  return out;
}

function utf16be(b: Buffer): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2)
    s += String.fromCharCode(((b[i] ?? 0) << 8) | (b[i + 1] ?? 0));
  return s;
}

export function score(
  task: TaskKind,
  e: ManifestEntry,
  truth: Truth | undefined,
  out: TaskOutput,
  inputBytes: number,
): Score {
  switch (task) {
    case 'open': {
      if (out.kind !== 'open') return wrong(out);
      const want = e.expect?.opens ?? true;
      const pagesOk =
        !out.ok ||
        e.expect?.pages === undefined ||
        out.pages === undefined ||
        out.pages === e.expect.pages;
      const classOk = out.ok || !e.expect?.errorClass || out.errorClass === e.expect.errorClass;
      const pass = out.ok === want && pagesOk && classOk;
      return {
        score: pass ? 1 : 0,
        pass,
        metrics: { opened: out.ok ? 1 : 0 },
        ...(pagesOk ? {} : { note: `pages ${String(out.pages)} ≠ ${String(e.expect?.pages)}` }),
      };
    }
    case 'extract-text':
    case 'ocr': {
      if (out.kind !== 'text') return wrong(out);
      const ref = joinPages(truth?.pages);
      const hyp = joinPages(out.pages);
      const c = pageCer(truth?.pages ?? [], out.pages);
      const metrics: Record<string, number> = {
        cer: c,
        wer: wer(ref, hyp),
        order: readingOrder(ref, hyp),
      };
      if (task === 'ocr' && truth?.words && out.words) {
        const m = matchBoxes(truth.words.flat(), out.words.flat(), 0.5);
        metrics['iou'] = m.meanIoU;
        metrics['wordF1'] = m.f1;
      }
      return { score: clamp01(1 - c), metrics };
    }
    case 'tables': {
      if (out.kind !== 'tables') return wrong(out);
      const ref = truth?.tables ?? [];
      const f1s = ref.map((t, i) => cellF1(t.cells, out.tables[i] ?? []).f1);
      const f1 = f1s.reduce((a, b) => a + b, 0) / (f1s.length || 1);
      return {
        score: f1,
        metrics: { cellF1: f1, tablesFound: out.tables.length, tablesExpected: ref.length },
      };
    }
    case 'pdf-to-docx': {
      if (out.kind !== 'docx') return wrong(out);
      const ref = joinPages(truth?.pages);
      const text = clamp01(1 - cer(ref, out.text));
      const order = readingOrder(ref, out.text);
      const tables = truth?.tables?.length
        ? truth.tables.reduce((a, t, i) => a + cellF1(t.cells, out.tables?.[i] ?? []).f1, 0) /
          truth.tables.length
        : undefined;
      const images = truth?.images ? Math.min(1, (out.images ?? 0) / truth.images) : undefined;
      const f = fidelity({
        text,
        order,
        ...(tables !== undefined ? { tables } : {}),
        ...(images !== undefined ? { images } : {}),
      });
      return {
        score: f,
        pass: f >= 0.9,
        metrics: {
          fidelity: f,
          text,
          order,
          ...(tables !== undefined ? { tables } : {}),
          ...(images !== undefined ? { images } : {}),
        },
      };
    }
    case 'compress': {
      if (out.kind !== 'file') return wrong(out);
      const r = compressionRatio(inputBytes, out.bytes.length);
      return {
        metrics: { ratio: r.ratio, reduction: r.reduction },
        note: 'SSIM needs a renderer adapter (P0-03); ratio only.',
      };
    }
    case 'redaction': {
      if (out.kind !== 'file') return wrong(out);
      const hay = pdfHaystacks(out.bytes);
      if (out.text) hay.push(out.text);
      const leaks = leakage(truth?.secrets ?? [], hay);
      return {
        score: leaks.length ? 0 : 1,
        pass: leaks.length === 0,
        metrics: { leaks: leaks.length },
        ...(leaks.length ? { note: `leaked: ${leaks.join(', ')}` } : {}),
      };
    }
    case 'convert-to-pdf': {
      if (out.kind !== 'file') return wrong(out);
      const head = Buffer.from(out.bytes.subarray(0, 5)).toString('latin1') === '%PDF-';
      const want = e.expect?.pages;
      const pagesOk = want === undefined || out.pages === undefined || out.pages === want;
      return {
        score: head && pagesOk ? 1 : 0,
        pass: head && pagesOk,
        metrics: { pdf: head ? 1 : 0, ...(out.pages !== undefined ? { pages: out.pages } : {}) },
        note: 'Visual SSIM against a reference render comes with the renderer adapter.',
      };
    }
  }
}

function wrong(out: TaskOutput): Score {
  return { score: 0, pass: false, metrics: {}, note: `unexpected output kind ${out.kind}` };
}
