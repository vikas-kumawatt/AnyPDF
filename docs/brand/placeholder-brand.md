# Placeholder brand (P0-09, D-03)

as_of: 2026-12-10 · Status: **placeholder**. D-03 (brand, domain, logo) is still open: the final name, domain and logo are the product owner's decision. Everything here can be regenerated from tokens when that decision lands.

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet tested.

## What it is
- **Name:** AnyPDF.
- **Wordmark:** "AnyPDF" set in Playfair Display at weight 700 (the `font.family.serif` token), converted to SVG outlines. Monochrome.
- **App icon:** a black rounded tile (`gray.1000`) with a white Playfair Display "A" at weight 900 (`gray.0`) and a `gray.500` keyline, so the tile edge stays visible on dark backgrounds. Monochrome. Brand icons don't flip in RTL (design.md §9).

## Files (`apps/web/public`)
| File | Size | Use |
|---|---|---|
| `brand/wordmark.svg` | vector | Inline in the header: `fill="currentColor"`, so it follows `color.text` in both themes |
| `brand/wordmark-on-light.svg` | vector | `<img>` on light backgrounds (`gray.1000` fill) |
| `brand/wordmark-on-dark.svg` | vector | `<img>` on dark backgrounds (`gray.0` fill) |
| `icon.svg`, `favicon.svg` | vector | Rounded tile with keyline. `favicon.svg` for `<link rel="icon" type="image/svg+xml">` |
| `favicon.ico` | 16, 32, 48 px | Legacy `<link rel="icon" sizes="any">` (PNG-in-ICO) |
| `icon-192.png`, `icon-512.png` | 192, 512 px | Manifest icons, `purpose: "any"` |
| `icon-maskable-512.png` | 512 px | Manifest, `purpose: "maskable"`: full-bleed square, glyph inside the 80% safe zone |
| `icon-monochrome-512.png` | 512 px | Manifest, `purpose: "monochrome"`: tile with the glyph cut out (alpha only; the OS picks the colour) |
| `apple-touch-icon.png` | 180 px | `<link rel="apple-touch-icon">`: opaque full square (iOS rounds the corners) |

P1-01 links these from `BaseLayout`; P1-04 lists the PNGs in the web app manifest. The manifest's `theme_color` and `background_color` should come from the token build, not a literal.

## Regenerating
```bash
mkdir -p tools-cli/.cache/fonts
curl -fsSL -o "tools-cli/.cache/fonts/PlayfairDisplay[wght].ttf" "https://raw.githubusercontent.com/google/fonts/11798075/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf"
pnpm run brand
pnpm run brand -- --preview /path/to/preview.png
```
- `tools-cli/src/brand/generate-brand.mjs` checks the font's sha256 (pinned to google/fonts commit `11798075`, the version in the [licence register](../licences/engine-licence-register.md) §4) and its family name, outlines the text with opentype.js (MIT, dev dependency), and rasterises the PNGs with Playwright's Chromium. The output is byte-for-byte reproducible on the same Chromium (Verified: two runs gave identical sha256 for every file, Playwright 1.63.0, 2026-12-10).
- Colours, font family, weights and the glyph come from `tools-cli/src/brand/brand-tokens.json`, a snapshot of design.md §2.2 primitives. **When P1-26 creates `packages/tokens`, read them from the token build and delete the snapshot.**
- `--preview` renders every asset on `gray.0` and `gray.950` panels for a quick light/dark check.
- `tools-cli/src/brand/generate-brand.test.ts` checks the committed files: PNG sizes, ICO frames, and that every SVG is outlines only (no `<text>`, `font-family` or embedded font).

## Licence
- Playfair Display is OFL-1.1 with the Reserved Font Name "Playfair Display" (licence register F7). We ship **no font file** for the brand: the SVGs contain glyph outlines only, so nothing here is a modified font that could carry the reserved name.
- Attribution: the wordmark and icon glyph are drawn from Playfair Display, Copyright 2017 The Playfair Display Project Authors (github.com/clauseggers/Playfair-Display), SIL Open Font License 1.1. No NOTICE entry is added: the OFL governs the font software, and artwork made with a font isn't a derivative of the font (Inferred, from the OFL FAQ's position on documents and graphics created with an OFL font). The font itself is listed with its notice when P1-27 bundles it for the UI.

## Legibility check
Light (`gray.0`) and dark (`gray.950`) panels rendered with `--preview` and the ICO frames on white, `gray.950` and a dark browser tab colour, inspected by eye on 2026-12-10 (Verified):
- Wordmark: clear on both.
- Icon at 32 px and up: clear on both; the keyline separates the tile from dark backgrounds.
- **16 px:** the "A" reads, but Playfair's hairline crossbar and serifs blur. Acceptable for a placeholder; a final logo should be checked at 16 px (or get a simplified small-size glyph).
