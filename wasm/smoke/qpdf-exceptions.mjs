// @ts-check
// Smoke test for C++ exception handling in the qpdf module (P0-12 fix, P0-03 §4). qpdf throws for
// routine, recoverable problems; a build without -fwasm-exceptions turns every throw into an abort.
// Runs on committed synthetic files from bench/corpus (P0-07), checked by sha256 before use.
// Every qpdf call gets a fresh module instance and a copy of its arguments (callMain mutates them).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { check, load } from './lib.mjs';

const CORPUS = fileURLToPath(new URL('../../bench/corpus/', import.meta.url));
/** @type {unknown} */
const raw = JSON.parse(readFileSync(`${CORPUS}manifest.json`, 'utf8'));
const manifest = /** @type {{ entries: { id: string, file: string, sha256: string }[] }} */ (raw);

/** @param {string} id corpus entry id */
function corpus(id) {
  const e = manifest.entries.find((x) => x.id === id);
  if (e === undefined) throw new Error(`corpus entry missing: ${id}`);
  const bytes = readFileSync(`${CORPUS}files/${e.file}`);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== e.sha256) throw new Error(`corpus file changed: ${e.file}`);
  return new Uint8Array(bytes);
}

/**
 * Runs one qpdf command in a fresh module instance. An abort (no exception support) shows up as a
 * thrown RuntimeError or "Aborted" in the output; both are reported as `aborted`.
 * @param {Record<string, Uint8Array>} files written to the module's FS before the call
 * @param {readonly string[]} args
 * @param {string} [read] FS path to read back after the call
 */
async function qpdf(files, args, read) {
  const tool = await load('qpdf.mjs');
  for (const [path, data] of Object.entries(files)) tool.m.FS.writeFile(path, data);
  /** @type {number} */
  let rc;
  let aborted = false;
  try {
    rc = tool.m.callMain([...args]);
  } catch (err) {
    rc = -1;
    aborted = true;
    tool.out.push(String(err));
  }
  const out = tool.out.join('\n');
  aborted ||= /Aborted|RuntimeError/.test(out);
  /** @type {Uint8Array | null} */
  let data = null;
  if (read !== undefined && !aborted) {
    try {
      data = tool.m.FS.readFile(read);
    } catch {
      data = null;
    }
  }
  return { rc, out, aborted, data };
}

/** @param {Uint8Array} pdf */
async function pages(pdf) {
  const r = await qpdf({ '/p.pdf': pdf }, ['--show-npages', '/p.pdf']);
  check(r.rc === 0, `--show-npages exited ${String(r.rc)}: ${r.out}`);
  return Number(r.out.trim());
}

// Repair: aborted before the fix (P0-03 results/qpdf.json); qpdf recovers it with warnings (rc 3).
{
  const r = await qpdf(
    { '/in.pdf': corpus('damaged-xref-offsets-shifted') },
    ['/in.pdf', '/out.pdf'],
    '/out.pdf',
  );
  check(!r.aborted, `repair aborted: ${r.out}`);
  check(r.rc === 0 || r.rc === 3, `repair exited ${String(r.rc)}: ${r.out}`);
  check(r.data !== null, 'repair wrote an output');
  if (r.data !== null) check((await pages(r.data)) === 3, 'repaired file has 3 pages');
}

// Not a PDF: qpdf throws internally and must exit 2 with an error, not abort.
{
  const r = await qpdf({ '/in.pdf': corpus('damaged-not-a-pdf-html') }, ['/in.pdf', '/out.pdf']);
  check(!r.aborted, `not-a-PDF aborted: ${r.out}`);
  check(r.rc === 2, `not-a-PDF exited ${String(r.rc)}, expected 2`);
}

// Merge: --empty --pages always aborted before the fix.
{
  const r = await qpdf(
    { '/a.pdf': corpus('text-report-en'), '/b.pdf': corpus('forms-acroform-filled') },
    ['--empty', '--pages', '/a.pdf', '/b.pdf', '--', '/merged.pdf'],
    '/merged.pdf',
  );
  check(!r.aborted, `merge aborted: ${r.out}`);
  check(r.rc === 0, `merge exited ${String(r.rc)}: ${r.out}`);
  check(r.data !== null, 'merge wrote an output');
  if (r.data !== null) check((await pages(r.data)) === 14, 'merged file has 13 + 1 pages');
}
console.log('qpdf exceptions smoke: ok');
