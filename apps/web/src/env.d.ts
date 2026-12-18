// Vite and Astro client types (`?raw`, `?url`, `?worker&url`, `import.meta.glob`, `import.meta.env`)
// for a fresh checkout. `.astro/types.d.ts` adds the same reference, but it only exists after
// `astro sync` (in `pnpm typecheck`), and `pnpm lint` (type-aware ESLint) runs before that in CI.
/// <reference types="astro/client" />
