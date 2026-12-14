import { describe, expect, it } from 'vitest';
import { QPDF_AVAILABLE, QPDF_REQUIRED, SKIP_MESSAGE } from './runtime';

// One visible line when the binary is missing, instead of a silently smaller test count.
// With ANYPDF_REQUIRE_WASM=1 (CI's engine job) a missing binary fails instead.
describe('qpdf WASM binary', () => {
  if (QPDF_AVAILABLE || QPDF_REQUIRED) {
    it('is present', () => {
      expect(QPDF_AVAILABLE, SKIP_MESSAGE).toBe(true);
    });
  } else {
    it.skip(`skipped: ${SKIP_MESSAGE}`, () => undefined);
  }
});
