import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'tools-cli', include: ['src/**/*.test.ts'] },
});
