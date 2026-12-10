import { describe, expect, it } from 'vitest';
import {
  cellF1,
  cer,
  compressionRatio,
  fidelity,
  iou,
  leakage,
  levenshtein,
  matchBoxes,
  normalizeText,
  pageCer,
  percentile,
  pixelDiff,
  readingOrder,
  ssim,
  toGray,
  wer,
  type Gray,
} from './index.ts';

function brute(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [
    i,
    ...new Array<number>(b.length).fill(0),
  ]);
  for (let j = 0; j <= b.length; j++) (d[0] as number[])[j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const row = d[i] as number[];
      const up = d[i - 1] as number[];
      row[j] = Math.min(
        (up[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (up[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  return (d[a.length] as number[])[b.length] ?? 0;
}

describe('levenshtein', () => {
  it('matches known distances', () => {
    expect(levenshtein(Array.from('kitten'), Array.from('sitting'))).toBe(3);
    expect(levenshtein(Array.from('intention'), Array.from('execution'))).toBe(5);
    expect(levenshtein([], Array.from('abc'))).toBe(3);
    expect(levenshtein(Array.from('same'), Array.from('same'))).toBe(0);
  });

  it('agrees with the full-matrix algorithm on random strings', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const str = () =>
      Array.from({ length: Math.floor(rnd() * 25) }, () => 'abc'[Math.floor(rnd() * 3)]).join('');
    for (let t = 0; t < 500; t++) {
      const a = str();
      const b = str();
      expect(levenshtein(Array.from(a), Array.from(b))).toBe(brute(a, b));
    }
  });

  it('stops early at max', () => {
    expect(levenshtein(Array.from('aaaaaaaaaa'), Array.from('bbbbbbbbbb'), 3)).toBe(4);
  });

  it('is fast on long near-identical texts', () => {
    const a = Array.from({ length: 200_000 }, (_, i) => String.fromCharCode(97 + ((i * 7) % 26)));
    const b = Array.from(a);
    b[50_000] = '#';
    b.splice(120_000, 2);
    expect(levenshtein(a, b)).toBe(3);
  });
});

describe('text metrics', () => {
  it('normalises whitespace, NFC and invisible characters', () => {
    expect(normalizeText('  été­ \n x​ ')).toBe('été x');
  });

  it('computes CER and WER', () => {
    expect(cer('abcd', 'abcd')).toBe(0);
    expect(cer('abcd', 'abxd')).toBe(0.25);
    expect(cer('', '')).toBe(0);
    expect(cer('', 'x')).toBe(1);
    expect(wer('the boxes are grey', 'the boxes is grey')).toBe(0.25);
  });

  it('sums page-wise CER when page counts match', () => {
    expect(pageCer(['abcd', 'efgh'], ['abcd', 'efgx'])).toBe(1 / 8);
    expect(pageCer(['abcd', 'efgh'], ['abcdefgh'])).toBeCloseTo(cer('abcd\nefgh', 'abcdefgh'));
  });

  it('scores reading order', () => {
    const ref = 'first line of text\nsecond line of text\nthird line of text';
    expect(readingOrder(ref, ref)).toBe(1);
    expect(
      readingOrder(ref, 'third line of text second line of text first line of text'),
    ).toBeLessThan(0.5);
    expect(readingOrder(ref, 'first line of text third line of text')).toBeCloseTo(2 / 3);
  });
});

describe('boxes', () => {
  it('computes IoU', () => {
    expect(iou([0, 0, 10, 10], [0, 0, 10, 10])).toBe(1);
    expect(iou([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(1 / 3);
    expect(iou([0, 0, 1, 1], [2, 2, 3, 3])).toBe(0);
  });

  it('matches boxes one to one with text', () => {
    const ref = [
      { text: 'a', box: [0, 0, 10, 10] as const },
      { text: 'b', box: [20, 0, 30, 10] as const },
    ];
    const hyp = [
      { text: 'a', box: [1, 0, 11, 10] as const },
      { text: 'x', box: [20, 0, 30, 10] as const },
    ];
    const m = matchBoxes(ref, hyp);
    expect(m.matched).toBe(1);
    expect(m.f1).toBe(0.5);
    expect(m.meanIoU).toBeCloseTo(9 / 11);
  });
});

describe('tables', () => {
  it('computes cell F1 by position and text', () => {
    const ref = [
      ['Item', 'Boxes'],
      ['Paper', '12'],
    ];
    expect(cellF1(ref, ref).f1).toBe(1);
    expect(
      cellF1(ref, [
        ['Item', 'Boxes'],
        ['Paper', '13'],
      ]).f1,
    ).toBe(0.75);
    expect(cellF1(ref, [['Item', 'Boxes']]).recall).toBe(0.5);
    expect(cellF1(ref, []).f1).toBe(0);
  });
});

describe('images', () => {
  const img = (f: (x: number, y: number) => number, w = 32, h = 32): Gray => {
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y);
    return { w, h, data };
  };

  it('gives SSIM 1 for identical images and less for degraded ones', () => {
    const a = img((x, y) => (x * 8 + y * 3) % 256);
    expect(ssim(a, a)).toBeCloseTo(1, 10);
    const b = img((x, y) => ((x * 8 + y * 3) % 256) ^ (x % 3 === 0 ? 40 : 0));
    const s = ssim(a, b);
    expect(s).toBeLessThan(0.99);
    expect(s).toBeGreaterThan(0);
  });

  it('counts differing pixels', () => {
    const a = img(() => 10);
    const b = img((x, y) => (x === 0 && y === 0 ? 30 : 10));
    expect(pixelDiff(a, b)).toEqual({ differing: 1, maxDelta: 20 });
    expect(pixelDiff(a, b, 20).differing).toBe(0);
  });

  it('converts RGB to luma', () => {
    expect(toGray(1, 1, Uint8Array.from([255, 255, 255]), 3).data[0]).toBe(255);
    expect(toGray(1, 1, Uint8Array.from([255, 0, 0, 255]), 4).data[0]).toBe(76);
  });
});

describe('composite scores', () => {
  it('weights the fidelity parts and spreads absent ones', () => {
    expect(fidelity({ text: 1, order: 1, tables: 1, images: 1 })).toBe(1);
    expect(fidelity({ text: 1, order: 0 })).toBeCloseTo(0.4 / 0.6);
    expect(fidelity({ text: 0.5, order: 1, tables: 0, images: 1 })).toBeCloseTo(
      0.2 + 0.2 + 0 + 0.15,
    );
  });

  it('computes compression ratio, leakage and percentiles', () => {
    expect(compressionRatio(1000, 250)).toEqual({ ratio: 0.25, reduction: 0.75 });
    expect(leakage(['SECRET-1', 'SECRET-2'], ['xx SECRET-2 yy'])).toEqual(['SECRET-2']);
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([5, 1, 3, 2, 4], 95)).toBe(5);
    expect(percentile([], 50)).toBe(0);
  });
});
