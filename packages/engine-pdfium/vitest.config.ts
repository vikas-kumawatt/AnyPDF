import { defineProject } from 'vitest/config';

export default defineProject({
  // The corpus sweep renders every page of 159 files; give it room on slow CI runners.
  test: { name: 'engine-pdfium', include: ['src/**/*.test.ts'], testTimeout: 60_000 },
});
