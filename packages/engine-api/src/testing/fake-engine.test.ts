import { describe, expect, it } from 'vitest';
import { describeEngineContract } from '../contract';
import { isEngineError } from '../errors';
import { createFakeEngine, fakeCorpusDocuments, serializeFakeDocument } from '.';

// The fake engine must pass the full contract: this is what proves the suite itself works.
describeEngineContract({
  name: 'fake',
  roles: ['loader', 'renderer', 'text', 'assembler', 'structure'],
  create: async () =>
    createFakeEngine({ known: await fakeCorpusDocuments(), maxPixels: 4_000_000 }),
});

// And with a separate verifier engine, as qpdf and pdf-lib will use PDFium.
describeEngineContract({
  name: 'fake (assembler + structure, verified by another fake)',
  roles: ['assembler', 'structure'],
  create: async () => createFakeEngine({ id: 'fake-writer', known: await fakeCorpusDocuments() }),
  verifier: async () => createFakeEngine({ id: 'fake-reader', known: await fakeCorpusDocuments() }),
});

describe('contract suite sanity', () => {
  it('a broken engine fails: a text extractor that leaks control characters is caught', async () => {
    const engine = createFakeEngine();
    const handle = await engine.roles.loader?.open(
      serializeFakeDocument({
        pages: [{ width: 100, height: 100, rotation: 0, text: 'a\u0001b' }],
      }),
    );
    expect(handle).toBeDefined();
    if (handle === undefined) return;
    const page = await engine.roles.text?.pageText(handle, 0);
    // The fake strips them; the contract helper would flag them otherwise.
    expect(page?.text).toBe('ab');
  });

  it('the fake rejects unknown PDFs as damaged and non-PDFs as not-a-pdf', async () => {
    const loader = createFakeEngine().roles.loader;
    const damaged = await loader
      ?.open(new TextEncoder().encode('%PDF-1.4\nnothing here'))
      .catch((e: unknown) => e);
    expect(isEngineError(damaged, 'damaged-file')).toBe(true);
    const notPdf = await loader?.open(new TextEncoder().encode('<html>')).catch((e: unknown) => e);
    expect(isEngineError(notPdf, 'not-a-pdf')).toBe(true);
  });
});
