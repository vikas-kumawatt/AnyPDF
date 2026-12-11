// P8-01 spike page: boots soffice.js headless with the bench fonts, and exposes
// window.spike.{boot, convert} for Playwright. Test data only.
const FONTS = [
  'notosans__NotoSans[wdth,wght].ttf',
  'notosansarabic__NotoSansArabic[wdth,wght].ttf',
  'notosansdevanagari__NotoSansDevanagari[wdth,wght].ttf',
  'notosanshebrew__NotoSansHebrew[wdth,wght].ttf',
  'notosansjp__NotoSansJP[wght].ttf',
  'notosanskr__NotoSansKR[wght].ttf',
  'notosansmono__NotoSansMono[wdth,wght].ttf',
  'notosanssc__NotoSansSC[wght].ttf',
  'notoserif__NotoSerif[wdth,wght].ttf',
];

let port;
let nextId = 1;
const pending = new Map();
const log = [];

async function boot() {
  const fonts = await Promise.all(
    FONTS.map(async (f) => [
      f,
      new Uint8Array(await (await fetch('/fonts/' + encodeURIComponent(f))).arrayBuffer()),
    ]),
  );
  const t0 = performance.now();
  const marks = {};
  globalThis.Module = {
    uno_scripts: ['./lo-convert.js'],
    locateFile: (p) => '/lo/' + p,
    print: (s) => log.push(s),
    printErr: (s) => log.push(s),
    preRun: [
      () => {
        marks.preRun = performance.now() - t0;
        Module.FS_createPath('/', 'usr/share/fonts/truetype/bench', true, true);
        for (const [name, bytes] of fonts) {
          Module.FS_createDataFile(
            '/usr/share/fonts/truetype/bench',
            name,
            bytes,
            true,
            false,
            false,
          );
        }
        Module.FS_createPath('/', 'work', true, true);
      },
    ],
  };
  const Module = globalThis.Module;
  const s = document.createElement('script');
  s.src = '/lo/soffice.js';
  const loaded = new Promise((resolve, reject) => {
    s.onload = resolve;
    s.onerror = reject;
  });
  document.head.append(s);
  await loaded;
  marks.scriptLoaded = performance.now() - t0;
  port = await Module.uno_main;
  marks.unoMain = performance.now() - t0;
  await new Promise((resolve) => {
    port.onmessage = (e) => {
      if (e.data.cmd === 'ready') {
        marks.ready = performance.now() - t0;
        port.onmessage = onReply;
        resolve();
      }
    };
  });
  return { marks, crossOriginIsolated: globalThis.crossOriginIsolated };
}

function onReply(e) {
  const p = pending.get(e.data.id);
  pending.delete(e.data.id);
  p(e.data);
}

async function convert(name, url, filter = 'writer_pdf_Export') {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const id = nextId++;
  const inName = `in-${id}-${name}`;
  const t0 = performance.now();
  globalThis.Module.FS_createDataFile('/work', inName, bytes, true, true, false);
  const r = await new Promise((resolve) => {
    pending.set(id, resolve);
    port.postMessage({
      id,
      inUrl: 'file:///work/' + inName,
      outUrl: `file:///work/out-${id}.pdf`,
      filter,
    });
  });
  r.totalMs = performance.now() - t0;
  if (r.ok) {
    const up = await fetch('/upload/' + encodeURIComponent(name.replace(/\.[^.]+$/, '') + '.pdf'), {
      method: 'POST',
      body: r.pdf,
    });
    r.uploaded = up.ok;
    r.pdfBytes = r.pdf.byteLength;
    delete r.pdf;
  }
  return r;
}

window.spike = { boot, convert, log };
