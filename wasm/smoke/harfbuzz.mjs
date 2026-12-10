// @ts-check
// Smoke test for HarfBuzz through its C API: version string, then shape three characters with an
// empty face (every glyph is .notdef) to exercise the buffer and shaping path without a font file.
import { check, instantiate } from './lib.mjs';

/**
 * @typedef {{
 *   UTF8ToString(ptr: number): string,
 *   stringToUTF8(s: string, ptr: number, max: number): void,
 *   lengthBytesUTF8(s: string): number,
 *   [fn: `_${string}`]: (...args: number[]) => number,
 * }} HbModule
 */
const hb = /** @type {HbModule} */ (await instantiate('harfbuzz.mjs'));
/** @param {string} name @returns {(...args: number[]) => number} */
const c = (name) => {
  const f = hb[`_${name}`];
  if (typeof f !== 'function') throw new Error(`smoke check failed: ${name} is not exported`);
  return f;
};

const version = hb.UTF8ToString(c('hb_version_string')());
check(version === '15.2.0', `version 15.2.0 (got ${version})`);

const face = c('hb_face_create')(c('hb_blob_get_empty')(), 0);
const font = c('hb_font_create')(face);
const buf = c('hb_buffer_create')();
const text = 'abc';
const size = hb.lengthBytesUTF8(text) + 1;
const ptr = c('malloc')(size);
hb.stringToUTF8(text, ptr, size);
c('hb_buffer_add_utf8')(buf, ptr, -1, 0, -1);
c('hb_buffer_guess_segment_properties')(buf);
c('hb_shape')(font, buf, 0, 0);
const count = c('hb_buffer_get_length')(buf);
check(count === 3, `3 glyphs shaped (got ${String(count)})`);
c('hb_subset_input_create_or_fail');
c('free')(ptr);
c('hb_buffer_destroy')(buf);
c('hb_font_destroy')(font);
c('hb_face_destroy')(face);
console.log('harfbuzz smoke: ok');
