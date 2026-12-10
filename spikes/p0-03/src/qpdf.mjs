// P0-03(c): qpdf 12.4.3 WASM (P0-12 build, single-threaded, Node 22 / V8). Check, AES-256
// encrypt, linearise, both, decrypt, and repair, on corpus files. Every output is reopened in
// PDFium. Writes results/qpdf.json.
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { join } from 'node:path';
import { MANIFEST, entry } from './files.mjs';
import { REPO, corpus, loadCli, loadPdfium, median } from './node-engines.mjs';

const pdfium = await loadPdfium();
// QPDF_DIST selects another build (e.g. the -fwasm-exceptions test build); OUT names the result file.
const QPDF_DIST = process.env.QPDF_DIST;
const OUT = process.env.OUT ?? 'qpdf.json';
let q = await loadCli('qpdf', 'qpdf.mjs', QPDF_DIST);
const results = {
  version: QPDF_DIST
    ? 'qpdf 12.4.3, P0-12 recipe + -fwasm-exceptions (test build)'
    : 'qpdf 12.4.3 (P0-12 build)',
  instantiateMs: q.instantiateMs,
  ops: [],
  decrypt: [],
  repair: [],
};

const opens = (bytes, pw) => {
  const h = pdfium.open(bytes, pw);
  if (!h.ok) return { ok: false, error: h.error };
  const r = { ok: true, pages: h.pages };
  pdfium.close(h);
  return r;
};
const run = (args) => q.run(args);
const rd = (p) => q.FS.readFile(p);

const FILES = [
  'text-report-en',
  'multilingual-ja',
  'forms-acroform-filled',
  'structure-object-streams',
  'structure-outline-named-dests',
  'large-1000-pages',
  'large-image-heavy-100mb',
];
for (const id of FILES) {
  const e = entry(id);
  const bytes = corpus(e.file);
  q.FS.writeFile('/in.pdf', bytes);
  const reps = bytes.length > 20e6 ? 1 : 3;
  const time = (args) => {
    const ts = [];
    let r;
    for (let i = 0; i < reps; i++) {
      r = run(args);
      ts.push(r.ms);
    }
    if (r.rc === -1) console.error('rc -1', args.join(' '), r.out.slice(-300));
    return { rc: r.rc, ms: median(ts), out: r.out };
  };
  const row = { id, bytes: bytes.length, pages: e.expect?.pages };
  const chk = time(['--check', '/in.pdf']);
  row.check = { rc: chk.rc, ms: chk.ms, ok: /No syntax or stream encoding errors/.test(chk.out) };
  const enc = time(['--encrypt', 'user-pw', 'owner-pw', '256', '--', '/in.pdf', '/enc.pdf']);
  const encBytes = rd('/enc.pdf');
  row.encryptAes256 = {
    rc: enc.rc,
    ms: enc.ms,
    outBytes: encBytes.length,
    aesv3: /AESv3/.test(run(['--show-encryption', '--password=user-pw', '/enc.pdf']).out),
    pdfiumWithPassword: opens(encBytes, 'user-pw'),
    pdfiumWithoutPassword: opens(encBytes),
  };
  const lin = time(['--linearize', '/in.pdf', '/lin.pdf']);
  const linBytes = rd('/lin.pdf');
  row.linearize = {
    rc: lin.rc,
    ms: lin.ms,
    outBytes: linBytes.length,
    checkLinearization: /no linearization errors/.test(
      run(['--check-linearization', '/lin.pdf']).out,
    ),
    pdfium: opens(linBytes),
  };
  const both = time([
    '--linearize',
    '--object-streams=generate',
    '--encrypt',
    'user-pw',
    'owner-pw',
    '256',
    '--',
    '/in.pdf',
    '/both.pdf',
  ]);
  const bothBytes = rd('/both.pdf');
  row.linearizeEncryptObjStreams = {
    rc: both.rc,
    ms: both.ms,
    outBytes: bothBytes.length,
    checkLinearization: /no linearization errors/.test(
      run(['--check-linearization', '--password=user-pw', '/both.pdf']).out,
    ),
    pdfiumWithPassword: opens(bothBytes, 'user-pw'),
  };
  for (const f of ['/in.pdf', '/enc.pdf', '/lin.pdf', '/both.pdf']) q.FS.unlink(f);
  results.ops.push(row);
  console.log('qpdf', id, JSON.stringify(row).slice(0, 300));
}
results.heapBytesAfterOps = q.m.HEAPU8?.length ?? null;

// Decrypt every encrypted corpus file with its password.
for (const e of MANIFEST.entries.filter((x) => x.category === 'encrypted')) {
  q.FS.writeFile('/e.pdf', corpus(e.file));
  const pw = e.expect.userPassword ?? '';
  const r = run(['--decrypt', `--password=${pw}`, '/e.pdf', '/d.pdf']);
  const row = { id: e.id, rc: r.rc, ms: r.ms };
  let d = null;
  try {
    d = rd('/d.pdf');
  } catch {
    d = null;
  }
  if ((r.rc === 0 || r.rc === 3) && d) {
    row.notEncrypted = /File is not encrypted/.test(run(['--show-encryption', '/d.pdf']).out);
    row.pdfiumOpensWithoutPassword = opens(d).ok;
    q.FS.unlink('/d.pdf');
  } else row.error = r.out.split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 160) ?? 'no output';
  results.decrypt.push(row);
}

// Repair: rewrite each damaged file and see whether PDFium then opens it with the right pages.
for (const e of MANIFEST.entries.filter((x) => x.category === 'damaged')) {
  const bytes = corpus(e.file);
  q.FS.writeFile('/x.pdf', bytes);
  const r = run(['/x.pdf', '/y.pdf']);
  const row = {
    id: e.id,
    expect: e.expect,
    rc: r.rc,
    aborted: /Aborted/.test(r.out),
    ms: r.ms,
    pdfiumBefore: opens(bytes),
  };
  try {
    const y = rd('/y.pdf');
    row.pdfiumAfter = opens(y);
    q.FS.unlink('/y.pdf');
  } catch {
    row.pdfiumAfter = { ok: false, error: 'no output' };
  }
  results.repair.push(row);
  if (row.aborted) q = await loadCli('qpdf', 'qpdf.mjs', QPDF_DIST); // an abort kills the module
}
// Merge with qpdf --pages (compare with pdf-lib copyPages in results/pdflib.json).
{
  const ids = [
    'text-report-en',
    'multilingual-ja',
    'multilingual-ar',
    'forms-acroform-filled',
    'structure-outline-named-dests',
    'structure-links',
    'structure-annotations',
  ];
  ids.forEach((id, i) => q.FS.writeFile(`/m${i}.pdf`, corpus(entry(id).file)));
  const r = run(['--empty', '--pages', ...ids.map((_, i) => `/m${i}.pdf`), '--', '/merged.pdf']);
  let out;
  try {
    out = rd('/merged.pdf');
  } catch {
    results.merge = { inputs: ids, rc: r.rc, aborted: /Aborted/.test(r.out) };
  }
  if (out) {
    const h = pdfium.open(out);
    pdfium.initForms(h);
    const m = pdfium.m;
    let outline = 0;
    for (
      let b = m._FPDFBookmark_GetFirstChild(h.doc, 0);
      b;
      b = m._FPDFBookmark_GetNextSibling(h.doc, b)
    )
      outline++;
    // Form fields still in the AcroForm: PDFium returns a name only for widgets reachable from it.
    let named = 0;
    const buf = m._malloc(1024);
    for (let i = 0; i < h.pages; i++) {
      const page = m._FPDF_LoadPage(h.doc, i);
      for (let k = 0; k < m._FPDFPage_GetAnnotCount(page); k++) {
        const a = m._FPDFPage_GetAnnot(page, k);
        if (
          m._FPDFAnnot_GetSubtype(a) === 20 &&
          m._FPDFAnnot_GetFormFieldName(h.form, a, buf, 1024) > 2
        )
          named++;
        m._FPDFPage_CloseAnnot(a);
      }
      m._FPDF_ClosePage(page);
    }
    m._free(buf);
    results.merge = {
      inputs: ids,
      rc: r.rc,
      ms: r.ms,
      outBytes: out.length,
      pages: h.pages,
      topLevelOutline: outline,
      namedWidgets: named,
      check: run(['--check', '/merged.pdf']).rc,
    };
    pdfium.close(h);
  }
  console.log('merge', JSON.stringify(results.merge));
}

writeFileSync(join(REPO, 'spikes/p0-03/results', OUT), JSON.stringify(results, null, 1) + '\n');
console.log(
  'decrypt ok',
  results.decrypt.filter((d) => d.pdfiumOpensWithoutPassword).length,
  '/',
  results.decrypt.length,
);
console.log(
  'repair',
  results.repair
    .map((r) => `${r.id}:${r.rc}:${r.pdfiumBefore.ok ? 'B' : '-'}${r.pdfiumAfter?.ok ? 'A' : '-'}`)
    .join(' '),
);
