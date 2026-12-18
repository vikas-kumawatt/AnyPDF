# ADR-0007: Design tokens as the single source of visual values; monochrome UI; Playfair Display + Instrument Sans

- **Status:** Accepted (2026-12-09)
- **Task:** P0-10 · **Implemented in:** P1-26 (tokens), P1-27 (fonts), P1-28 (enforcement), P1-02 (themes), P1-30 (OG images) · **Related requirements:** PLAT-12, PRD §6.8, design.md §2
- **Decided by:** the product owner (2026-12-09): monochrome UI, Playfair Display for headings, Instrument Sans for body text, and no hard-coded visual values ([memory.md](../../memory.md), "Monochrome UI, two typefaces, token-only styling"). The request said "instruments sans", read as Instrument Sans.

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet tested.

---

## 1. Context

The owner wants a visual system where one change updates everything: change the heading font or a grey once, and every page, island, canvas overlay and generated OG image follows. The site has thousands of static pages across locales with different scripts (Latin, Arabic, Devanagari, CJK), light and dark themes, and generated images, so a value copied into one place drifts quickly.

The owner also chose an editorial, monochrome look: black, white and greys, with hierarchy from type rather than colour, and two specific typefaces.

## 2. Options considered

**Where visual values live**
- **(a) Tailwind defaults plus ad-hoc values.** Fast to start; values spread across components, and Tailwind's default palette and arbitrary values (`text-[14px]`) make literals easy. Fails the "one change" requirement.
- **(b) A CSS-in-JS theme object.** One source for React, but not for Astro's static HTML, CSS files, canvas or the OG generator without extra plumbing, and it adds runtime CSS cost on public pages (Inferred).
- **(c) W3C DTCG token JSON built by Style Dictionary into CSS variables, a Tailwind v4 `@theme`, and TS constants (chosen).** One source in `packages/tokens`, consumed the same way by Astro, React, CSS, canvas and Satori.

**Colour**
- **Brand accent colour plus greys** (the usual SaaS look): status colours, coloured category tiles. Rejected by the owner's direction.
- **Monochrome (chosen):** no hue in UI chrome. Meaning comes from icon, label, weight, border and pattern.

**Typefaces**
- Owner decision: **Playfair Display** (serif, headings) and **Instrument Sans** (sans, body and UI). Both OFL-1.1, self-hosted ([ADR-0003 §4](0003-licence-and-engine-policy.md#ofl-11-fonts-playfair-display-instrument-sans-noto-families)). No alternative pair was evaluated.

## 3. Decision

1. **Tokens are the only source of visual values.** No component, page, stylesheet or script contains a literal colour, font family, font size, weight, line height, letter spacing, spacing, radius, border width, shadow, duration, easing, z-index or breakpoint ([design.md §2.1](../../design.md#21-the-rule)).
2. **Three tiers** in `packages/tokens/src` as DTCG JSON: primitive → semantic → component, plus `themes/light.json`, `themes/dark.json` and `locales/*.json` per-script overrides. **Components use semantic or component tokens, never primitives.**
3. **Build:** `pnpm tokens:build` (Style Dictionary) generates `tokens.css` (custom properties, `[data-theme="dark"]`, `:lang()` overrides), `theme.css` (Tailwind v4 `@theme` with the default theme reset, `--*: initial`), `tokens.ts` with `cssVar()`, and `fonts.css` from the font manifest ([architecture §6.10](../../architecture.md#610-design-token-pipeline-plat-12)). Generated files are never edited by hand.
4. **Monochrome UI.** Black, white and the neutral grey ramp only, including statuses, links, charts, diffs and focus rings. Statuses are icon + label + weight or border style; error text starts with "Error:"; charts use grey fills plus pattern tokens ([design.md §2.5](../../design.md#25-monochrome-rules)). **The only exception is user content:** rendered pages, image previews and the user's colour choices for annotations, watermarks and text, whose defaults come from `output.*` tokens.
5. **Fonts.** `font.heading` = `font.family.serif` = Playfair Display; `font.body` = `font.family.sans` = Instrument Sans. Self-hosted variable WOFF2, subset per script with `unicode-range`, never loaded from Google Fonts (the CSP forbids it). Size-adjusted fallbacks so font swap causes no layout shift. Per-script fallbacks (Noto families for Arabic, Hebrew, Devanagari and CJK) are locale token overrides, never component CSS ([design.md §2.6](../../design.md#26-fonts-loading-and-coverage)).
6. **Enforcement in lint and CI** (P1-28, [Development.md §4.1](../../Development.md#41-design-tokens-how-to-style-anything)), each guard with a failing fixture:
   - Stylelint `declaration-strict-value` + `anypdf/token-only` in CSS;
   - ESLint `anypdf/no-raw-design-values` (colour literals, px/rem strings in `style`, known font names) and `tailwindcss/no-arbitrary-value` in TS/TSX;
   - Tailwind default theme reset, so only token utilities exist;
   - CI grep: `Playfair`, `Instrument` and colour literals only inside `packages/tokens/` (scope: §6 question 1);
   - CI contrast test over every semantic text/background pair in both themes (≥ 4.5:1 body, ≥ 3:1 large text and UI);
   - CI hue test: every UI colour token resolves to a neutral grey (chroma ≈ 0); `output.*` tokens exempt.

## 4. Consequences

**Good**
- Changing a font is one token edit plus swapping files in `packages/tokens/fonts/`; a theme change only remaps semantic tokens (P1-26 acceptance: a demo test changes `font.family.serif` or `color.action` in one file and the whole app follows).
- The same values reach static pages, islands, canvas overlays and OG images, so nothing drifts.
- Monochrome forces accessible design: no information is conveyed by colour alone, which PRD §6.5 requires anyway.
- The rule is enforced by machines, not by review.

**Bad**
- **More friction for small changes.** A one-off value needs a new token in the right tier (a PR labelled `design-tokens`). That is the intended cost.
- Monochrome makes some UI harder: success vs error vs warning, diff insertions vs deletions, and editor overlays on colourful pages all rely on icons, patterns, borders and double strokes, which need design work and QA (P12-13).
- **Neither typeface covers Arabic, Hebrew, Devanagari or CJK**, and Instrument Sans probably covers Latin only (Inferred, [memory.md](../../memory.md)). Four of the nine v1.0 locales (AR, HI, ZH-Hans, JA) render in Noto fallbacks, so the "Playfair + Instrument" look is a Latin-script look. Axes and subsets are verified in P1-27.
- Playfair Display is a high-contrast display serif; at the smaller heading sizes (`text.h4`, about 20 px) it may read less well than at hero sizes (Inferred; a design QA point for P12-07).
- Custom lint rules are code we maintain.

## 5. Follow-ups
- **P0-02:** OFL and Reserved Font Name check for the exact font files.
- **P1-26:** token package and build; `/dev/tokens`.
- **P1-27:** fonts, subsets, fallbacks, preload policy; verify axes and coverage. Done 2026-12-14 ([packages/tokens/README.md](../../packages/tokens/README.md#fonts)): Playfair Display was first served whole because of its Reserved Font Name; on 2026-12-15 it was subset and renamed "AnyPDF Display" to fit the 60 KiB preload budget (OFL-1.1 §3 allows a renamed Modified Version); Instrument Sans and the script Noto fonts are subset with width fixed at 100.
- **P1-28:** every guard with a failing fixture. Done 2026-12-16 ([packages/lint-rules/README.md](../../packages/lint-rules/README.md)): Stylelint `declaration-strict-value` + `anypdf/token-only`, ESLint `anypdf/no-raw-design-values`, `anypdf/token-only`, `anypdf/no-physical-css` and `tailwindcss/no-arbitrary-value`, the grep guard `pnpm lint:tokens`, and the hue test over the token build (`output.*` exempt). Point 2 is enforced for colour and type primitives; the spacing, radius, border-width, weight, duration, easing, z-index and size scales stay usable directly, as the documented utility scales. Tailwind's preflight is exempt from the lint and its visible literals are overridden with tokens in `apps/web/src/styles/base.css`.
- **P1-02:** light, dark and system themes.
- **P1-30:** OG images read fonts and colours from the token build.
- **P12-13:** monochrome design QA in light, dark, RTL and CJK, with greyscale and colour-blindness simulation.

## 6. Open questions
1. **Scope of the CI grep for font names.** _Answered in P1-28 (2026-12-16)._ The grep fails on `Playfair` or `Instrument` outside `packages/tokens/`. But the third-party licences page and `/third-party-licenses.txt` (ADR-0003 §7) must name both fonts, and docs (this ADR, design.md) name them too.
   **Answer:** the guard (`pnpm lint:tokens`, `packages/lint-rules/src/guard.ts`) scans **shipped source only**: every file under `apps/<app>/src/` and `packages/<package>/src/`, any type (TS, TSX, Astro, CSS, JSON, SVG). It does not scan `packages/tokens/` (including the font manifest and licence texts), `packages/lint-rules/` (the guards must spell out the colour formats and font names they detect; added on merge, 2026-12-18), tests and test fixtures, Markdown and `docs/`, generated output (`dist/`, the brand assets that `pnpm run brand` writes into `apps/web/public/` from the tokens) or tools outside `src/` (`tools-cli/`, which needs the upstream font name to fetch the brand font, `bench/`, `e2e/`, `scripts/`). The terms are the first word of each design family's name and upstream name (`Playfair`, `Instrument`; the heading font is served as "AnyPDF Display" since 2026-12-15, and its reserved upstream name is still caught) plus every family the token build names (the renamed face, the fallback faces, the Noto script fonts, the local fonts the fallbacks alias), read from the token package so the guard itself names no font. The licences page (P1-18) must read font names from `packages/tokens/fonts/manifest.json` at build time rather than write them into its source. This refines the guard; it doesn't change the decision.
