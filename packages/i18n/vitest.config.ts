import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'i18n',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    // scripts/lint.test.ts runs the repository's ESLint config, which since P1-28 also loads the
    // Tailwind design system (tailwindcss/no-arbitrary-value): over 5 s on the first file under load.
    testTimeout: 60_000,
  },
});
