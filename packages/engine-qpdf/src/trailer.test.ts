import { describe, expect, it } from 'vitest';
import { addMissingTrailerSize } from './trailer';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array | undefined) =>
  b === undefined ? undefined : new TextDecoder().decode(b);
const file = (trailer: string) =>
  `%PDF-1.7\n1 0 obj\n<< >>\nendobj\nxref\n0 2\n0000000000 65535 f \n0000000009 00000 n \ntrailer << ${trailer} >>\nstartxref\n31\n%%EOF\n`;

describe('addMissingTrailerSize', () => {
  it('adds /Size from the xref header, leaving every byte before the trailer in place', () => {
    const input = file('/Root 1 0 R');
    const out = dec(addMissingTrailerSize(enc(input)));
    expect(out).toBe(file('/Size 2 /Root 1 0 R'));
    expect(out?.slice(0, input.indexOf('trailer'))).toBe(input.slice(0, input.indexOf('trailer')));
  });

  it('leaves a trailer that has /Size, and files it does not understand', () => {
    expect(addMissingTrailerSize(enc(file('/Size 2 /Root 1 0 R')))).toBeUndefined();
    expect(addMissingTrailerSize(enc('%PDF-1.7\nno xref here'))).toBeUndefined();
  });
});
