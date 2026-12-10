// @ts-check
/**
 * Helpers for wasm/smoke/<engine>.mjs: each smoke test loads the built module from the dist folder
 * given as argv[2] and runs it on synthetic input generated here (never real documents,
 * Development.md §1 rule 5). `pnpm wasm:build` and `pnpm wasm:fetch --smoke` run them. They live
 * outside the recipes so that changing a test doesn't change any engine's input hash.
 */
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const dist = process.argv[2] ?? '.';

/**
 * The part of an Emscripten command-line module (EM_CLI_FLAGS in env.sh) the smoke tests use.
 * @typedef {{
 *   callMain(args: string[]): number,
 *   FS: { writeFile(path: string, data: Uint8Array): void, readFile(path: string): Uint8Array },
 * }} CliModule
 * @typedef {{ m: CliModule, out: string[] }} Tool
 */

/**
 * Imports an Emscripten ES module (MODULARIZE + EXPORT_ES6) from the dist folder and instantiates it.
 * @param {string} file e.g. "qpdf.mjs"
 * @param {Record<string, unknown>} [options] Module options, e.g. print
 * @returns {Promise<unknown>}
 */
export async function instantiate(file, options = {}) {
  const imported = /** @type {unknown} */ (await import(pathToFileURL(join(dist, file)).href));
  const mod = /** @type {{ default: (o: Record<string, unknown>) => Promise<unknown> }} */ (
    imported
  );
  return mod.default(options);
}

/**
 * Instantiates a command-line module and captures what it prints.
 * @param {string} file
 * @returns {Promise<Tool>}
 */
export async function load(file) {
  /** @type {string[]} */
  const out = [];
  const m = /** @type {CliModule} */ (
    await instantiate(file, {
      print: (/** @type {string} */ s) => out.push(s),
      printErr: (/** @type {string} */ s) => out.push(s),
    })
  );
  return { m, out };
}

/**
 * Runs main() with arguments and fails with the captured output if it returns non-zero.
 * @param {Tool} tool @param {string[]} args
 */
export function run(tool, args) {
  tool.out.length = 0;
  // callMain mutates the array it is given (P0-03 §4), so it gets a copy.
  const rc = tool.m.callMain([...args]);
  if (rc !== 0) throw new Error(`${args.join(' ')} exited ${String(rc)}:\n${tool.out.join('\n')}`);
  return tool.out.join('\n');
}

/** @param {boolean} cond @param {string} msg */
export function check(cond, msg) {
  if (!cond) throw new Error(`smoke check failed: ${msg}`);
}

/**
 * A one-page PDF with a line of text, built from scratch with a correct xref table.
 * @param {string} text
 */
export function tinyPdf(text) {
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${String(i + 1)} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

/**
 * A greyscale gradient as a binary PGM (P5), with a few black squares so it isn't trivial.
 * @param {number} w @param {number} h
 */
export function pgm(w, h) {
  const header = new TextEncoder().encode(`P5\n${String(w)} ${String(h)}\n255\n`);
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const on = (x >> 3) % 2 === (y >> 3) % 2;
      px[y * w + x] = on ? (x * 7 + y * 3) % 256 : 0;
    }
  }
  const out = new Uint8Array(header.length + px.length);
  out.set(header);
  out.set(px, header.length);
  return { bytes: out, pixels: px };
}

/**
 * A bitonal PBM (P4) page with black blocks that look like text lines.
 * @param {number} w @param {number} h
 */
export function pbm(w, h) {
  const header = new TextEncoder().encode(`P4\n${String(w)} ${String(h)}\n`);
  const rowBytes = Math.ceil(w / 8);
  const bits = new Uint8Array(rowBytes * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ink = y % 40 >= 10 && y % 40 < 26 && x % 24 >= 4 && x % 24 < 18;
      const i = y * rowBytes + (x >> 3);
      if (ink) bits[i] = (bits[i] ?? 0) | (0x80 >> (x & 7));
    }
  }
  const out = new Uint8Array(header.length + bits.length);
  out.set(header);
  out.set(bits, header.length);
  return out;
}
