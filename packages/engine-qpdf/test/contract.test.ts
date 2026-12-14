import { describeEngineContract } from '@anypdf/engine-api/contract';
import { it } from 'vitest';
import { createQpdfEngine } from '../src';
import { QPDF_AVAILABLE, SKIP_MESSAGE, loadQpdfRuntime } from './runtime';

// The shared engine contract (P1-09). qpdf fills `structure` and a structural `loader`; until the
// PDFium adapter (P1-10) lands, that loader is also the verifier that opens what qpdf writes
// (still-open.md: switch the verifier to PDFium).
if (QPDF_AVAILABLE) {
  describeEngineContract({
    name: 'qpdf',
    roles: ['loader', 'structure'],
    create: () => createQpdfEngine({ load: loadQpdfRuntime }),
  });
} else {
  it.skip(`engine contract: qpdf skipped: ${SKIP_MESSAGE}`, () => undefined);
}
