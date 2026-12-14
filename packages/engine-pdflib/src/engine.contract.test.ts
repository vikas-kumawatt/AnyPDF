import { describeEngineContract } from '@anypdf/engine-api/contract';
import { createPdfLibEngine } from '.';

// The shared contract (P1-09). pdf-lib verifies its own output until the PDFium adapter (P1-10)
// exists; preservation.test.ts also checks outputs with qpdf when it is installed.
describeEngineContract({
  name: 'pdflib',
  roles: ['loader', 'assembler'],
  // eslint-disable-next-line @typescript-eslint/require-await -- the factory is synchronous
  create: async () => createPdfLibEngine(),
});
