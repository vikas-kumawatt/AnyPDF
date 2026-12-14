import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'engine-api', include: ['src/**/*.test.ts'] },
});
