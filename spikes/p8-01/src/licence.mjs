// P8-01: licence check of a built LibreOffice WASM (register F1, §3.3).
// 1. Components in the build's own LICENSE.html (license.xml filtered by BUILD_TYPE), with the
//    licence sections each one links to; flags those that link only to GPL texts.
// 2. Marker strings in soffice.wasm (and .data) for Qt, poppler, Hunspell and other GPL-relevant
//    parts. A marker hit is a lead to check by hand, not a verdict.
// Writes results/licence.json.
//
//   node spikes/p8-01/src/licence.mjs <output dir> [<LibreOffice build tree>]
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const [dir, tree] = process.argv.slice(2);
if (!dir) throw new Error('usage: licence.mjs <output dir> [<build tree>]');
const SPIKE = fileURLToPath(new URL('..', import.meta.url));

const html = readFileSync(join(dir, 'licenses', 'libreoffice-LICENSE.html'), 'utf8');
// The third-party part: <div class="X"><h2>Name</h2> ... <a href="#a__Licence">…</a> ... </div>
const components = [];
for (const m of html.matchAll(/<h2>([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2>|<h1>|$)/g)) {
  const name = m[1]
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const links = [...new Set([...m[2].matchAll(/href="#(a__[A-Za-z0-9_]+)"/g)].map((l) => l[1]))];
  // Some entries link to a GPL text but carry their other licence inline (Zstandard: "dual-licensed
  // under BSD or GPLv2", with the BSD text in the entry), so record whether one is quoted inline.
  const text = m[2].replace(/<[^>]+>/g, ' ');
  const inlineAlternative =
    /dual-licensed|BSD License|MIT license|Redistribution and use in source and binary forms/i.test(
      text,
    );
  components.push({ name, links, inlineAlternative });
}
const isGpl = (l) => /^a__GPL/.test(l);
const gplOnly = components.filter(
  (c) => c.links.length > 0 && c.links.every(isGpl) && !c.inlineAlternative,
);
const gplWithInlineAlternative = components.filter(
  (c) => c.links.length > 0 && c.links.every(isGpl) && c.inlineAlternative,
);
const gplAny = components.filter((c) => c.links.some(isGpl));

// Marker scan over printable runs (like `strings -n 6`).
const MARKERS = {
  qt: /\bQ(Application|Object|Widget|Window|GuiApplication)\b|qt_plugin|libQt5|Qt5Core/,
  poppler: /poppler/i,
  hunspell: /hunspell/i,
  hyphen: /\bhnj_hyphen|libhyphen/i,
  mythes: /mythes/i,
  culmus: /culmus/i,
  libertine: /Libertine/,
  breeze: /images_breeze|breeze_dark/i,
  elementary: /images_elementary/i,
  coinmp: /CoinMP|\bClp(Simplex)?\b/,
  lpsolve: /lp_solve/i,
};
function scan(file) {
  const buf = readFileSync(file);
  const hits = Object.fromEntries(Object.keys(MARKERS).map((k) => [k, { count: 0, samples: [] }]));
  let start = -1;
  const flush = (end) => {
    if (end - start >= 6) {
      const s = buf.toString('latin1', start, end);
      for (const [k, re] of Object.entries(MARKERS)) {
        if (re.test(s)) {
          hits[k].count++;
          if (hits[k].samples.length < 5) hits[k].samples.push(s.slice(0, 120));
        }
      }
    }
    start = -1;
  };
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b >= 0x20 && b < 0x7f) {
      if (start < 0) start = i;
    } else if (start >= 0) flush(i);
  }
  if (start >= 0) flush(buf.length);
  return hits;
}
const binaries = readdirSync(dir).filter((f) => /\.(wasm|data)$/.test(f));
const strings = Object.fromEntries(binaries.map((f) => [f, scan(join(dir, f))]));

// From the build tree, when given: the externals actually built and the configure-time switches.
let buildType = null;
let configured = null;
if (tree && existsSync(join(tree, 'config_host.mk'))) {
  const mk = readFileSync(join(tree, 'config_host.mk'), 'utf8');
  buildType = (mk.match(/^export BUILD_TYPE=(.*)$/m)?.[1] ?? '').trim().split(/\s+/).sort();
  const get = (k) => mk.match(new RegExp(`^export ${k}=(.*)$`, 'm'))?.[1]?.trim() ?? null;
  configured = Object.fromEntries(
    [
      'ENABLE_POPPLER',
      'ENABLE_QT5',
      'ENABLE_QT6',
      'USING_X11',
      'WITH_MYSPELL_DICTS',
      'WITH_FONTS',
      'WITH_THEMES',
      'ENABLE_COINMP',
      'ENABLE_LPSOLVE',
      'ENABLE_PDFIUM',
      'ENABLE_HEADLESS',
      'DISABLE_GUI',
      'OOO_VENDOR',
      'MPL_SUBSET',
    ].map((k) => [k, get(k)]),
  );
}

const out = {
  measured: new Date().toISOString(),
  label: 'Measured',
  components: components.length,
  componentNames: components.map((c) => c.name),
  gplOnly: gplOnly.map((c) => c.name),
  gplWithInlineAlternative: gplWithInlineAlternative.map((c) => c.name),
  gplAmongOptions: gplAny.map((c) => ({ name: c.name, links: c.links })),
  strings,
  buildType,
  configured,
};
writeFileSync(join(SPIKE, 'results', 'licence.json'), JSON.stringify(out, null, 1) + '\n');
console.log(
  `components ${components.length}; GPL-only ${gplOnly.length}: ${out.gplOnly.join(', ')}`,
);
for (const [f, h] of Object.entries(strings))
  console.log(
    f,
    Object.entries(h)
      .map(([k, v]) => `${k}=${v.count}`)
      .join(' '),
  );
