# @anypdf/i18n

Locales, message catalogues, localised slugs and `Intl` helpers for AnyPDF (PLAT-07, [ADR-0008](../../docs/adr/0008-locale-urls-slugs-and-translation.md)). One setup, i18next with ICU MessageFormat (`i18next-icu` → `intl-messageformat`), formats every string, on Astro pages at build time and in React islands in the browser.

## Files

| Path | What it holds |
|---|---|
| `locales.json` | Every locale: `code` (BCP 47, `<html lang>`), `hreflang`, `segment` (URL prefix = `code` lowercased), `name` (own language), `dir`, `script`, `numbering` (the `Intl` numbering system, pinned), `slugs` policy, `wave`, `translation` status. Field rules are in the file's `$comment`. |
| `locales/{code}/{namespace}.json` | ICU messages. Namespaces: `common`, `pages`, `tools`, `app`, `ui` (the component library, `packages/ui`). English (`en`) is the source; keys are typed from it. |
| `slugs/{code}.json` | Tool ID → slug. `en.json` lists every tool; a `localised` locale overrides some or all; an `english` locale (AR, HI, ZH-Hans, JA) has no file. |
| `src/index.ts` | Runtime for islands: `createTranslator`, `LOCALES`, `Intl` helpers (`formatNumber`, `formatBytes`, `formatDate`, `formatList`, `formatRelativeTime`, `pluralCategory`…), `formattingLocale`. No catalogues. |
| `src/catalogues.ts` | Build-time entry for Astro: `getT(code)`, `islandMessages(code, namespaces)`, `slugs`. Bundles every catalogue, so never import it from an island. |
| `scripts/check.ts` | `pnpm i18n:check` (also in `pnpm check` and CI). |

## Using it

```ts
// Astro page or layout
import { getT, islandMessages } from '@anypdf/i18n/catalogues';
const t = getT(locale.code);
t('pages.convert.title', { from: 'HEIC', to: 'PDF' });
// <ToolApp client:idle i18n={islandMessages(locale.code, ['app'])} />

// React island (apps/web/src/islands/useT.ts)
const t = useT(i18n);
t('app.toolApp.files', { count }); // "{count, plural, one {# file added} other {# files added}}"
```

A key is `{namespace}.{path}`. A key missing from English is a type error; a runtime miss throws (`MissingMessageError`) instead of printing the key.

## Adding or changing strings

1. Add the English message to `locales/en/{namespace}.json`. Use ICU for plurals, selects and numbers; never concatenate translated pieces.
2. Run `pnpm i18n:check`.
3. Other locales are written by Claude through the translation workflow (PRD §6.5, P1-33).

## Translation status and fallback

`translation` in `locales.json`: `source` (EN), `complete` (any missing key fails `i18n:check`), `pending` (missing keys fall back to English, with a warning in the build and in `i18n:check`), `generated` (pseudo-locales). Until P12-01 every non-English v1.0 locale is `pending`.

Every `Intl` formatter, and intl-messageformat inside the translator, gets `formattingLocale(code)` (for example `ar-u-nu-latn`), never the bare code: browsers' ICU data disagree with Node's on some default numbering systems (plain `ar` prints Arabic-Indic digits in WebKit 26.6 and Latin ones in Node 22 and Chromium), and an island whose digits differ from the static HTML fails to hydrate (React error #418). Create a formatter only through `src/intl.ts`.

`i18n:check` also fails on: invalid ICU, unknown keys, arguments that differ from English (name or type), plurals missing a category the locale needs (`Intl.PluralRules`), catalogue folders for unknown or pseudo-locales, and slugs that aren't lowercase ASCII, are reserved route names, collide within a locale, or exist for an `english`-slug locale.

## Pseudo-locales

`en-XA` (accented, vowels doubled, at least 40% longer, in `[…]`) and `ar-XB` (each word in right-to-left override marks, `dir="rtl"`) are generated from English at load time. The site builds them only with `ANYPDF_PSEUDO_LOCALES=1`, which the e2e build sets; `e2e/i18n.spec.ts` checks every page in both at 1280 px and 360 px for overflow and clipping.

## Lint

ESLint fails literal JSX text and literal user-visible attributes (`alt`, `title`, `aria-label`, `placeholder`…) in `.tsx` and `.astro` files under `apps/*/src` and `packages/ui`, and physical left/right Tailwind classes; Stylelint fails physical left/right properties and values. See `eslint.config.js` and `stylelint.config.js`.
