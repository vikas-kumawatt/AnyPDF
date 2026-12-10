/**
 * Personal-data check for the corpus (Development.md §1 rule 5, §8). Looks for things that should
 * never be in a synthetic corpus: e-mail addresses outside the reserved example domains, phone
 * numbers outside the fictional 555-01xx range, US SSN-like numbers, Luhn-valid card numbers,
 * IBAN-like strings, 12-digit ID groups, and health-record words.
 *
 * It scans ground truth, text-like files, every entry of ZIP-based files and every decompressed
 * PDF stream. It is a safety net, not proof: the corpus is synthetic by construction.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { unzip } from '../gen/zip.ts';
import type { ManifestEntry } from './types.ts';

const ALLOWED_EMAIL =
  /@([a-z0-9-]+\.)*(example\.(org|com|net)|[a-z0-9-]+\.(test|invalid|example))$/i;

function luhn(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** Returns findings (empty when clean). Exported for unit tests. */
export function findPersonalData(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g)) {
    if (!ALLOWED_EMAIL.test(m[0])) out.push(`e-mail address ${m[0]}`);
  }
  for (const m of text.matchAll(
    /(?<![\d-])(?:\+?\d{1,3}[ .-])?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\d-])/g,
  )) {
    if (!/555[ .-]01\d\d$/.test(m[0])) out.push(`phone-like number ${m[0]}`);
  }
  for (const m of text.matchAll(/(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g))
    out.push(`SSN-like ${m[0]}`);
  for (const m of text.matchAll(
    /(?<!\d[ -]?)(?:\d{13,19}|\d{4}([ -])\d{4}\1\d{4}\1\d{1,7})(?![ -]?\d)/g,
  )) {
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && luhn(d) && !/^(\d)\1+$/.test(d))
      out.push(`card-like ${m[0]}`);
  }
  for (const m of text.matchAll(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}\b/g))
    out.push(`IBAN-like ${m[0]}`);
  for (const m of text.matchAll(/(?<!\d ?)\d{4} \d{4} \d{4}(?! ?\d)/g))
    out.push(`12-digit ID-like ${m[0]}`);
  for (const m of text.matchAll(
    /\b(patient|diagnos[ie]s|medical record|MRN|date of birth|DOB)\b/gi,
  )) {
    out.push(`health-record word "${m[0]}"`);
  }
  return out;
}

const TEXT_FORMATS = new Set([
  'txt',
  'log',
  'csv',
  'md',
  'html',
  'json',
  'xml',
  'svg',
  'eml',
  'rtf',
  'ts',
]);
const ZIP_FORMATS = new Set(['docx', 'xlsx', 'pptx', 'epub', 'zip', 'cbz']);

/** Readable strings of a PDF: literal strings, UTF-16 hex strings and XML packets, from the file
 * and from every Flate stream it can inflate. Raw syntax (xref rows, widths, IDs) is skipped. */
function pdfStrings(b: Uint8Array): string {
  const s = Buffer.from(b).toString('latin1');
  const sources = [s];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf('endstream', start);
    if (end < 0) break;
    // Skip binary payloads (images, fonts, ICC profiles): their bytes are not text.
    const dict = s.slice(Math.max(0, s.lastIndexOf(' obj', m.index)), m.index);
    if (
      /\/(Image|FontFile|Length1|N 3|EmbeddedFile\b(?!.*\/text))/.test(dict) &&
      !/\/Subtype\s*\/text/.test(dict)
    ) {
      re.lastIndex = end;
      continue;
    }
    try {
      sources.push(
        Buffer.from(
          inflateSync(b.subarray(start, end), { maxOutputLength: 4 * 1024 * 1024 }),
        ).toString('latin1'),
      );
    } catch {
      // Not Flate, damaged on purpose, or larger than the limit: skip.
    }
    re.lastIndex = end;
  }
  const out: string[] = [];
  for (const src of sources) {
    // Literal strings that are dictionary values (Info, annotations, fields) or shown text.
    for (const lit of src.matchAll(/\/[A-Za-z]+\s*\(((?:\\.|[^\\)]){0,4000})\)/g))
      out.push(lit[1] ?? '');
    for (const lit of src.matchAll(/\(((?:\\.|[^\\)]){0,4000})\)\s*(?:Tj|'|")/g))
      out.push(lit[1] ?? '');
    for (const h of src.matchAll(/<FEFF([0-9A-Fa-f]*)>/g)) {
      const hb = Buffer.from(h[1] ?? '', 'hex');
      if (hb.length % 2 === 0) out.push(hb.swap16().toString('utf16le'));
    }
    if (src.includes('<x:xmpmeta') || src.includes('<?xml')) out.push(src.replace(/<[^>]*>/g, ' '));
  }
  return out.join('\n');
}

export function scanForPersonalData(
  entries: ManifestEntry[],
  filesDir: string,
  truthDir: string,
): string[] {
  const findings: string[] = [];
  for (const e of entries) {
    const texts: string[] = [];
    if (e.truth) {
      const t = join(truthDir, e.truth);
      // On-demand files keep their manifest entry when not built in this run (or ever): skip them.
      if (existsSync(t)) texts.push(readFileSync(t, 'utf8'));
      else if (e.storage !== 'generated')
        throw new Error(`${e.id}: truth file ${e.truth} is missing`);
    }
    const p = join(filesDir, e.file);
    if (existsSync(p)) {
      const b = readFileSync(p);
      if (TEXT_FORMATS.has(e.format)) {
        texts.push(b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8'));
      } else if (ZIP_FORMATS.has(e.format)) {
        for (const data of unzip(b).values()) texts.push(Buffer.from(data).toString('utf8'));
      } else if (e.format === 'pdf' && e.storage === 'committed') {
        texts.push(pdfStrings(b));
      }
    }
    for (const t of texts) for (const f of findPersonalData(t)) findings.push(`${e.id}: ${f}`);
  }
  return findings;
}
