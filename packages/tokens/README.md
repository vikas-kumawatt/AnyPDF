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
| `tokens.ts` | `tokens` (resolved values), `themes`, `locales`, `TokenName`, `cssVarName()`, `cssVar()`, `readToken()`, `fontPreloads` and `fontPreloadsFor(lang)` |
| `tokens.json` | The same resolved values for Node tools |
| `fonts.css` | `@font-face` for every font file in `fonts/files/` and the size-adjusted fallback faces (see [Fonts](#fonts)) |

Never edit `build/` by hand. `test/build.test.ts` fails when it is out of date with `src/`.

`pnpm build` and `pnpm dev` run this build first: `apps/web` depends on `@anypdf/tokens`, and Turborepo's `^build` runs the package's `build` script before the app's. The package's own `turbo.json` declares `build/**` as its outputs, so the step is cached until `src/`, `scripts/` or `fonts/` change.

## Themes (P1-02)

The app sets `<html data-theme="light|dark">` before first paint (`apps/web/src/site/theme.ts`). A theme is only a block of token values: add a theme by adding `src/themes/<name>.json` and a build entry, never by styling `[data-theme]` in components.

## Using tokens

- **CSS entry**: `@import 'tailwindcss'; @import '@anypdf/tokens/tokens.css'; @import '@anypdf/tokens/fonts.css'; @import '@anypdf/tokens/theme.css';`, as in `apps/web/src/styles/base.css` (Tailwind through `@tailwindcss/vite` in `astro.config.ts`). A stylesheet that may load before it and declares `@layer components` must restate `@layer theme, base, components, utilities;` first, or Tailwind's preflight overrides it.
- **See them**: `/dev/tokens/` in the app (`pnpm dev`, noindex) lists every token with its custom property, value and a live preview, both themes, the typography roles and the locale overrides.
- **Utilities**: colours are the semantic role names (`bg-surface`, `bg-action`, `text-text`, `text-text-muted`, `border-border-strong`); `font-heading`, `font-body`, `font-code`; `text-h1` … `text-overline` set family, size, weight, line height and tracking together; `p-4`, `gap-2` (only the `space.*` steps), `rounded-md`, `shadow-sm`, `font-bold`, `leading-snug`, `tracking-caps`, `duration-fast`, `ease-standard`, `z-modal`, `border-thick`, `sm:`/`md:`/`lg:`. Tailwind's own palette, sizes and fonts don't exist.
- **CSS**: `var(--color-text)`, `var(--button-bg)`, `var(--text-h1-size)`.
- **TS / canvas**: `import { cssVar, readToken } from '@anypdf/tokens'`. `cssVar('color.text')` gives `var(--color-text)` for style strings; `readToken('color.text')` gives the current computed value where `var()` can't go (canvas `fillStyle`).
- Components use semantic or component tokens, never the grey ramp. Need a value that doesn't exist? Add a token here.

## Fonts

Self-hosted, never loaded from a third party (the CSP has `font-src 'self'`). P1-27, [ADR-0007 §3 point 5](../../docs/adr/0007-design-tokens-monochrome-fonts.md), [design.md §2.6](../../design.md#26-fonts-loading-and-coverage).

| Path | What it is |
|---|---|
| `fonts/manifest.json` | **The source of truth.** Every family: its token, source file in google/fonts (commit `11798075`) with sha256, subsets, pinned axes, preload flags, fallback face, and the licence fields ADR-0003 §7 asks for (SPDX, version, copyright, Reserved Font Names, upstream, `modified` and what was changed) |
| `fonts/files/*.woff2` | The served files (committed, 26 files, 5.8 MiB, 5.1 MiB of it CJK) |
| `fonts/build.json` | Generated: per file its family, weight range, `unicode-range` (the subset's real coverage), sha256 and size; per family the metrics for the fallback faces |
| `fonts/licences/<family>.OFL.txt` | Each family's OFL text, verbatim (sha256 in the manifest) |
| `fonts/requirements.txt` | fontTools 4.61.1, brotli 1.2.1 and uharfbuzz 0.57.0, pinned: the output is byte-identical only with these |
| `fonts/fallback-sample.txt` | The text the fallback faces are sized on: AnyPDF's own English page copy (P1-31) |
| `scripts/fonts.py` | `fetch`, `build`, `check`, `measure-fallback` |

```bash
pip install -r packages/tokens/fonts/requirements.txt   # once, ideally in a venv
pnpm fonts:build    # fetch (sha256-checked) into .cache/fonts, write files/, build.json, licences/, then pnpm tokens:build
pnpm fonts:check    # rebuild in a temporary folder and fail if anything committed differs
```

**What ships** (axes and coverage read from the files with fontTools, 2026-12-14):

| Family | Role | Axes served (source) | Files | Preloaded on |
|---|---|---|---|---|
| Playfair Display, served as **AnyPDF Display** | `font.family.serif` (headings) | wght 400–900 | normal + italic × `latin`, `latin-ext`, renamed (see below); 52 + 23 KB per style | Latin locales (`latin` normal only) |
| Instrument Sans | `font.family.sans` (body) | wght 400–700 (source also wdth 75–100, pinned to 100) | normal + italic × `latin`, `latin-ext`; 39 + 12 KB per style | Latin locales (`latin` normal only) |
| Noto Naskh Arabic / Noto Sans Arabic | `ar` heading / body | wght 400–700 / 100–900 (wdth pinned) | `arabic`, 89 / 160 KB | none (over the 60 KiB preload budget) |
| Noto Serif / Sans Devanagari | `hi` heading / body | wght 100–900 (wdth pinned) | `devanagari`, 121 / 116 KB | none (over the 60 KiB preload budget) |
| Noto Serif / Sans SC | `zh` heading / body | wght 200–900 / 100–900 | `cjk-sc`: CJK punctuation, fullwidth forms, GB 2312 level-1 hanzi (3,755), 4 slices of 236–415 KB | none (sliced) |
| Noto Serif / Sans JP | `ja` heading / body | wght 200–900 / 100–900 | `cjk-ja`: CJK punctuation, kana, fullwidth forms, JIS X 0208 level-1 kanji (2,965), 4 slices of 257–419 KB | none (sliced) |

- **Reserved Font Names** ([licence register F7](../../docs/licences/engine-licence-register.md)). Subsetting or instancing makes a Modified Version that may not use a Reserved Font Name (OFL-1.1 §3, FAQ 2.6); WOFF2 compression of unchanged data does not (FAQ 2.2.1). Served whole, Playfair Display was 106 KB per style, over the 60 KiB preload budget (Development.md §10), so since the P1-27 merge (2026-12-15) it is **subset and renamed "AnyPDF Display"**: the manifest's `rename` rewrites every name record that names the font (IDs 1, 3, 4, 6, 16, 21, 25 and the instance and axis names from 256 up), keeps the copyright and trademark records (0, 7), and `fonts.py` checks every output file for the reserved name. The design is unchanged; only its name differs, and `font.family.serif` uses the new name. `fonts.py` refuses to subset or pin a reserved face without a `rename`, and still supports `"mode": "whole"`: for whole files it checks that decompressing gives back every table byte for byte except the two changes the WOFF2 spec requires (DSIG removed, `head.flags` bit 11). Noto Sans SC and JP reserve "Source", which is not in their names, so their subsets keep them. Instrument Sans and the other Noto families reserve nothing.
- **Fallback faces.** `AnyPDF Serif Fallback` and `AnyPDF Sans Fallback` alias Times New Roman and Arial (or Liberation Serif/Sans, Tinos/Arimo) with one face per weight a text role uses (400, 500, 600, 700; 500 aliases the regular local face, 600 the bold one), each with `size-adjust`, `ascent-override`, `descent-override` and `line-gap-override` computed from the web font at that weight: the average advance per character of `fonts/fallback-sample.txt` shaped with HarfBuzz (kerning on, so capitals, digits, punctuation and kerning count as they do on the site) and the web font's `hhea` metrics. Until P1-31 the width came from English lowercase letter frequencies without kerning, and only 400 and 700 had faces: the sans fallback ran about 1.5 % wide on real copy, and 600 text matched the 700 face. All text uses `text-rendering: geometricPrecision` (token `font.rendering`, `apps/web/src/styles/base.css`): with Ubuntu's default hinting (hintslight, no subpixel positioning), Chromium otherwise snaps web fonts, and these faces, to whole-pixel sizes and advances, so `size-adjust` moves in steps of about 3 % and no metric can match. Each one follows its web font in `font.family.*`; the build fails if it doesn't. Non-Latin scripts get no adjusted fallback: no system font is common to every platform for them.
- **Preload policy.** Only Latin files are preloaded, at most 2 per page and 60 KiB each (Development.md §10; `test/fonts.test.ts` and `pnpm size` check it). The Arabic and Devanagari fonts are over that budget and load on demand behind their fallbacks. `fontPreloads` in `tokens.ts` lists, per locale, the files flagged `preload` whose family comes first in that locale's heading or body stack. `apps/web/src/site/fonts.ts` maps them to the hashed URLs, and `BaseLayout` writes `<link rel="preload" as="font" crossorigin>`. All other faces use `font-display: swap` and load only when their `unicode-range` is needed.
- **Elements in another language** (`lang` on a link or a quote) get their script's font through a `font-family: var(--font-body)` rule on `[lang]` in `apps/web/src/styles/base.css`: the `:lang()` tokens alone change the custom properties, not the inherited `font-family`.
- **Except the other languages' names** in the language switcher and the root page's chooser (`a[data-locale-link][lang]` that isn't `aria-current`): they use `font.language-name`, the Latin body stack that no locale overrides, so their scripts are drawn in the system's fonts. With the script fonts there, every page, English included, downloaded the Arabic, Devanagari and five CJK slices after load to draw one word each: 9 files, 1,693 KiB per page in the production build, against 2 files, 89 KiB now on Latin pages (2026-12-22). The current language's name keeps the page's own fonts. Trade-off: a system with no font for a script (some bare Linux installs) shows that one name as missing glyphs, as it would any text in that script outside AnyPDF (**inferred**; Windows, macOS, iOS and Android ship fonts for all four scripts).
- **Changing a font:** edit the family in `fonts/manifest.json` (source, sha256, licence), its `font.family.*` token, run `pnpm fonts:build`, and measure the new fallback with `fonts.py measure-fallback` if the fallback font changes. After editing `fonts/fallback-sample.txt`, re-run `measure-fallback` on Liberation Sans and Serif 2.1.5 (Regular and Bold) and update `fallbackFonts` in the manifest, then `pnpm fonts:build`.
- **Licences page (P1-18):** take each family's licence block from `fonts/manifest.json` and its text from `fonts/licences/`. For Noto Serif SC/JP, show the font's own copyright (Adobe, in the manifest) as well as the google/fonts `OFL.txt` line (register §4 note).

## Tests

- `test/build.test.ts` (Vitest): the committed build is current, references cascade, the theme and locale blocks are complete, and the Tailwind theme only generates token utilities.
- `test/contrast.test.ts` (Vitest, P1-02): WCAG 2.2 AA over the semantic pairs in `test/contrast.ts` in both themes (4.5:1 text, 3:1 large text, boundaries and focus), and every colour role is either checked or listed as exempt. Its failing fixture (P1-28) puts back the pre-P1-02 `border-strong` and expects the four failures.
- The lint guards, the grep guard and the hue test (every UI colour token neutral in every theme and locale, `output.*` exempt) live in [packages/lint-rules](../lint-rules/README.md) (P1-28). `e2e/theme.spec.ts` runs the same pairs on the values the built app resolves.
- `e2e/tokens.spec.ts` (Playwright, P1-26 acceptance): copies `src/`, changes `font.family.serif` in `primitive.json` or `color.action` in `themes/light.json`, rebuilds, and checks that every heading (in every locale) or every action surface changes, and nothing else: first on the fixture page `test/fixtures/app.html`, then in the real app, which `e2e/lib/build-app.ts` builds against the edited tokens (tool pages in `en` and `ar`, and `/dev/tokens/`).
- `test/fonts.test.ts` (Vitest): `build.json` matches the committed files (sha256, size, WOFF2 signature), no file is small enough for Vite to inline as a `data:` URL, every family's licence text is committed and matches, RFN families are whole and unmodified, each fallback face follows its family, the v1.0 script locales start with a bundled Noto family, the preload lists, and the Latin faces cover every character of the English catalogue.
- `e2e/fonts.spec.ts` (Playwright; Chromium, except the download check; P1-27 acceptance): no request leaves the site and every font loads (`en`, `ar`, `hi`, `ja`, a tool page); only the critical faces are preloaded and Chromium reports none unused; headings and body render in the bundled fonts, and each of `ar`, `hi`, `zh-Hans` and `ja` draws its own name in its bundled font on its own pages (CDP `getPlatformFontsForNode`), while on `/en/` and `/` the other languages' names use system fonts with no glyph in the missing-glyph font; per page (`/`, `/en/`, a tool page, the workspace, `ar`, `hi`, `ja`) only the font subsets its own content needs are requested (this check runs in all three browsers); CLS from the font swap, with the font files held back 1 s, stays below 0.005 on five pages at 1280 and 360 px (measured 0.00001–0.00027), and a control run with mis-sized fallbacks exceeds it (0.0099 and 0.158).
- `apps/web/src/site/dev-tokens.test.ts` (Vitest): `/dev/tokens/` lists every token once and its generated stylesheet uses only `var()`.

## Not here yet
- Noto fonts for the v1.1 locales `he` and `ko` (their locale tokens exist; the fonts come from the system until then).
- `output.*` defaults for user-content colours and fonts (annotation colour, watermark font): with the tools that need them.
