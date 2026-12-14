import { defineProject } from 'vitest/config';

export default defineProject({
  // qpdf instantiates a fresh WASM module per call; the contract suite makes a few hundred calls.
  test: {
    name: 'engine-qpdf',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
