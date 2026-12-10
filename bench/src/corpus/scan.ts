/**
 * Synthetic "scans": text is laid out and rasterised by headless Chromium (with the corpus fonts),
 * then degraded on a canvas (rotation, blur, lighting, noise, speckle, JPEG, binarisation). Word
 * boxes come from the DOM and are transformed with the image, so they are exact ground truth for
 * OCR alignment (PRD §7, IoU).
 */
import { fontFaceCss } from './browser.ts';
import type { BrowserLike } from './types.ts';
import type { FontKey } from './fonts.ts';

export interface ScanText {
  font: FontKey;
  lang: string;
  rtl: boolean;
  cjk: boolean;
  title?: string;
  paragraphs: string[];
  /** Optional table (rendered as a ruled HTML table after the paragraphs). */
  table?: string[][];
  columns?: 1 | 2;
  fontPx?: number;
}

export interface Degrade {
  dpi: number;
  /** Rotation in degrees (positive = clockwise). 90 and 270 swap the page dimensions. */
  angle?: number;
  blur?: number;
  /** Gaussian-like noise amplitude (0-255 scale). */
  noise?: number;
  /** Fraction of pixels flipped to black or white. */
  speckle?: number;
  /** Uneven lighting: 0-1 darkening towards one side. */
  shade?: number;
  /** Paper tint (colour output only). */
  tint?: [number, number, number];
  out: 'bits' | 'gray' | 'jpeg-gray' | 'jpeg-colour';
  quality?: number;
  threshold?: number;
  seed: number;
}

export interface ScanPage {
  kind: 'bits' | 'gray' | 'jpeg';
  w: number;
  h: number;
  data: Uint8Array;
  words: { text: string; box: [number, number, number, number] }[];
  text: string;
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Wraps every word (CJK: every character) in a span so its box can be read back. */
function words(t: string, cjk: boolean): string {
  if (cjk)
    return Array.from(t)
      .map((ch) => `<span class="w">${esc(ch)}</span>`)
      .join('');
  return t
    .split(/ +/)
    .map((w) => `<span class="w">${esc(w)}</span>`)
    .join(' ');
}

export function scanHtml(t: ScanText): string {
  const px = t.fontPx ?? 15;
  const table = t.table
    ? `<table>${t.table.map((r, i) => `<tr>${r.map((c) => `<${i ? 'td' : 'th'}>${words(c, t.cjk)}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</table>`
    : '';
  return `<!doctype html><html lang="${t.lang}" dir="${t.rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
${fontFaceCss()}
html,body{margin:0;background:#fff;}
body{width:794px;height:1123px;box-sizing:border-box;padding:72px 76px;font-family:"C-${t.font}";font-size:${String(px)}px;line-height:1.55;color:#111;font-weight:400;overflow:hidden;}
h1{font-size:${String(px * 1.6)}px;margin:0 0 18px;font-weight:700;}
p{margin:0 0 12px;}
.cols{column-count:${String(t.columns ?? 1)};column-gap:28px;}
table{border-collapse:collapse;margin-top:16px;}th,td{border:1px solid #111;padding:4px 10px;text-align:start;}
</style></head><body>${t.title ? `<h1>${words(t.title, t.cjk)}</h1>` : ''}<div class="cols">${t.paragraphs.map((p) => `<p>${words(p, t.cjk)}</p>`).join('')}</div>${table}</body></html>`;
}

const WORD_BOXES = `(scale) => [...document.querySelectorAll('span.w')].map((e) => {
  const r = e.getBoundingClientRect();
  return [e.textContent, r.left * scale, r.top * scale, r.right * scale, r.bottom * scale];
}).filter((w) => w[3] > w[1] && w[2] < 1123 * scale)`;

const DEGRADE = `async (a) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + a.png; await img.decode();
  const W0 = img.width, H0 = img.height;
  const swap = a.angle === 90 || a.angle === 270;
  const W = swap ? H0 : W0, H = swap ? W0 : H0;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.translate(W / 2, H / 2); x.rotate((a.angle || 0) * Math.PI / 180); x.translate(-W0 / 2, -H0 / 2);
  if (a.blur) x.filter = 'blur(' + a.blur + 'px)';
  x.drawImage(img, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
  const d = x.getImageData(0, 0, W, H); const p = d.data;
  let s = a.seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const colour = a.out === 'jpeg-colour';
  const gray = new Uint8Array(W * H);
  for (let i = 0, k = 0; i < p.length; i += 4, k++) {
    let v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    if (a.shade) v *= 1 - a.shade * ((k % W) / W) * ((k / W) / H + 0.5);
    if (a.noise) v += (rnd() + rnd() + rnd() - 1.5) * a.noise;
    if (a.speckle && rnd() < a.speckle) v = rnd() < 0.5 ? 0 : 255;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    gray[k] = v;
    if (colour) { const t = a.tint || [250, 246, 235]; p[i] = v * t[0] / 255; p[i + 1] = v * t[1] / 255; p[i + 2] = v * t[2] / 255; }
    else { p[i] = p[i + 1] = p[i + 2] = v; }
  }
  const b64 = (u8) => { let out = ''; for (let i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(out); };
  if (a.out === 'gray') return { kind: 'gray', w: W, h: H, data: b64(gray) };
  if (a.out === 'bits') {
    const stride = Math.ceil(W / 8); const bits = new Uint8Array(stride * H);
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) if (gray[y * W + xx] >= (a.threshold || 160)) bits[y * stride + (xx >> 3)] |= 0x80 >> (xx & 7);
    return { kind: 'bits', w: W, h: H, data: b64(bits) };
  }
  x.putImageData(d, 0, 0);
  const url = c.toDataURL('image/jpeg', a.quality || 0.75);
  return { kind: 'jpeg', w: W, h: H, data: url.slice(url.indexOf(',') + 1) };
}`;

/** Maps a box through the rotation used in DEGRADE and returns its axis-aligned bounds. */
function rotateBox(
  b: [number, number, number, number],
  W0: number,
  H0: number,
  angle: number,
): [number, number, number, number] {
  const swap = angle === 90 || angle === 270;
  const W = swap ? H0 : W0;
  const H = swap ? W0 : H0;
  const t = (angle * Math.PI) / 180;
  const pts: [number, number][] = [
    [b[0], b[1]],
    [b[2], b[1]],
    [b[0], b[3]],
    [b[2], b[3]],
  ];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of pts) {
    const dx = x - W0 / 2;
    const dy = y - H0 / 2;
    xs.push(W / 2 + dx * Math.cos(t) - dy * Math.sin(t));
    ys.push(H / 2 + dx * Math.sin(t) + dy * Math.cos(t));
  }
  const r = (v: number) => Math.round(v * 10) / 10;
  return [r(Math.min(...xs)), r(Math.min(...ys)), r(Math.max(...xs)), r(Math.max(...ys))];
}

export async function renderScan(br: BrowserLike, text: ScanText, d: Degrade): Promise<ScanPage> {
  const scale = d.dpi / 96;
  const cap = await br.capture<[string, number, number, number, number][]>(
    scanHtml(text),
    794,
    1123,
    scale,
    WORD_BOXES,
  );
  const W0 = Math.round(794 * scale);
  const H0 = Math.round(1123 * scale);
  const res = await br.evaluate<{
    kind: 'bits' | 'gray' | 'jpeg';
    w: number;
    h: number;
    data: string;
  }>('<!doctype html><title>degrade</title>', DEGRADE, {
    ...d,
    png: Buffer.from(cap.png).toString('base64'),
  });
  const angle = d.angle ?? 0;
  const words = cap.data
    .filter((w) => w[0].trim())
    .map((w) => ({ text: w[0], box: rotateBox([w[1], w[2], w[3], w[4]], W0, H0, angle) }));
  const body = [text.title ?? '', ...text.paragraphs].filter(Boolean).join('\n\n');
  const table = text.table ? '\n\n' + text.table.map((r) => r.join(' ')).join('\n') : '';
  return {
    kind: res.kind,
    w: res.w,
    h: res.h,
    data: new Uint8Array(Buffer.from(res.data, 'base64')),
    words,
    text: body + table,
  };
}
