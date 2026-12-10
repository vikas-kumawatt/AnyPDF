// P0-03(f): jbig2enc 0.32, OpenJPEG 2.5.4 and MozJPEG 4.1.5 compiled to WASM (P0-12 builds),
// measured in Node 22 (V8, single-threaded). Test rasters are corpus scans and photos rendered by
// PDFium. Every encoded stream is wrapped in a minimal PDF image XObject and decoded by PDFium,
// so "works in a PDF" is checked, not assumed. Writes results/codecs.json.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { ssim } from '../../../bench/src/metrics/image.ts';
import { entry } from './files.mjs';
import { DIST, REPO, corpus, loadPdfium, median } from './node-engines.mjs';

const pdfium = await loadPdfium();

/**
 * A command-line module run in a fresh instance per call: getopt-style parsers keep static state
 * between callMain() calls (OpenJPEG ignored its options on the second call). Instantiation is
 * timed separately; `ms` covers callMain only. stdout is captured as bytes (jbig2enc's generic
 * mode writes the encoded stream to stdout).
 */
async function cli(engine, file) {
  const factory = (await import(pathToFileURL(join(DIST, engine, file)).href)).default;
  const instantiateMs = [];
  return {
    instantiateMs,
    async run(args, inputs = {}, outputs = []) {
      const bytes = [];
      const text = [];
      const t0 = performance.now();
      const m = await factory({
        stdout: (c) => bytes.push(c & 0xff),
        printErr: (s) => text.push(s),
      });
      instantiateMs.push(performance.now() - t0);
      for (const [p, d] of Object.entries(inputs)) m.FS.writeFile(p, d);
      const t = performance.now();
      let rc = 0;
      try {
        rc = m.callMain([...args]);
      } catch (e) {
        rc = typeof e?.status === 'number' ? e.status : -1;
        if (rc === -1) text.push(String(e));
      }
      const ms = performance.now() - t;
      const out = {};
      for (const p of outputs) {
        try {
          out[p] = m.FS.readFile(p);
        } catch {
          out[p] = null;
        }
      }
      return { rc, ms, stdout: Uint8Array.from(bytes), err: text.join('\n'), out };
    },
  };
}

// ---- rasters ---------------------------------------------------------------------------------
function raster(id, dpi, page = 0) {
  const h = pdfium.open(corpus(entry(id).file));
  const r = pdfium.render(h, page, dpi / 72);
  pdfium.close(h);
  return r;
}
const gray = (r) => {
  const g = new Uint8Array(r.w * r.h);
  for (let i = 0; i < g.length; i++)
    g[i] = Math.round(
      0.299 * r.rgba[i * 4] + 0.587 * r.rgba[i * 4 + 1] + 0.114 * r.rgba[i * 4 + 2],
    );
  return { w: r.w, h: r.h, data: g };
};
const rgb = (r) => {
  const d = new Uint8Array(r.w * r.h * 3);
  for (let i = 0; i < r.w * r.h; i++) d.set(r.rgba.subarray(i * 4, i * 4 + 3), i * 3);
  return { w: r.w, h: r.h, data: d };
};
const pnm = (img, ch) =>
  Buffer.concat([
    Buffer.from(`${ch === 1 ? 'P5' : 'P6'}\n${img.w} ${img.h}\n255\n`),
    Buffer.from(img.data),
  ]);
/** 1-bit, 1 = black, rows padded to bytes (PBM P4 and PDF /BitsPerComponent 1 layout). */
function bits(g) {
  const stride = Math.ceil(g.w / 8);
  const d = new Uint8Array(stride * g.h);
  for (let y = 0; y < g.h; y++)
    for (let x = 0; x < g.w; x++)
      if (g.data[y * g.w + x] < 128) d[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
  return { w: g.w, h: g.h, stride, data: d };
}
const pbm = (b) => Buffer.concat([Buffer.from(`P4\n${b.w} ${b.h}\n`), Buffer.from(b.data)]);
const ssimRgb = (a, b) =>
  ssim(gray({ w: a.w, h: a.h, rgba: toRgba(a) }), gray({ w: b.w, h: b.h, rgba: toRgba(b) }));
function toRgba(img) {
  const ch = img.data.length / (img.w * img.h);
  const out = new Uint8Array(img.w * img.h * 4);
  for (let i = 0; i < img.w * img.h; i++) {
    out[i * 4] = img.data[i * ch];
    out[i * 4 + 1] = img.data[i * ch + (ch === 3 ? 1 : 0)];
    out[i * 4 + 2] = img.data[i * ch + (ch === 3 ? 2 : 0)];
  }
  return out;
}

// ---- minimal PDF with one image, decoded by PDFium -------------------------------------------
function imagePdf(w, h, dict, data, globals) {
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
  );
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  objs.push([`<< /Length ${content.length} >>`, Buffer.from(content)]);
  const g = globals ? ` /DecodeParms << /JBIG2Globals 6 0 R >>` : '';
  objs.push([
    `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} ${dict}${g} /Length ${data.length} >>`,
    Buffer.from(data),
  ]);
  if (globals) objs.push([`<< /Length ${globals.length} >>`, Buffer.from(globals)]);
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets = [];
  let pos = parts[0].length;
  objs.forEach((o, i) => {
    offsets.push(pos);
    const b = Array.isArray(o)
      ? Buffer.concat([
          Buffer.from(`${i + 1} 0 obj\n${o[0]}\nstream\n`),
          o[1],
          Buffer.from('\nendstream\nendobj\n'),
        ])
      : Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`);
    parts.push(b);
    pos += b.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(xref));
  return new Uint8Array(Buffer.concat(parts));
}
function decodeViaPdfium(pdf) {
  const h = pdfium.open(pdf);
  if (!h.ok) return null;
  const r = pdfium.render(h, 0, 1);
  pdfium.close(h);
  return r.ok ? r : null;
}

const results = {
  versions: { jbig2enc: '0.32', openjpeg: '2.5.4', mozjpeg: '4.1.5' },
  instantiateMs: {},
  jbig2: [],
  jpx: [],
  jpeg: [],
  jpegtran: [],
};
const reps = 3;
const timed = async (fn) => {
  const ts = [];
  let r;
  for (let i = 0; i < reps; i++) {
    r = await fn();
    ts.push(r.ms);
  }
  return { ...r, ms: median(ts) };
};

// ---- jbig2enc -----------------------------------------------------------------------------
const jbig2 = await cli('jbig2enc', 'jbig2.mjs');
for (const [id, pages] of [
  ['scanned-en-clean-300-bw', [0]],
  ['scanned-en-two-column', [0]],
  ['scanned-en-multipage-5', [0, 1, 2, 3, 4]],
]) {
  const bitmaps = pages.map((p) => bits(gray(raster(id, 300, p))));
  const flate = bitmaps.reduce((s, b) => s + deflateSync(b.data, { level: 9 }).length, 0);
  const inputs = Object.fromEntries(bitmaps.map((b, i) => [`/p${i}.pbm`, pbm(b)]));
  // Generic region (lossless), one page at a time.
  let genericBytes = 0;
  let genericMs = 0;
  let genericExact = 0;
  for (let i = 0; i < bitmaps.length; i++) {
    const r = await timed(() =>
      jbig2.run(['-p', `/p${i}.pbm`], { [`/p${i}.pbm`]: inputs[`/p${i}.pbm`] }),
    );
    genericBytes += r.stdout.length;
    genericMs += r.ms;
    const b = bitmaps[i];
    const dec = decodeViaPdfium(
      imagePdf(
        b.w,
        b.h,
        '/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode',
        r.stdout,
      ),
    );
    if (dec) {
      let diff = 0;
      for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++)
          diff +=
            ((b.data[y * b.stride + (x >> 3)] >> (7 - (x & 7))) & 1) !==
            (dec.rgba[(y * b.w + x) * 4] < 128 ? 1 : 0)
              ? 1
              : 0;
      if (diff === 0) genericExact++;
    }
  }
  // Symbol mode (text-region coding, shared dictionary across pages).
  const pageFiles = bitmaps.map((_, i) => `/s.${String(i).padStart(4, '0')}`);
  const sym = await timed(() =>
    jbig2.run(['-s', '-p', '-b', '/s', ...bitmaps.map((_, i) => `/p${i}.pbm`)], inputs, [
      '/s.sym',
      ...pageFiles,
    ]),
  );
  const globals = sym.out['/s.sym'];
  let symBytes = globals.length;
  const symDiffPct = [];
  bitmaps.forEach((b, i) => {
    const page = sym.out[pageFiles[i]];
    symBytes += page.length;
    const dec = decodeViaPdfium(
      imagePdf(
        b.w,
        b.h,
        '/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode',
        page,
        globals,
      ),
    );
    if (!dec) return symDiffPct.push(null);
    let diff = 0;
    for (let y = 0; y < b.h; y++)
      for (let x = 0; x < b.w; x++)
        diff +=
          ((b.data[y * b.stride + (x >> 3)] >> (7 - (x & 7))) & 1) !==
          (dec.rgba[(y * b.w + x) * 4] < 128 ? 1 : 0)
            ? 1
            : 0;
    symDiffPct.push((100 * diff) / (b.w * b.h));
  });
  results.jbig2.push({
    id,
    pages: pages.length,
    size: `${bitmaps[0].w}x${bitmaps[0].h}`,
    flateBytes: flate,
    genericBytes,
    genericMsPerPage: genericMs / pages.length,
    genericPagesPixelExactInPdfium: `${genericExact}/${pages.length}`,
    symbolBytes: symBytes,
    symbolMsTotal: sym.ms,
    symbolRc: sym.rc,
    symbolPixelDiffPctInPdfium: symDiffPct,
  });
  console.log('jbig2', JSON.stringify(results.jbig2.at(-1)));
}

// ---- OpenJPEG -----------------------------------------------------------------------------
const opjc = await cli('openjpeg', 'opj_compress.mjs');
const opjd = await cli('openjpeg', 'opj_decompress.mjs');
const PHOTO = rgb(raster('images-flate-photo-rgb', 150));
const SCAN = gray(raster('scanned-en-clean-300-gray', 300));
for (const [name, img, ch] of [
  ['photo-rgb-150dpi', PHOTO, 3],
  ['scan-gray-300dpi', SCAN, 1],
]) {
  const ext = ch === 1 ? 'pgm' : 'ppm';
  const src = { [`/in.${ext}`]: pnm(img, ch) };
  const flate = deflateSync(img.data, { level: 9 }).length;
  for (const [mode, args] of [
    ['lossless', []],
    ['lossy-r20', ['-r', '20']],
    ['lossy-r60', ['-r', '60']],
  ]) {
    const enc = await timed(() =>
      opjc.run(['-i', `/in.${ext}`, '-o', '/o.jp2', ...args], src, ['/o.jp2']),
    );
    const jp2 = enc.out['/o.jp2'];
    const dec = await timed(() =>
      opjd.run(['-i', '/o.jp2', '-o', `/back.${ext}`], { '/o.jp2': jp2 }, [`/back.${ext}`]),
    );
    const back = dec.out[`/back.${ext}`];
    const px = back.subarray(back.length - img.data.length);
    let same = true;
    for (let i = 0; i < px.length && same; i++) same = px[i] === img.data[i];
    const viaPdfium = decodeViaPdfium(imagePdf(img.w, img.h, '/Filter /JPXDecode', jp2));
    results.jpx.push({
      image: name,
      mode,
      rawBytes: img.data.length,
      flateBytes: flate,
      jp2Bytes: jp2.length,
      encodeMs: enc.ms,
      decodeMs: dec.ms,
      roundTripIdentical: same,
      ssim: ssimRgb(img, { w: img.w, h: img.h, data: px }),
      pdfiumDecodes: !!viaPdfium,
      pdfiumSsimVsOpenjpeg: viaPdfium
        ? ssim(
            gray(viaPdfium),
            gray({ w: img.w, h: img.h, rgba: toRgba({ w: img.w, h: img.h, data: px }) }),
          )
        : null,
    });
    console.log('jpx', JSON.stringify(results.jpx.at(-1)));
  }
}

// ---- MozJPEG ------------------------------------------------------------------------------
const cjpeg = await cli('mozjpeg', 'cjpeg.mjs');
const jpegtran = await cli('mozjpeg', 'jpegtran.mjs');
for (const [name, img, ch] of [
  ['photo-rgb-150dpi', PHOTO, 3],
  ['scan-gray-300dpi', SCAN, 1],
]) {
  const ext = ch === 1 ? 'pgm' : 'ppm';
  const src = { [`/in.${ext}`]: pnm(img, ch) };
  for (const q of [60, 75, 85]) {
    for (const [mode, extra] of [
      ['mozjpeg', []],
      ['libjpeg-turbo (-revert)', ['-revert']],
    ]) {
      const enc = await timed(() =>
        cjpeg.run(['-quality', String(q), ...extra, '-outfile', '/o.jpg', `/in.${ext}`], src, [
          '/o.jpg',
        ]),
      );
      const jpg = enc.out['/o.jpg'];
      const dec = decodeViaPdfium(
        imagePdf(
          img.w,
          img.h,
          `/ColorSpace /${ch === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode`,
          jpg,
        ),
      );
      results.jpeg.push({
        image: name,
        quality: q,
        encoder: mode,
        bytes: jpg.length,
        encodeMs: enc.ms,
        ssimViaPdfium: dec
          ? ssim(gray(dec), gray({ w: img.w, h: img.h, rgba: toRgba(img) }))
          : null,
      });
    }
  }
}
for (const id of ['img-photo-jpeg', 'img-large-jpeg']) {
  const src = corpus(entry(id).file);
  const r = await timed(() =>
    jpegtran.run(
      ['-copy', 'none', '-optimize', '-progressive', '-outfile', '/opt.jpg', '/in.jpg'],
      { '/in.jpg': src },
      ['/opt.jpg'],
    ),
  );
  const out = r.out['/opt.jpg'];
  results.jpegtran.push({
    id,
    inBytes: src.length,
    outBytes: out.length,
    savedPct: 100 * (1 - out.length / src.length),
    ms: r.ms,
  });
}
results.instantiateMs = {
  jbig2enc: median(jbig2.instantiateMs),
  opj_compress: median(opjc.instantiateMs),
  opj_decompress: median(opjd.instantiateMs),
  cjpeg: median(cjpeg.instantiateMs),
  jpegtran: median(jpegtran.instantiateMs),
};
console.log(
  'jpeg',
  JSON.stringify(results.jpeg),
  JSON.stringify(results.jpegtran),
  JSON.stringify(results.instantiateMs),
);
writeFileSync(
  join(REPO, 'spikes/p0-03/results/codecs.json'),
  JSON.stringify(results, null, 1) + '\n',
);
void dirname;
