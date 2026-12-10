/**
 * A structural sniffer for the `open` task: no parsing beyond byte patterns. It is the floor any
 * engine must beat, and it gives the harness a real (non-oracle) adapter before P0-03.
 */
import type { Adapter, TaskOutput } from '../types.ts';

export const sniff: Adapter = {
  name: 'baseline-sniff',
  version: '1',
  description:
    'Byte-pattern sniffer: header, trailer, /Encrypt and a /Type /Page count. Open task only.',
  tasks: ['open'],
  run(_task, { bytes }): TaskOutput {
    if (bytes.length === 0) return { kind: 'open', ok: false, errorClass: 'empty' };
    const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
    if (!head.includes('%PDF-')) return { kind: 'open', ok: false, errorClass: 'not-pdf' };
    const s = Buffer.from(bytes).toString('latin1');
    if (/\/Encrypt\s/.test(s)) return { kind: 'open', ok: false, errorClass: 'unsupported' };
    if (!s.includes('startxref') || !s.includes('%%EOF'))
      return { kind: 'open', ok: false, errorClass: 'damaged' };
    const pages = s.includes('/ObjStm')
      ? undefined
      : (s.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
    return { kind: 'open', ok: true, ...(pages ? { pages } : {}) };
  },
};
