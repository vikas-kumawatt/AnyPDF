import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'engine-pdflib', include: ['src/**/*.test.ts'] },
});
