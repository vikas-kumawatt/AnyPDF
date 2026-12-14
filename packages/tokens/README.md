# @anypdf/tokens

The only source of visual values in AnyPDF (PLAT-12, [ADR-0007](../../docs/adr/0007-design-tokens-monochrome-fonts.md), [design.md §2](../../design.md#2-design-tokens-the-only-source-of-visual-values)). The UI is monochrome: every colour here is a neutral grey.

## Sources (`src/`, W3C DTCG JSON)

| File | Tier |
|---|---|
| `primitive.json` | Raw values: grey ramp, alpha scrims, font stacks, type scale, weights, line heights, letter spacing, space, radius, border widths, shadows, durations, easings, z-index, breakpoints, target sizes, layout sizes (`size.layout.content-max`, `size.layout.panel-min`) |
| `semantic.json` | Meaning: `font.heading/body/code`, typography roles `text.<role>.*`, focus ring, link underline, chart/diff patterns |
| `component.json` | Per-component: `button.*`, `input.*`, `card.*`, `dialog.*`, and the placeholder brand (`brand.*`, read by `pnpm run brand`) |
| `themes/light.json`, `themes/dark.json` | Semantic colour roles per theme |
| `locales/<lang>.json` | Per-script font overrides (`ar`, `he`, `hi`, `zh`, `ja`, `ko`), applied with `:lang()` |

## Build (`build/`, generated and committed)

```bash
pnpm tokens:build
```

Style Dictionary 5 loads and resolves each token set (base = light + default locale; dark; each locale); `scripts/build.mjs` writes:

| File | Contents |
|---|---|
| `tokens.css` | Custom properties on `:root` (light), then `[data-theme="light"]`, `[data-theme="dark"]` (each with `color-scheme` and the same set of tokens, so nested themes switch both ways), the dark block again under `@media (prefers-color-scheme: dark)` for `:root:not([data-theme])` (no JavaScript), and `:lang(<lang>)` blocks. References stay `var()`. An override block repeats every token whose value changes, dependents included, so nested `lang` or `data-theme` elements work |
| `theme.css` | Tailwind v4: `@theme { --*: initial; }` removes the default theme, `@theme inline reference` maps utilities to the custom properties, and one `@utility text-<role>` per typography role |
| `tokens.ts` | `tokens` (resolved values), `themes`, `locales`, `TokenName`, `cssVarName()`, `cssVar()`, `readToken()` |
| `tokens.json` | The same resolved values for Node tools |

Never edit `build/` by hand. `test/build.test.ts` fails when it is out of date with `src/`.

`pnpm build` and `pnpm dev` run this build first: `apps/web` depends on `@anypdf/tokens`, and Turborepo's `^build` runs the package's `build` script before the app's. The package's own `turbo.json` declares `build/**` as its outputs, so the step is cached until `src/` or `scripts/` change.

## Themes (P1-02)

The app sets `<html data-theme="light|dark">` before first paint (`apps/web/src/site/theme.ts`). A theme is only a block of token values: add a theme by adding `src/themes/<name>.json` and a build entry, never by styling `[data-theme]` in components.

## Using tokens

- **CSS entry**: `@import 'tailwindcss'; @import '@anypdf/tokens/tokens.css'; @import '@anypdf/tokens/theme.css';`, as in `apps/web/src/styles/base.css` (Tailwind through `@tailwindcss/vite` in `astro.config.ts`). A stylesheet that may load before it and declares `@layer components` must restate `@layer theme, base, components, utilities;` first, or Tailwind's preflight overrides it.
- **See them**: `/dev/tokens/` in the app (`pnpm dev`, noindex) lists every token with its custom property, value and a live preview, both themes, the typography roles and the locale overrides.
- **Utilities**: colours are the semantic role names (`bg-surface`, `bg-action`, `text-text`, `text-text-muted`, `border-border-strong`); `font-heading`, `font-body`, `font-code`; `text-h1` … `text-overline` set family, size, weight, line height and tracking together; `p-4`, `gap-2` (only the `space.*` steps), `rounded-md`, `shadow-sm`, `font-bold`, `leading-snug`, `tracking-caps`, `duration-fast`, `ease-standard`, `z-modal`, `border-thick`, `sm:`/`md:`/`lg:`. Tailwind's own palette, sizes and fonts don't exist.
- **CSS**: `var(--color-text)`, `var(--button-bg)`, `var(--text-h1-size)`.
- **TS / canvas**: `import { cssVar, readToken } from '@anypdf/tokens'`. `cssVar('color.text')` gives `var(--color-text)` for style strings; `readToken('color.text')` gives the current computed value where `var()` can't go (canvas `fillStyle`).
- Components use semantic or component tokens, never the grey ramp. Need a value that doesn't exist? Add a token here.

## Tests

- `test/build.test.ts` (Vitest): the committed build is current, references cascade, the theme and locale blocks are complete, and the Tailwind theme only generates token utilities.
- `test/contrast.test.ts` (Vitest, P1-02): WCAG 2.2 AA over the semantic pairs in `test/contrast.ts` in both themes (4.5:1 text, 3:1 large text, boundaries and focus), and every colour role is either checked or listed as exempt. `e2e/theme.spec.ts` runs the same pairs on the values the built app resolves.
- `e2e/tokens.spec.ts` (Playwright, P1-26 acceptance): copies `src/`, changes `font.family.serif` in `primitive.json` or `color.action` in `themes/light.json`, rebuilds, and checks that every heading (in every locale) or every action surface changes, and nothing else: first on the fixture page `test/fixtures/app.html`, then in the real app, which `e2e/lib/build-app.ts` builds against the edited tokens (tool pages in `en` and `ar`, and `/dev/tokens/`).
- `apps/web/src/site/dev-tokens.test.ts` (Vitest): `/dev/tokens/` lists every token once and its generated stylesheet uses only `var()`.

## Not here yet
- Font files, `@font-face`, `fonts.css`, size-adjusted fallbacks: P1-27.
- Lint and CI guards (token-only, hue): P1-28. The contrast test exists (P1-02).
- `output.*` defaults for user-content colours and fonts (annotation colour, watermark font): with the tools that need them.
