import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'lint-rules',
    include: ['test/**/*.test.ts'],
    // test/fixtures/guard/ holds a *.test.ts on purpose (the grep guard must skip tests).
    exclude: ['test/fixtures/**'],
    // Linting with the repository's type-aware ESLint config, which also loads the Tailwind design
    // system for tailwindcss/no-arbitrary-value, takes several seconds per file under load.
    testTimeout: 60_000,
  },
});
