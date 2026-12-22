# AnyPDF: Design

as_of: 2026-12-09 · Status: draft v0.2 · Related: [PRD.md](PRD.md), [architecture.md](architecture.md), [Development.md](Development.md)

> **Changes in v0.2 (2026-12-09):**
> - The UI is now **monochrome only**.
> - Fonts are **Playfair Display** for headings and **Instrument Sans** for body text.
> - **Every visual value comes from a design token.** Nothing is hard-coded, and lint and CI enforce this.
> - Multi-language and SEO design rules added (§9, §10).

## 1. Design principles
1. **Drop a file and it works.** The shortest route from opening the app to a downloaded result is: drop the file → pick the tool, or have one suggested → download. Defaults should be right for most people.
2. **Show the result before saving it.** Every tool previews its output.
3. **Monochrome and editorial.** The UI uses black, white and greys only. Hierarchy comes from type (serif headings on a sans body), weight, size, space and contrast, never from hue. The user's documents are the only colour on screen.
4. **Tokens are the single source of truth.** Colour, font, size, spacing, radius, border, shadow, motion, z-index and breakpoints are defined once, as tokens. Change one token and the whole app follows.
5. **Visible privacy.** A small, constant "On this device" badge, offline status, and no surprise network activity.
6. **Built for power users too.** Keyboard first, command palette, batch mode and presets.
7. **Accessible, multilingual and findable from day one.** WCAG 2.2 AA, every string translatable, RTL mirroring, and every public page pre-rendered and SEO-complete.

## 2. Design tokens: the only source of visual values

### 2.1 The rule
> **No component, page, stylesheet or script may contain a literal colour, font family, font size, font weight, line height, letter spacing, spacing value, radius, border width, shadow, duration, easing, z-index or breakpoint.** All of these must reference a token.

Enforced by (details in Development.md §4.1):
- **Stylelint** (`stylelint-declaration-strict-value` and a custom rule): in CSS, values for `color`, `background*`, `border*`, `fill`, `stroke`, `font*`, `line-height`, `letter-spacing`, `margin*`, `padding*`, `gap`, `border-radius`, `box-shadow`, `transition*`, `z-index` must be `var(--…)` or a keyword (`inherit`, `currentColor`, `0`, `auto`).
- **Tailwind v4**: the default theme is turned off (`@theme { --*: initial; }`), and only token-generated utilities exist. Arbitrary values (`text-[14px]`, `bg-[#000]`, `font-['…']`) are banned by an ESLint rule.
- **ESLint** custom rule `anypdf/no-raw-design-values`: in TS/TSX, rejects hex, `rgb()`, `hsl()` and `oklch()` literals, `px`/`rem` strings in style props, and any string matching a known font family.
- **CI grep guard**: the strings `Playfair`, `Instrument` and colour literals may appear **only** in `packages/tokens/`. Anywhere else in shipped source (`apps/*/src`, `packages/*/src`) fails the build; docs, tests and tools are out of scope ([ADR-0007 §6](docs/adr/0007-design-tokens-monochrome-fonts.md#6-open-questions)).
- **Hue test**: every UI colour token, in every theme and locale, resolves to a neutral grey; `output.*` tokens (user content) are exempt. All guards and their failing fixtures: [packages/lint-rules/README.md](packages/lint-rules/README.md).

### 2.2 Three tiers
```
packages/tokens/
├─ src/
│  ├─ primitive.json      # raw values: the grey ramp, font families, size scale, space scale …
│  ├─ semantic.json       # meaning: color.bg, color.text, font.heading, text.size.h1 … → refer to primitives
│  ├─ component.json      # per-component: button.bg, input.border, card.radius … → refer to semantic
│  ├─ themes/light.json   # semantic colour mapping for light
│  ├─ themes/dark.json    # semantic colour mapping for dark
│  └─ locales/*.json      # per-script font-stack overrides (e.g. ar, he, hi, zh, ja, ko)
├─ scripts/build.mjs     # Style Dictionary build (pnpm tokens:build)
└─ build/ (generated and committed, never edited by hand; a test fails if it is stale)
   ├─ tokens.css          # CSS custom properties (:root, [data-theme=dark], :lang(...))
   ├─ theme.css           # Tailwind v4 @theme mapping → utilities like bg-surface, text-text-muted, font-heading, text-h1
   ├─ tokens.ts           # typed constants + `cssVar('color.text')` / `readToken()` for canvas/JS use
   └─ tokens.json         # resolved values for Node tools (brand generator)
```
- The format is W3C Design Tokens (DTCG) JSON, built with **Style Dictionary**. `pnpm tokens:build` regenerates `build/` (P1-26; the app's `dev` and `build` should run it first once P1-01 exists). Package guide: [packages/tokens/README.md](packages/tokens/README.md).
- **Components use semantic or component tokens, never primitives.** Lint enforces this. To restyle, change a primitive, or remap a semantic token.
- JavaScript and canvas code (editor overlays, thumbnails, generated OG images) read values through `cssVar('…')` or `tokens.ts`, never literals.

### 2.3 Primitive tokens (initial values)

**Grey ramp, the only colours in the UI.** Neutral, no tint.
| Token | Value | | Token | Value |
|---|---|---|---|---|
| `gray.0` | `#FFFFFF` | | `gray.600` | `#6B6B6B` |
| `gray.50` | `#FAFAFA` | | `gray.700` | `#4A4A4A` |
| `gray.100` | `#F2F2F2` | | `gray.800` | `#2E2E2E` |
| `gray.200` | `#E5E5E5` | | `gray.900` | `#1A1A1A` |
| `gray.300` | `#D1D1D1` | | `gray.950` | `#0F0F0F` |
| `gray.400` | `#B3B3B3` | | `gray.1000` | `#000000` |
| `gray.500` | `#8C8C8C` | | `alpha.black.{4,8,16,48,72}` / `alpha.white.{…}` | for scrims and overlays |

**Font families.** Self-hosted and subset per locale. They are never loaded from Google Fonts, because the CSP forbids it.
| Token | Value |
|---|---|
| `font.family.serif` | `"Playfair Display", <serif fallbacks>` |
| `font.family.sans` | `"Instrument Sans", <sans fallbacks>` |
| `font.family.mono` | `"JetBrains Mono", ui-monospace, monospace` (for code and ranges; can be swapped) |

**Type scale.** Fluid, using `clamp()` so headings scale smoothly. Ratio 1.25.
| Token | Value |
|---|---|
| `font.size.xs` | `0.75rem` |
| `font.size.sm` | `0.875rem` |
| `font.size.md` | `1rem` |
| `font.size.lg` | `1.125rem` |
| `font.size.xl` | `1.25rem` |
| `font.size.2xl` | `clamp(1.5rem, 1.2rem + 1vw, 1.875rem)` |
| `font.size.3xl` | `clamp(1.875rem, 1.4rem + 1.6vw, 2.5rem)` |
| `font.size.4xl` | `clamp(2.25rem, 1.6rem + 2.4vw, 3.5rem)` |
| `font.size.5xl` | `clamp(2.75rem, 1.8rem + 3.6vw, 4.5rem)` |

Also: `font.weight.{regular 400, medium 500, semibold 600, bold 700, black 900}`, `font.lineHeight.{tight 1.1, snug 1.25, normal 1.5, relaxed 1.7}`, `font.letterSpacing.{tight -0.02em, normal 0, wide 0.04em, caps 0.08em}`, `space.{0,1,2,3,4,5,6,8,10,12,16,20,24}` (4 px base), `radius.{none, sm, md, lg, xl, full}`, `border.width.{hairline 1px, thick 2px}`, `shadow.{sm, md, lg}` (black alpha only), `duration.{fast 120ms, base 180ms, slow 280ms}`, `easing.{standard, emphasized}`, `z.{base, sticky, dropdown, overlay, modal, toast}`, `breakpoint.{sm 640, md 1024, lg 1440}`, `size.target.{min 24px, touch 44px}`.

### 2.4 Semantic tokens (what components use)

**Typography roles**
| Token | Maps to | Used for |
|---|---|---|
| `font.heading` | `font.family.serif` | H1–H4, hero, tool titles, section titles, dialog titles |
| `font.body` | `font.family.sans` | Body, UI controls, labels, buttons, tables, inputs |
| `font.code` | `font.family.mono` | Ranges, code, diagnostics |
| `text.display` | size 5xl · weight bold · line-height tight · tracking tight · `font.heading` | Home hero |
| `text.h1` | 4xl · bold · tight · `font.heading` | Page titles |
| `text.h2` | 3xl · semibold · snug · `font.heading` | Sections |
| `text.h3` | 2xl · semibold · snug · `font.heading` | Sub-sections, cards |
| `text.h4` | xl · semibold · snug · `font.heading` | Small headings |
| `text.body` | md · regular · normal · `font.body` | Paragraphs |
| `text.body-sm` | sm · regular · normal · `font.body` | Secondary text |
| `text.label` | sm · medium · snug · `font.body` | Form labels, buttons |
| `text.caption` | xs · regular · normal · `font.body` | Hints, metadata |
| `text.overline` | xs · semibold · caps tracking · uppercase · `font.body` | Category labels |
| `text.numeric` | inherits + `font-variant-numeric: tabular-nums` | Sizes, page counts |

Each `text.*` role compiles to a utility (`.text-h1` and so on) that sets family, size, weight, line height and letter spacing together, so components never mix those values themselves.

**Colour roles** (light → dark)
| Token | Light | Dark | Use |
|---|---|---|---|
| `color.bg` | gray.0 | gray.950 | App background |
| `color.surface` | gray.50 | gray.900 | Cards and panels |
| `color.surface-raised` | gray.0 | gray.800 | Popovers and modals |
| `color.surface-sunken` | gray.100 | gray.1000 | Inset areas, page-grid background |
| `color.border` | gray.200 | gray.800 | Dividers |
| `color.border-strong` | gray.600 | gray.500 | Inputs, focusable outlines (≥ 3:1 on every surface, WCAG 1.4.11; P1-02 raised it from gray.400 / gray.600) |
| `color.text` | gray.950 | gray.50 | Primary text |
| `color.text-muted` | gray.700 | gray.400 | Secondary text (≥ 4.5:1) |
| `color.text-subtle` | gray.600 | gray.500 | Captions on large text only (≥ 3:1) |
| `color.text-inverse` | gray.0 | gray.950 | Text on `color.action` |
| `color.action` | gray.1000 | gray.0 | Primary button and active states (black in light mode, white in dark) |
| `color.action-hover` | gray.800 | gray.200 | |
| `color.action-subtle` | gray.100 | gray.800 | Secondary button, selected row |
| `color.focus-ring` | gray.1000 | gray.0 | Focus ring: 2 px ring + 2 px offset in `color.bg` |
| `color.overlay-scrim` | alpha.black.48 | alpha.black.72 | Modal scrim |

### 2.5 Monochrome rules
- The UI chrome uses **no hue at all**, including on status messages, category tiles, links, charts and focus rings.
- **Statuses** (success, warning, error, info) are shown by **icon + label + weight or border style**, never by colour:
  - Success: check icon, solid border, `color.text`.
  - Warning: triangle icon, dashed border.
  - Error: octagon-x icon, `border.width.thick` solid border, bold label. Error text always starts with "Error:" so screen readers and colour-blind users get the same message.
  - Info: "i" icon, hairline border.
- **Links**: underlined (offset 0.15em, thickness from a token), with a heavier underline on hover. Never colour-only.
- **Categories**: told apart by **icon and label**, not by colour tiles.
- **Charts and diffs** (compare tool, benchmark pages, size bars): fills from the grey ramp plus **patterns** (solid, hatched, dotted) defined as SVG pattern tokens (`pattern.hatch`, `pattern.dots`). Insertions and deletions in text diffs use **underline vs strike-through** with grey background tints.
- **Editor overlays on top of colourful page content**: use a **double stroke** (1 px `gray.0` + 1 px `gray.1000`) so they show on any background. Selection uses a dashed line. **Redaction marks** use a black hatched fill with a solid outline, and the applied redaction is solid `gray.1000` with a label.
- **Exception, user content only**: rendered PDF pages, image previews, and the colour pickers in the editor (annotation colour, watermark colour, text colour) show real colours, because they are the user's document data and not the UI. The *defaults* for those pickers come from output-default tokens (`output.annotation.default`, …) in the tokens package, not literals.
- Contrast: every text/background pair in both themes is checked in CI (≥ 4.5:1 for body text, ≥ 3:1 for large text and UI boundaries). The pairs are listed in `packages/tokens/test/contrast.ts` (P1-02).
- Themes (P1-02): System (default, follows `prefers-color-scheme`), Light, Dark. `<html data-theme>` selects a token block and nothing else; an inline script in `<head>` sets it before first paint and keeps the choice in `localStorage` (`anypdf.theme`). Without JavaScript the page follows the system setting through CSS alone.

### 2.6 Fonts: loading and coverage
- **Playfair Display** (headings) and **Instrument Sans** (body) are both SIL Open Font License. They are self-hosted as **variable WOFF2** files (Playfair Display: weight axis plus italics. Instrument Sans: weight and width axes), subset per script with `unicode-range`. _Verified in P1-27 against the bundled files: Playfair Display has wght 400–900 and an italic file; Instrument Sans has wght 400–700 and wdth 75–100, and we serve it with width fixed at 100 (no token uses width). Because its licence reserves the name "Playfair Display" for the unmodified font, our Latin subset is renamed **AnyPDF Display** in the font file and in the `font.family.serif` token; the design is the same ([packages/tokens/README.md](packages/tokens/README.md#fonts))._
- Preload only the Latin subset of the body font and the heading font (one variable file covers every heading weight); on Arabic and Devanagari pages, the script's heading and body fonts instead; nothing on CJK pages. Everything else uses `font-display: swap` with **size-adjusted fallbacks** (`size-adjust`, `ascent-override`) so the switch from the fallback font causes no layout shift (CLS ≈ 0).
- **Script coverage.** Neither font covers Arabic, Hebrew, Devanagari or CJK. Instrument Sans covers Latin and Latin-ext only; Playfair Display covers Latin, Latin-ext, Cyrillic and Vietnamese, not Greek (Verified, licence register §4). Fallbacks are defined **as tokens per script** in `tokens/src/locales/*.json`, which generate `:lang()` overrides. Examples:
  - `ar`: heading `Noto Naskh Arabic`, body `Noto Sans Arabic`
  - `he`: `Noto Serif Hebrew` / `Noto Sans Hebrew`
  - `hi`: `Noto Serif Devanagari` / `Noto Sans Devanagari`
  - `zh`, `ja`, `ko`: `Noto Serif SC/JP/KR` / `Noto Sans SC/JP/KR`, loaded as `unicode-range` slices. v1.0 ships SC and JP with the level-1 characters of GB 2312 and JIS X 0208; rarer characters fall back to system fonts
  - `ru`, `uk` (if added): Playfair Display covers the headings; the body uses a sans fallback with Cyrillic support
- **Other languages' names** (the language switcher, the root chooser) use `font.language-name`: the Latin body stack, then the system's font for each script. A page downloads only the script fonts its own content needs; drawing every script's web font for one word each cost every page about 1.6 MiB (P1-27 follow-up, 2026-12-22).
- To change a font later, edit `font.family.serif` / `font.family.sans` (or one locale override), replace the font files in `packages/tokens/fonts/`, and rebuild. Nothing else changes.
- **Fonts inside output PDFs** (page numbers, watermarks, headers) are document content, not UI. Users can pick any bundled font, and the defaults come from `output.font.*` tokens.

## 3. Information architecture

All public URLs are **locale-prefixed**: `/{locale}/…` (e.g. `/en/`, `/es/`, `/ar/`). `/` is a language chooser: it sends people to their saved language, and otherwise suggests the best match from `navigator.languages` without redirecting ([ADR-0008 §6 question 3](docs/adr/0008-locale-urls-slugs-and-translation.md#6-open-questions)). Search engines get static pages for every locale (§10).

```
/{locale}/                         Home: categories, search, favourites, recently used, drop zone
/{locale}/{tool-slug}/             Tool page (app + SEO content; localised slug, e.g. /es/unir-pdf/)
/{locale}/convert/{from}-to-{to}/  Format landing pages (e.g. /en/convert/heic-to-pdf/) → open the converter tool
/{locale}/guides/{slug}/           How-to guides (long-form SEO content)
/{locale}/compare/{slug}/          Factual comparison pages (copy needs legal review, see PRD §6.7)
/{locale}/workspace/               Multi-file workspace (noindex)
/{locale}/viewer/                  PDF reader (noindex)
/{locale}/workflows/               Workflow builder (noindex)
/{locale}/settings/                Settings (noindex)
/{locale}/privacy/                 How AnyPDF keeps your files private + live request counter
/{locale}/about/ · /{locale}/faq/ · /{locale}/benchmarks/ · /{locale}/licenses/
```

**Smart drop.** Dropped files produce tool suggestions based on file type and content. A scanned PDF suggests OCR, Compress and Deskew. Several PDFs suggest Merge. A DOCX suggests Word→PDF. An encrypted PDF suggests Unlock.

## 4. Key screens and flows

### 4.1 Home
- Header: wordmark (set in `font.heading`) · search (`Ctrl/Cmd+K`) · language switcher · "On this device" badge · theme toggle · settings.
- Hero: `text.display` headline, a `text.body` sub-line, and a large drop zone with a dashed `color.border-strong` outline ("Drop PDFs, images or documents. They never leave your device.").
- Category sections: an `text.overline` label, then tool cards (monochrome icon, `text.h4` name, `text.body-sm` description). A favourite star appears on hover, and a "needs download (45 MB)" caption marks tools whose engine isn't cached yet.
- Below the fold, SEO content: popular tools, "How it works", privacy explainer, FAQ. These are real crawlable sections, not hidden text.
- On mobile: category chips and a camera button for Scan to PDF.

### 4.2 Tool page (shared template; the same URL serves the app and the SEO content)
```
┌───────────────────────────────────────────────────────────────────────┐
│ Breadcrumb: Home › Optimize › Compress PDF                 [EN ▾]     │
│ H1 (Playfair): Compress PDF                                           │
│ Lead (Instrument Sans): Make PDFs smaller on your device. No uploads. │
├───────────────────────────────┬───────────────────────────────────────┤
│  FILES (list / thumbnails)    │  OPTIONS (generated from the manifest)│
│  drop zone · + Add            │  Preset · Advanced ▸ · Save preset    │
├───────────────────────────────┴───────────────────────────────────────┤
│  RESULT: before|after · 12.4 MB → 3.1 MB (−75%) · quality 0.985       │
│  [Download] [Save to workspace] [Continue with…]                       │
├───────────────────────────────────────────────────────────────────────┤
│  SEO CONTENT (pre-rendered, visible): How it works (3 steps) · Features│
│  · Tips · FAQ · Related tools · Privacy note                           │
└───────────────────────────────────────────────────────────────────────┘
```
- The interactive area is a hydrated island. The content below is static HTML, so it is indexed and fast even before JavaScript loads.
- On desktop, files are on the left, options on the right and the result below. On mobile everything stacks, with a sticky bottom action bar.
- The result panel shows the output size, the page count, the warnings from `preserves`, and the download button.
- **Batch mode** (P1-22, tools that take one file per run): a "Batch mode" switch under the files. The run then fills a report table, one row per file: name, status (icon + label: waiting, working, done, failed, needs a password, skipped, cancelled; failed in bold), the output name or the error's title, and the row's own action (skip, cancel, try again, download). Above it, overall progress and "Cancel all" / "Try N failed files again"; below it, "Download all N as ZIP" and "Save to folder…".

### 4.3 Workspace (multi-tool)
- File tray with version history, a virtualised page grid with cross-file drag and drop, an inspector, and a job queue. Undo/redo for every page operation.
- Selected pages get a `border.width.thick` `color.action` outline and a check badge. Rotation shows as a badge with a rotate icon and the degrees.

### 4.4 Viewer and editor
- Modes: **Read · Annotate · Edit · Fill & Sign · Redact · Forms**.
- Overlays follow the monochrome rules in §2.5 (double stroke, dashed selection, hatched pending redactions).
- "Apply redactions" opens a confirmation that lists every item and stresses that the step **can't be undone in the output file**.
- Sign: a modal with Draw / Type / Upload / Camera tabs, an ink-cleanup toggle, and saved signatures as chips.

### 4.5 Workflow builder
- Linear builder first (a list of steps), then a node canvas. Ports and edges are told apart by **icon and line style** (solid for PDF, dashed for images, dotted for text and data), not by colour.

### 4.6 Settings → Offline packs
A table of packs with their size, status and a Download or Remove action. Storage used against the quota. "Clear everything".

### 4.7 Settings → Language
List of locales, each shown in its own language and script ("Español", "العربية"), with "Follow browser" as an option. Changing the language moves to the same page under the new locale prefix.

## 5. Components (packages/ui)
Button (primary = `color.action`, secondary = outline, ghost, destructive = thick border + icon + "Delete…" label), IconButton, Input, NumberInput with unit, Select, Combobox, Slider, Toggle, Checkbox, Radio group, Segmented control, Tabs, Tooltip, Popover, Dialog, Drawer, Toast, Progress, DropZone, FileCard, PageThumb, PageGrid, RangeInput, ColorPicker (user content only), FontPicker, PositionPicker, BeforeAfter, SizeBadge, CommandPalette, EmptyState, ErrorPanel, PackGate, **LanguageSwitcher**, **Breadcrumbs**, **FAQ (accordion with FAQPage markup)**, **HowToSteps (with HowTo markup)**, **RelatedTools**, **Prose** (long-form typography for guides).

Every component:
- Consumes **component or semantic tokens only**, with no literals (lint-enforced).
- Has a page in the `/dev/ui` catalogue (dev build only) that shows it in light, dark and RTL, and with a long-string pseudo-locale.
- Passes axe tests.

## 6. Interaction details
- **Range input** accepts `1-5, 8, 10-`, `odd`, `even` and `last`. The keywords are localised, and the English keywords are always accepted too.
- **Page selection**: click, Shift+click, Ctrl/Cmd+click, Ctrl/Cmd+A, and lasso.
- **Keyboard shortcuts** (configurable, shown in a `?` overlay): `Ctrl/Cmd+K` palette, `Ctrl/Cmd+O` open, `Ctrl/Cmd+S` save, `Ctrl/Cmd+Z`/`Shift+Z` undo and redo, `R`/`Shift+R` rotate, `Del` delete page, `+`/`-` zoom, `F` find, `Esc` cancel or close.
- **Large-file feedback**: page-level progress with time remaining, and the UI stays usable.
- **Errors** follow "What happened. Why. What you can do.", with an icon and the "Error:" prefix (§2.5).
- **Destructive actions** need an explicit confirmation that names what will be lost.
- **Downloads**: one file downloads directly. Several go into a ZIP by default. Chromium also offers "Save to folder…".

## 7. Content and voice
- Plain, short and active: "Make this PDF smaller", not "Optimize PDF document compression".
- Privacy statements must be accurate and provable.
- **Every string lives in the locale files.** None are hard-coded in components (lint-enforced, see §9).
- Each tool page has an H1, a lead sentence, "How it works" (3 steps), features, tips, FAQ (4–6 items), related tools and a privacy note. Each is written for its own language by Claude, under the PRD §6.5 workflow (adapted copy, not word-for-word translation of the English page, §10).

## 8. Accessibility checklist (applies to every screen)
- Every action reachable by keyboard, with a visible focus ring (`color.focus-ring` plus offset) and a logical order. A skip link.
- Grid ARIA pattern for the page grid, with keyboard reordering (`Alt+←/→`).
- Live regions announce progress.
- The canvas editor has an accessible object list.
- Targets are at least `size.target.min`, and `size.target.touch` on touch layouts.
- Usable at 200% zoom and 320 px width.
- **Colour is never the only signal.** The monochrome rule (§2.5) enforces this by design.

## 9. Multi-language design rules
- **Languages:** see PRD PLAT-07. v1.0 ships EN, ES, FR, DE, PT-BR, AR (RTL), HI, ZH-Hans, JA (decided, D-05). The second wave in v1.1 adds IT, NL, PL, RU, TR, HE (RTL), ID, ZH-Hant, KO. More can follow.
- **No hard-coded strings.** All UI text comes from ICU message files (`packages/i18n/locales/{locale}/*.json`). ESLint `i18next/no-literal-string` blocks literal JSX text.
- **Logical CSS only** (`margin-inline-start`, `inset-inline-end`, `text-align: start`). Lint bans physical left/right properties. Direction icons (arrows, chevrons) flip automatically in RTL. Brand and media icons don't flip.
- **Layouts tolerate long strings.** German and Finnish text runs about 30–40% longer. A pseudo-locale (`en-XA`, accented and padded 40%) and an RTL pseudo-locale (`ar-XB`) run in visual tests.
- **Formatting** uses `Intl` everywhere: numbers, file sizes, dates, plurals and lists. Never concatenate strings.
- **Fonts per script** come from token overrides (§2.6). Line height for CJK and Arabic can be tuned with locale tokens.
- **Language switcher** in the header and footer. Each locale is shown in its own name. The URL keeps the page (`/de/pdf-zusammenfuegen/` ↔ `/en/merge-pdf/`).

## 10. SEO-driven design rules
- **One URL, one purpose, one H1.** Tool pages are the SEO pages; there are no thin doorway pages.
- **Static first.** Every indexable page is pre-rendered HTML with all its content visible without JavaScript. Interactive islands hydrate afterwards.
- **Heading hierarchy** (H1 → H2 → H3) without skipped levels. Headings use `font.heading`.
- **Breadcrumbs** shown on every page and marked up as `BreadcrumbList`.
- **Internal linking:** related tools, the "Continue with…" suggestions as links, guide ↔ tool cross-links, and the footer site map by category.
- **Visible FAQ and How-To** sections (structured data must match the visible content).
- **Core Web Vitals by design:** reserved space for the drop zone and images (no CLS), size-adjusted font fallbacks, no render-blocking JS for content, LCP element = the H1 or hero text (text, not an image).
- **Social images:** Open Graph and Twitter cards generated at build time per page and locale. Monochrome, with the H1 in `font.heading` and the tool icon, rendered from tokens (no hard-coded colours or fonts in the generator).

## 11. Responsive breakpoints (from tokens `breakpoint.*`)
| Token | Width | Layout |
|---|---|---|
| < `breakpoint.sm` | < 640 | Single column, bottom action bar, drawers |
| `breakpoint.sm`–`md` | 640–1023 | Two columns where possible |
| `breakpoint.md`–`lg` | 1024–1439 | Full tool template |
| ≥ `breakpoint.lg` | ≥ 1440 | Workspace inspector always visible |

## 12. Design deliverables
- `packages/tokens` source JSON and the generated outputs. The token documentation page `/dev/tokens` renders every token live.
- Component catalogue `/dev/ui` (light, dark, RTL, pseudo-locale).
- Wireframes, then hi-fi designs for: Home, Tool page (app + SEO content), Format landing page, Guide page, Workspace, Viewer/Editor, Workflow builder, Settings (Packs, Language), Privacy page, Mobile scan flow.
- Monochrome app icon set (maskable, monochrome variant), PWA splash screens, OG image template.
