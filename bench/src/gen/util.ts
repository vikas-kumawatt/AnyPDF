/** Small shared helpers for the corpus generators: paths, hashing, a seeded PRNG, byte joins. */
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BENCH_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CORPUS_DIR = join(BENCH_DIR, 'corpus');

export const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

const enc = new TextEncoder();
export const utf8 = (s: string): Uint8Array => enc.encode(s);

/** Latin-1 bytes (each char code must be < 256). */
export function latin1(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c > 255) throw new Error(`latin1: char ${String(c)} out of range in "${s.slice(0, 40)}"`);
    out[i] = c;
  }
  return out;
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Deterministic PRNG (mulberry32). Every generator takes its own seed so files are stable. */
/** a[i], or an error naming the index (for arrays whose length the caller knows). */
export function at<T>(a: readonly T[], i: number): T {
  const v = a[i];
  if (v === undefined)
    throw new Error(`index ${String(i)} out of range (length ${String(a.length)})`);
  return v;
}

export class Rng {
  private s: number;
  constructor(seed: number | string) {
    this.s =
      typeof seed === 'number'
        ? seed >>> 0
        : Number.parseInt(sha256(utf8(seed)).slice(0, 8), 16) >>> 0;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(arr: readonly T[]): T {
    const v = arr[Math.floor(this.next() * arr.length)];
    if (v === undefined) throw new Error('pick from empty array');
    return v;
  }
  bytes(n: number): Uint8Array {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = Math.floor(this.next() * 256);
    return out;
  }
  /** Approximately normal (Irwin–Hall, 4 terms), mean 0, sd ~1. */
  gauss(): number {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732;
  }
}
