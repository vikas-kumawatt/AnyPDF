// Shared helpers for the P0-03 bench adapters (throwaway spike code).
import { fileURLToPath } from 'node:url';

export const SPIKE_DIR = fileURLToPath(new URL('..', import.meta.url));
export const REPO_DIR = fileURLToPath(new URL('../../..', import.meta.url));
export const PDFIUM_DIST = `${REPO_DIR}wasm/dist/pdfium/`;

/** Classifies an open failure the way the corpus manifest does. */
export function classify(bytes: Uint8Array, engineError: string): string {
  if (bytes.length === 0) return 'empty';
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (!head.includes('%PDF-')) return 'not-pdf';
  if (/password/i.test(engineError)) return 'wrong-password';
  if (/security|unsupported|encrypt/i.test(engineError)) return 'unsupported';
  return 'damaged';
}

/** PDFium returns unmapped CIDs as their raw code (C0 controls); drop those, keep \t \n \r. */
export function stripControls(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');
}
