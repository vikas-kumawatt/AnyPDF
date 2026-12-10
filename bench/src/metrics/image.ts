/** Image metrics on 8-bit greyscale rasters: SSIM and pixel difference. */
export interface Gray {
  w: number;
  h: number;
  data: Uint8Array;
}

/** RGBA or RGB to greyscale (ITU-R BT.601 luma). */
export function toGray(w: number, h: number, data: Uint8Array, channels: 1 | 3 | 4): Gray {
  if (channels === 1) return { w, h, data };
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * channels] ?? 0;
    const g = data[i * channels + 1] ?? 0;
    const b = data[i * channels + 2] ?? 0;
    out[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return { w, h, data: out };
}

const C1 = (0.01 * 255) ** 2;
const C2 = (0.03 * 255) ** 2;

/**
 * Mean SSIM (Wang et al. 2004) over 8×8 windows with stride 4 and uniform weights. Images must
 * have the same size. 1 means identical.
 */
export function ssim(a: Gray, b: Gray, win = 8, stride = 4): number {
  if (a.w !== b.w || a.h !== b.h) throw new Error('ssim: images differ in size');
  if (a.w < win || a.h < win) return a.data.every((v, i) => v === b.data[i]) ? 1 : 0;
  let sum = 0;
  let n = 0;
  const N = win * win;
  for (let y = 0; y + win <= a.h; y += stride) {
    for (let x = 0; x + win <= a.w; x += stride) {
      let sa = 0;
      let sb = 0;
      let saa = 0;
      let sbb = 0;
      let sab = 0;
      for (let j = 0; j < win; j++) {
        const row = (y + j) * a.w + x;
        for (let i = 0; i < win; i++) {
          const va = a.data[row + i] ?? 0;
          const vb = b.data[row + i] ?? 0;
          sa += va;
          sb += vb;
          saa += va * va;
          sbb += vb * vb;
          sab += va * vb;
        }
      }
      const ma = sa / N;
      const mb = sb / N;
      const va = saa / N - ma * ma;
      const vb = sbb / N - mb * mb;
      const cov = sab / N - ma * mb;
      sum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      n++;
    }
  }
  return sum / n;
}

/** Pixels whose values differ by more than `tolerance`, and the largest difference. */
export function pixelDiff(
  a: Gray,
  b: Gray,
  tolerance = 0,
): { differing: number; maxDelta: number } {
  if (a.w !== b.w || a.h !== b.h) throw new Error('pixelDiff: images differ in size');
  let differing = 0;
  let maxDelta = 0;
  for (let i = 0; i < a.data.length; i++) {
    const d = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
    if (d > tolerance) differing++;
    if (d > maxDelta) maxDelta = d;
  }
  return { differing, maxDelta };
}
