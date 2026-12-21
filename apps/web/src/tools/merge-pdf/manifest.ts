/**
 * Merge PDF (ORG-01), the P1-13 sample: every page of every file, in the order they were added. P2-02
 * adds page selection per file, reordering, one bookmark per file and a table of contents.
 */
import { defineTool } from '@anypdf/tool-kit';
import * as z from 'zod/mini';

export const mergeManifest = defineTool({
  id: 'ORG-01',
  category: 'organize',
  priority: 'P0',
  inputs: { accept: ['application/pdf'], extensions: ['.pdf'], min: 2 },
  outputs: { types: ['application/pdf'], suffix: 'merged', cardinality: 'one' },
  options: z.object({}),
  capabilities: ['loader', 'assembler'],
  batchable: false,
  workflowable: true,
  // engine-pdflib's assembler (P1-11): what it carries over and what it doesn't (still-open.md §3).
  preserves: ['outline', 'links', 'forms', 'metadata'],
  drops: ['page-labels', 'tags', 'layers', 'attachments', 'xmp-metadata', 'javascript'],
});
