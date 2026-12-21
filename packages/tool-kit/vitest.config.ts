import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'tool-kit', include: ['src/**/*.test.{ts,tsx}'] },
});
