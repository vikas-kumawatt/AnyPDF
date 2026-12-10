/**
 * Answers from the ground truth. It checks the harness and the metrics end to end: every
 * scored task should come out perfect. It is not an engine, and its numbers mean nothing else.
 */
import type { Adapter, TaskOutput } from '../types.ts';

export const oracle: Adapter = {
  name: 'oracle',
  version: '1',
  description: 'Returns the ground truth (harness self-check; every score should be 1).',
  tasks: ['open', 'extract-text', 'ocr', 'tables', 'pdf-to-docx', 'compress'],
  usesTruth: true,
  run(task, { entry, truth, bytes }): TaskOutput {
    switch (task) {
      case 'open':
        return {
          kind: 'open',
          ok: entry.expect?.opens ?? true,
          ...(entry.expect?.pages !== undefined ? { pages: entry.expect.pages } : {}),
          ...(entry.expect?.errorClass ? { errorClass: entry.expect.errorClass } : {}),
        };
      case 'extract-text':
      case 'ocr':
        return {
          kind: 'text',
          pages: truth?.pages ?? [],
          ...(truth?.words ? { words: truth.words } : {}),
        };
      case 'tables':
        return { kind: 'tables', tables: (truth?.tables ?? []).map((t) => t.cells) };
      case 'pdf-to-docx':
        return {
          kind: 'docx',
          text: (truth?.pages ?? []).join('\n'),
          tables: (truth?.tables ?? []).map((t) => t.cells),
          ...(truth?.images !== undefined ? { images: truth.images } : {}),
        };
      case 'compress':
        return { kind: 'file', bytes };
      default:
        return { kind: 'unsupported', reason: 'the oracle does not produce files' };
    }
  },
};
