/**
 * Rotate PDF (ORG-06), the second P1-13 sample and the "Continue with…" target: every page of each
 * file by the chosen angle, through `/Rotate` (memory.md quick rule 6), one output per input. P2-10
 * adds page selection and an in-place path that keeps everything the assembler drops.
 */
import { defineTool, option } from '@anypdf/tool-kit';
import * as z from 'zod/mini';

export const rotateManifest = defineTool({
  id: 'ORG-06',
  category: 'organize',
  priority: 'P0',
  inputs: { accept: ['application/pdf'], extensions: ['.pdf'], min: 1, max: 20 },
  outputs: { types: ['application/pdf'], suffix: 'rotated', cardinality: 'per-input' },
  options: z.object({
    angle: option(z._default(z.enum(['90', '180', '270']), '90'), {
      widget: 'segmented',
      hint: true,
    }),
  }),
  capabilities: ['loader', 'assembler'],
  batchable: true,
  workflowable: true,
  preserves: ['outline', 'links', 'forms', 'metadata'],
  drops: ['page-labels', 'tags', 'layers', 'attachments', 'xmp-metadata', 'javascript'],
});
