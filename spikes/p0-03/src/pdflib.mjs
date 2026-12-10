// P0-03(b): pdf-lib fork (@cantoo/pdf-lib 2.11.1). Merge and forms round trip on corpus files.
// Outputs are checked with qpdf --check (P0-12 WASM build) and reopened in PDFium (and pdf-lib).
// Writes results/pdflib.json.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFRadioGroup,
  PDFTextField,
  PDFSignature,
} from '@cantoo/pdf-lib';
import { entry } from './files.mjs';
import { REPO, corpus, loadCli, loadPdfium, median } from './node-engines.mjs';

const pdfium = await loadPdfium();
const qpdf = await loadCli('qpdf', 'qpdf.mjs');
const results = { version: '@cantoo/pdf-lib 2.11.1', merge: [], forms: [], encrypted: [] };

function qcheck(bytes) {
  qpdf.FS.writeFile('/c.pdf', bytes);
  const r = qpdf.run(['--check', '/c.pdf']);
  // rc 0 = ok, 3 = warnings; 2 = errors
  return {
    rc: r.rc,
    ok: r.rc === 0,
    warnings: r.rc === 3,
    summary: r.out
      .split('\n')
      .filter((l) => /error|warning|WARNING/i.test(l))
      .slice(0, 3),
  };
}

/** PDFium's view of a document: pages, chars, annotations, outline entries, form fields. */
function inspect(bytes, password) {
  const m = pdfium.m;
  const h = pdfium.open(bytes, password);
  if (!h.ok) return { opens: false, error: h.error };
  pdfium.initForms(h);
  let chars = 0;
  let annots = 0;
  let widgets = 0;
  let links = 0;
  const values = {};
  const nameBuf = m._malloc(2048);
  for (let i = 0; i < h.pages; i++) {
    const page = m._FPDF_LoadPage(h.doc, i);
    const tp = m._FPDFText_LoadPage(page);
    chars += m._FPDFText_CountChars(tp);
    m._FPDFText_ClosePage(tp);
    const n = m._FPDFPage_GetAnnotCount(page);
    annots += n;
    for (let k = 0; k < n; k++) {
      const a = m._FPDFPage_GetAnnot(page, k);
      const sub = m._FPDFAnnot_GetSubtype(a);
      if (sub === 2) links++;
      if (sub === 20) {
        widgets++;
        const nl = m._FPDFAnnot_GetFormFieldName(h.form, a, nameBuf, 2048);
        const name = nl > 2 ? m.UTF16ToString(nameBuf, nl - 2) : '';
        const vl = m._FPDFAnnot_GetFormFieldValue(h.form, a, nameBuf, 2048);
        const value = vl > 2 ? m.UTF16ToString(nameBuf, vl - 2) : '';
        if (name) values[name] = value;
      }
      m._FPDFPage_CloseAnnot(a);
    }
    m._FPDF_ClosePage(page);
  }
  // Outline: count top-level and children (depth 2 is enough for the corpus).
  let outline = 0;
  for (
    let b = m._FPDFBookmark_GetFirstChild(h.doc, 0);
    b;
    b = m._FPDFBookmark_GetNextSibling(h.doc, b)
  ) {
    outline++;
    for (
      let c = m._FPDFBookmark_GetFirstChild(h.doc, b);
      c;
      c = m._FPDFBookmark_GetNextSibling(h.doc, c)
    )
      outline++;
  }
  m._free(nameBuf);
  const pages = h.pages;
  pdfium.close(h);
  return { opens: true, pages, chars, annots, widgets, links, outline, values };
}

const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] ?? 0), 0);

// ---- merge ---------------------------------------------------------------------------------
const MERGES = {
  'mixed-7': [
    'text-report-en',
    'multilingual-ja',
    'multilingual-ar',
    'forms-acroform-filled',
    'structure-outline-named-dests',
    'structure-links',
    'structure-annotations',
  ],
  'large-1000+report': ['large-1000-pages', 'text-report-en'],
  'large-5x1000': [
    'large-1000-pages',
    'large-1000-pages',
    'large-1000-pages',
    'large-1000-pages',
    'large-1000-pages',
  ],
};
for (const [name, ids] of Object.entries(MERGES)) {
  const inputs = ids.map((id) => corpus(entry(id).file));
  const srcInfo = inputs.map((b) => inspect(b));
  const times = [];
  let out;
  const rssBefore = process.memoryUsage().rss;
  for (let rep = 0; rep < (name === 'large-5x1000' ? 1 : 3); rep++) {
    const t = performance.now();
    const doc = await PDFDocument.create();
    for (const b of inputs) {
      const src = await PDFDocument.load(b);
      const pages = await doc.copyPages(src, src.getPageIndices());
      for (const p of pages) doc.addPage(p);
    }
    out = await doc.save();
    times.push(performance.now() - t);
  }
  const outInfo = inspect(out);
  results.merge.push({
    name,
    inputs: ids,
    inputBytes: inputs.reduce((s, b) => s + b.length, 0),
    outputBytes: out.length,
    msMedian: median(times),
    rssGrowthMiB: Math.round((process.memoryUsage().rss - rssBefore) / 2 ** 20),
    qpdfCheck: qcheck(out),
    expected: {
      pages: sum(srcInfo, 'pages'),
      chars: sum(srcInfo, 'chars'),
      annots: sum(srcInfo, 'annots'),
      links: sum(srcInfo, 'links'),
      widgets: sum(srcInfo, 'widgets'),
      outline: sum(srcInfo, 'outline'),
    },
    got: {
      pages: outInfo.pages,
      chars: outInfo.chars,
      annots: outInfo.annots,
      links: outInfo.links,
      widgets: outInfo.widgets,
      outline: outInfo.outline,
      fieldsReadableByPdfium: Object.keys(outInfo.values).length,
    },
  });
  console.log('merge', name, JSON.stringify(results.merge.at(-1)).slice(0, 400));
}

// ---- forms round trip ----------------------------------------------------------------------
const FORM_IDS = [
  'forms-acroform-empty-with-appearances',
  'forms-acroform-filled',
  'forms-acroform-need-appearances',
  'forms-field-flags',
  'forms-hierarchical-names',
  'forms-signature-field-empty',
  'forms-xfa-hybrid',
  'forms-calculation-javascript',
];
for (const id of FORM_IDS) {
  const e = entry(id);
  const bytes = corpus(e.file);
  const row = { id };
  try {
    const t0 = performance.now();
    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();
    const fields = form.getFields();
    row.fields = fields.map((f) => `${f.constructor.name.replace('PDF', '')}:${f.getName()}`);
    row.hasXfa = form.hasXFA();
    if (row.hasXfa) form.deleteXFA();
    const want = {};
    let n = 0;
    for (const f of fields) {
      n++;
      if (f instanceof PDFTextField) {
        if (f.isReadOnly()) continue;
        const max = f.getMaxLength();
        const v = `Test ${n} éü`.slice(0, max ?? 99);
        f.setText(v);
        want[f.getName()] = v;
      } else if (f instanceof PDFCheckBox) {
        f.check();
        want[f.getName()] = 'checked';
      } else if (f instanceof PDFDropdown) {
        const o = f.getOptions();
        if (o.length) {
          f.select(o[o.length - 1]);
          want[f.getName()] = o[o.length - 1];
        }
      } else if (f instanceof PDFRadioGroup) {
        const o = f.getOptions();
        if (o.length) {
          f.select(o[o.length - 1]);
          want[f.getName()] = o[o.length - 1];
        }
      } else if (f instanceof PDFSignature) {
        row.signatureField = true;
      }
    }
    const filled = await doc.save();
    row.fillMs = performance.now() - t0;
    // Reload in pdf-lib and compare values.
    const back = (await PDFDocument.load(filled)).getForm();
    let same = 0;
    for (const [k, v] of Object.entries(want)) {
      const f = back.getField(k);
      const got =
        f instanceof PDFTextField
          ? f.getText()
          : f instanceof PDFCheckBox
            ? f.isChecked()
              ? 'checked'
              : 'off'
            : (f.getSelected?.()?.[0] ?? f.getSelected?.());
      if (got === v) same++;
      else (row.mismatchPdfLib ??= []).push(`${k}: ${JSON.stringify(got)} != ${JSON.stringify(v)}`);
    }
    row.valuesSet = Object.keys(want).length;
    row.valuesBackInPdfLib = same;
    // PDFium's view of the filled file.
    const pi = inspect(filled);
    row.pdfiumOpens = pi.opens;
    const okPdfium = ([k, v]) =>
      pi.values[k] === v || (v === 'checked' && /^(Yes|On|1|true)$/i.test(pi.values[k] ?? ''));
    row.valuesBackInPdfium = Object.entries(want).filter(okPdfium).length;
    row.mismatchPdfium = Object.entries(want)
      .filter((x) => !okPdfium(x))
      .map(([k, v]) => `${k}: ${JSON.stringify(pi.values[k])} != ${JSON.stringify(v)}`);
    row.qpdfCheckFilled = qcheck(filled);
    // Flatten and check that the values became page content.
    const flatDoc = await PDFDocument.load(filled);
    flatDoc.getForm().flatten();
    const flat = await flatDoc.save();
    const fi = inspect(flat);
    const h = pdfium.open(flat);
    let text = '';
    for (let i = 0; i < h.pages; i++) text += pdfium.text(h, i, { boxes: false }).text;
    pdfium.close(h);
    row.flattenedWidgets = fi.widgets;
    row.flattenedTextValuesVisible = Object.values(want).filter(
      (v) => v !== 'checked' && text.includes(v),
    ).length;
    row.flattenedMissing = Object.values(want).filter((v) => v !== 'checked' && !text.includes(v));
    row.flattenedTextValuesExpected = Object.values(want).filter((v) => v !== 'checked').length;
    row.qpdfCheckFlat = qcheck(flat);
  } catch (err) {
    row.error = String(err).slice(0, 300);
  }
  results.forms.push(row);
  console.log('forms', JSON.stringify(row).slice(0, 500));
}

// ---- encrypted input -----------------------------------------------------------------------
for (const id of [
  'encrypted-aes-256-user-password',
  'encrypted-rc4-128-user-password',
  'encrypted-aes-256-owner-only-restricted',
]) {
  const e = entry(id);
  const row = { id };
  try {
    const doc = await PDFDocument.load(corpus(e.file), { password: e.expect.userPassword });
    row.loads = true;
    row.pages = doc.getPageCount();
    const out = await doc.save();
    row.savedOpensInPdfium = inspect(out).opens;
    row.savedStillEncrypted = /\/Encrypt\s/.test(Buffer.from(out).toString('latin1'));
  } catch (err) {
    row.loads = false;
    row.error = String(err).slice(0, 200);
  }
  results.encrypted.push(row);
  console.log('encrypted', JSON.stringify(row));
}

writeFileSync(
  join(REPO, 'spikes/p0-03/results/pdflib.json'),
  JSON.stringify(results, null, 1) + '\n',
);
