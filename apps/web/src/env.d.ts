// Vite and Astro client types (`?raw`, `?url`, `?worker&url`, `import.meta.glob`, `import.meta.env`)
// for a fresh checkout. `.astro/types.d.ts` adds the same reference, but it only exists after
// `astro sync` (in `pnpm typecheck`), and `pnpm lint` (type-aware ESLint) runs before that in CI.
/// <reference types="astro/client" />

// `astro:content` is typed by `.astro/content.d.ts`, which `astro sync` writes (in `pnpm typecheck`),
// after type-aware ESLint has run in CI. This minimal overload types the one call the site's `.ts`
// files make (src/site/content-store.ts), so lint passes on a fresh checkout; the generated
// declarations merge with it after `astro sync`.
declare module 'astro:content' {
  export function getCollection(
    collection: 'tools' | 'formats' | 'guides' | 'faq' | 'comparisons',
  ): Promise<{ id: string; data: unknown }[]>;
}
