// P0-03 rows 11 and 12: PDFium capabilities through its C API (Node, same WASM as the browser).
//   forms: read fields, fill a text field and toggle a checkbox through the FORM_* API (which
//          generates appearances), flatten, save, reopen and check the values became page text;
//   annotations: read subtypes, create a Square annotation, save, reopen;
//   page objects: enumerate and count by type;
//   passwords: every encrypted corpus file with the right and a wrong password;
//   security build: XFA and JavaScript (FPDF_LoadXFA, JS actions are listed but never run).
// Writes results/pdfium-capabilities.json.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MANIFEST, entry } from './files.mjs';
import { REPO, corpus, loadPdfium } from './node-engines.mjs';

const p = await loadPdfium();
const m = p.m;
const results = { forms: [], annotations: [], pageObjects: [], passwords: [], security: {} };

const wide = (s) => {
  const n = (s.length + 1) * 2;
  const ptr = m._malloc(n);
  m.stringToUTF16(s, ptr, n);
  return ptr;
};
const str16 = (fn, ...args) => {
  const len = fn(...args, 0, 0);
  if (len <= 2) return '';
  const buf = m._malloc(len);
  fn(...args, buf, len);
  const s = m.UTF16ToString(buf, len - 2);
  m._free(buf);
  return s;
};
const rect = (a) => {
  const r = m._malloc(16);
  m._FPDFAnnot_GetRect(a, r);
  const [l, t, rr, b] = m.HEAPF32.subarray(r / 4, r / 4 + 4); // FS_RECTF: left, top, right, bottom
  m._free(r);
  return { l, t, r: rr, b };
};
const pageText = (h) => {
  let s = '';
  for (let i = 0; i < h.pages; i++) s += p.text(h, i, { boxes: false }).text + '\n';
  return s;
};

// ---- forms ----------------------------------------------------------------------------------
const FIELD_TYPES = {
  1: 'pushbutton',
  2: 'checkbox',
  3: 'radiobutton',
  4: 'combobox',
  5: 'listbox',
  6: 'textfield',
  7: 'signature',
};
for (const id of [
  'forms-acroform-empty-with-appearances',
  'forms-acroform-need-appearances',
  'forms-hierarchical-names',
  'forms-field-flags',
  'forms-xfa-hybrid',
]) {
  const row = { id };
  const h = p.open(corpus(entry(id).file));
  p.initForms(h);
  const filled = {};
  let toggled = null;
  for (let i = 0; i < h.pages; i++) {
    const page = m._FPDF_LoadPage(h.doc, i);
    m._FORM_OnAfterLoadPage(page, h.form);
    const n = m._FPDFPage_GetAnnotCount(page);
    for (let k = 0; k < n; k++) {
      const a = m._FPDFPage_GetAnnot(page, k);
      if (m._FPDFAnnot_GetSubtype(a) !== 20) {
        m._FPDFPage_CloseAnnot(a);
        continue;
      }
      const name = str16(m._FPDFAnnot_GetFormFieldName, h.form, a);
      const type = FIELD_TYPES[m._FPDFAnnot_GetFormFieldType(h.form, a)] ?? 'unknown';
      (row.fields ??= []).push(`${type}:${name}`);
      const flags = m._FPDFAnnot_GetFormFieldFlags(h.form, a);
      const readOnly = (flags & 1) !== 0;
      if (type === 'textfield' && !readOnly && !(name in filled)) {
        const value = `PDFium ${Object.keys(filled).length + 1}`;
        if (m._FORM_SetFocusedAnnot(h.form, a)) {
          m._FORM_SelectAllText(h.form, page);
          const w = wide(value);
          m._FORM_ReplaceSelection(h.form, page, w);
          m._free(w);
          m._FORM_ForceToKillFocus(h.form);
          filled[name] = value;
        }
      }
      if (type === 'checkbox' && !toggled) {
        const r = rect(a);
        const x = (r.l + r.r) / 2;
        const y = (r.t + r.b) / 2;
        const before = m._FPDFAnnot_IsChecked(h.form, a);
        m._FORM_OnLButtonDown(h.form, page, 0, x, y);
        m._FORM_OnLButtonUp(h.form, page, 0, x, y);
        toggled = { name, before: !!before, after: !!m._FPDFAnnot_IsChecked(h.form, a) };
      }
      m._FPDFPage_CloseAnnot(a);
    }
    m._FORM_OnBeforeClosePage(page, h.form);
    m._FPDF_ClosePage(page);
  }
  row.filled = Object.keys(filled).length;
  row.checkbox = toggled;
  const saved = p.save(h);
  p.close(h);
  // Reopen: values read back through the form API.
  const h2 = p.open(saved);
  p.initForms(h2);
  let back = 0;
  for (let i = 0; i < h2.pages; i++) {
    const page = m._FPDF_LoadPage(h2.doc, i);
    for (let k = 0; k < m._FPDFPage_GetAnnotCount(page); k++) {
      const a = m._FPDFPage_GetAnnot(page, k);
      if (m._FPDFAnnot_GetSubtype(a) === 20) {
        const name = str16(m._FPDFAnnot_GetFormFieldName, h2.form, a);
        if (
          filled[name] !== undefined &&
          str16(m._FPDFAnnot_GetFormFieldValue, h2.form, a) === filled[name]
        )
          back++;
      }
      m._FPDFPage_CloseAnnot(a);
    }
    // Flatten (FLAT_NORMALDISPLAY = 0); FLATTEN_SUCCESS = 1, FLATTEN_NOTHINGTODO = 2.
    (row.flattenResult ??= []).push(m._FPDFPage_Flatten(page, 0));
    m._FPDF_ClosePage(page);
  }
  row.valuesBackAfterSave = back;
  const flat = p.save(h2);
  p.close(h2);
  const h3 = p.open(flat);
  let widgets = 0;
  for (let i = 0; i < h3.pages; i++) {
    const page = m._FPDF_LoadPage(h3.doc, i);
    for (let k = 0; k < m._FPDFPage_GetAnnotCount(page); k++) {
      const a = m._FPDFPage_GetAnnot(page, k);
      if (m._FPDFAnnot_GetSubtype(a) === 20) widgets++;
      m._FPDFPage_CloseAnnot(a);
    }
    m._FPDF_ClosePage(page);
  }
  const text = pageText(h3);
  p.close(h3);
  row.widgetsAfterFlatten = widgets;
  row.valuesInPageTextAfterFlatten = Object.values(filled).filter((v) => text.includes(v)).length;
  results.forms.push(row);
  console.log('forms', JSON.stringify(row));
}

// ---- annotations ----------------------------------------------------------------------------
for (const id of ['structure-annotations', 'structure-links', 'text-report-en']) {
  const h = p.open(corpus(entry(id).file));
  const page = m._FPDF_LoadPage(h.doc, 0);
  const subtypes = [];
  for (let k = 0; k < m._FPDFPage_GetAnnotCount(page); k++) {
    const a = m._FPDFPage_GetAnnot(page, k);
    subtypes.push(m._FPDFAnnot_GetSubtype(a));
    m._FPDFPage_CloseAnnot(a);
  }
  const a = m._FPDFPage_CreateAnnot(page, 5); // FPDF_ANNOT_SQUARE
  const r = m._malloc(16);
  m.HEAPF32.set([100, 300, 200, 200], r / 4); // left, top, right, bottom
  const setRect = m._FPDFAnnot_SetRect(a, r);
  const setColor = m._FPDFAnnot_SetColor(a, 0, 0, 0, 0, 255);
  m._free(r);
  m._FPDFPage_CloseAnnot(a);
  m._FPDF_ClosePage(page);
  const saved = p.save(h);
  p.close(h);
  const h2 = p.open(saved);
  const page2 = m._FPDF_LoadPage(h2.doc, 0);
  const after = m._FPDFPage_GetAnnotCount(page2);
  const last = m._FPDFPage_GetAnnot(page2, after - 1);
  const lastSubtype = m._FPDFAnnot_GetSubtype(last);
  m._FPDFPage_CloseAnnot(last);
  m._FPDF_ClosePage(page2);
  p.close(h2);
  results.annotations.push({
    id,
    subtypesRead: subtypes,
    created: !!a && !!setRect && !!setColor,
    countAfterSave: after,
    lastSubtypeAfterSave: lastSubtype,
  });
}

// ---- page objects ---------------------------------------------------------------------------
const OBJ = { 1: 'text', 2: 'path', 3: 'image', 4: 'shading', 5: 'form' };
for (const id of [
  'text-report-en',
  'text-vector-graphics',
  'images-soft-mask-alpha',
  'structure-optional-content',
  'large-1000-pages',
]) {
  const h = p.open(corpus(entry(id).file));
  const counts = {};
  const t0 = performance.now();
  for (let i = 0; i < Math.min(h.pages, 50); i++) {
    const page = m._FPDF_LoadPage(h.doc, i);
    const n = m._FPDFPage_CountObjects(page);
    for (let k = 0; k < n; k++) {
      const t = OBJ[m._FPDFPageObj_GetType(m._FPDFPage_GetObject(page, k))] ?? 'unknown';
      counts[t] = (counts[t] ?? 0) + 1;
    }
    m._FPDF_ClosePage(page);
  }
  results.pageObjects.push({
    id,
    pagesScanned: Math.min(h.pages, 50),
    counts,
    ms: performance.now() - t0,
  });
  p.close(h);
}

// ---- passwords ------------------------------------------------------------------------------
for (const e of MANIFEST.entries.filter((x) => x.category === 'encrypted')) {
  const b = corpus(e.file);
  const right = p.open(b, e.expect.userPassword ?? undefined);
  const wrong = p.open(b, 'not-the-password');
  const none = p.open(b);
  results.passwords.push({
    id: e.id,
    expect: e.expect.opens,
    withPassword: right.ok ? `ok (${right.pages} pages)` : right.error,
    wrongPassword: wrong.ok ? 'opened' : wrong.error,
    noPassword: none.ok ? 'opened' : none.error,
  });
  for (const h of [right, wrong, none]) if (h.ok) p.close(h);
}

// ---- security build -------------------------------------------------------------------------
{
  const h = p.open(corpus(entry('forms-xfa-hybrid').file));
  p.initForms(h);
  results.security.xfaPackets = m._FPDF_GetXFAPacketCount(h.doc);
  results.security.loadXfa = m._FPDF_LoadXFA(h.doc); // false without an XFA-enabled build
  p.close(h);
  const j = p.open(corpus(entry('structure-javascript-actions').file));
  results.security.documentJavaScriptActions = m._FPDFDoc_GetJavaScriptActionCount(j.doc);
  p.close(j);
  results.security.note =
    'No V8 strings in embedpdf.wasm (strings | grep -c "v8::" = 0). FPDF_LoadXFA is exported but returns false (no XFA engine). JavaScript actions can be listed for stripping; nothing executes them.';
}

writeFileSync(
  join(REPO, 'spikes/p0-03/results/pdfium-capabilities.json'),
  JSON.stringify(results, null, 1) + '\n',
);
console.log(
  JSON.stringify({
    annotations: results.annotations,
    pageObjects: results.pageObjects,
    security: results.security,
  }).slice(0, 2000),
);
console.log(
  results.passwords
    .map((x) => `${x.id}: ${x.withPassword} / wrong:${x.wrongPassword} / none:${x.noPassword}`)
    .join('\n'),
);
