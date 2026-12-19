# ADR-0008: Locale-prefixed URLs with localised slugs; v1.0 locales; translation workflow

- **Status:** Accepted (2026-12-09). §6 questions 1 and 2 answered in P1-19 (2026-12-14); question 3 answered in P1-29 (2026-12-18), which amends §3 point 4
- **Task:** P0-10 · **Implemented in:** P1-19 (i18n framework), P1-29 (SEO foundation, redirects), P1-32 (SEO CI), P1-33 (translation workflow), P12-01 (v1.0 translations) · **Related requirements:** PLAT-07, PLAT-08, PRD §6.5, §6.7 · **Related ADRs:** [ADR-0001](0001-astro-static-site-with-react-islands.md)
- **Decided by:** the product owner: D-05 launch languages and D-07 translation by Claude, both 2026-12-09 ([PRD §11](../../PRD.md#11-open-decisions-need-an-owner), [memory.md](../../memory.md))

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet tested. Cloudflare behaviour is Inferred until a preview deploy (memory.md).

---

## 1. Context

Multi-language support and SEO are both P0 (PLAT-07, PLAT-08). Each tool needs a page per locale that ranks for that language's own search terms ("unir pdf", "pdf zusammenfügen"), with complete `hreflang` clusters, and the site is static on Cloudflare Pages with no server to negotiate languages (ADR-0001).

Decisions already made by the owner:
- **D-05:** v1.0 ships **9 locales**: EN, ES, FR, DE, PT-BR, AR (RTL), HI, ZH-Hans, JA. The second wave (v1.1) adds IT, NL, PL, RU, TR, HE (RTL), ID, ZH-Hant, KO.
- **D-07:** **Claude writes every translation**, UI strings and SEO content, with no agency and no translation budget.

## 2. Options considered

**URL structure**
- **(a) One URL per page, language chosen at runtime** (cookie or `Accept-Language`). Search engines index one language only; needs a server to negotiate. Rejected.
- **(b) Query parameter** (`?lang=de`). Weak signal for search engines and easy to lose in links (Inferred). Rejected.
- **(c) Subdomains or country domains** (`de.anypdf…`). More DNS, certificates and Pages projects; ties language to country. Rejected.
- **(d) Locale prefix with English slugs** (`/de/merge-pdf/`). Simple, but the slug misses the local search term.
- **(e) Locale prefix with localised slugs** (`/de/pdf-zusammenfuegen/`, `/es/unir-pdf/`) (chosen).

**Who translates**
- Agency or freelance translators: rejected by D-07 (no budget).
- Machine translation without review: fails the "native-quality SEO copy" bar.
- **Claude, with a defined workflow and automated checks (chosen, D-07).**

## 3. Decision

1. **Every public URL is locale-prefixed:** `/{locale}/{localised-tool-slug}/`, `/{locale}/convert/{from}-to-{to}/`, `/{locale}/guides/{slug}/` ([PRD §6.7](../../PRD.md#67-seo-requirements-plat-08-plat-13), [design.md §3](../../design.md#3-information-architecture)). Lowercase, hyphenated, trailing slash always.
2. **Localised slugs** live in `packages/i18n/slugs/{locale}.json`, mapping tool ID → slug (`ORG-01` → `merge-pdf` / `unir-pdf` / `pdf-zusammenfuegen`). Locales are defined in `packages/i18n/locales.json` (code, own-language name, `dir`, font script, launch wave). Adding a locale is data plus content, no code ([architecture §6.11](../../architecture.md#611-i18n-and-seo-rendering-pipeline-plat-07-plat-08-plat-13)).
3. **Every page** has `<html lang dir>`, a canonical URL and the full reciprocal `hreflang` cluster plus `x-default`, checked in CI.
4. **The root `/`** is a static page with a crawlable list of language links, marked as `x-default`. For people, a tiny inline script (allowed by CSP hash, ADR-0001) sends them to their **saved** locale; without one it only **suggests** the best match from `navigator.languages` and redirects nowhere (amended in P1-29, §6 question 3). There are no IP-based redirects.
5. **The language switcher** keeps the page: `/de/pdf-zusammenfuegen/` ↔ `/en/merge-pdf/` ([design.md §9](../../design.md#9-multi-language-design-rules)).
6. **Slug changes never break links.** Renaming a slug adds an entry to `redirects.json`, which generates 301 rules in `_redirects`. `pnpm seo:check` fails if a slug changed without a redirect ([Development.md §4.3](../../Development.md#43-seo-rules-for-public-pages)).
7. **v1.0 locales (D-05):** EN, ES, FR, DE, PT-BR, AR, HI, ZH-Hans, JA. The build fails on a missing translation for these nine; other locales fall back to English with a warning. RTL is tested with AR at v1.0 and HE in v1.1.
8. **Translations by Claude (D-07)**, following the [PRD §6.5](../../PRD.md#65-accessibility-and-internationalisation) workflow for every locale:
   1. Write the locale's SEO copy (titles, descriptions, FAQ, how-to) for that language's search terms, from a per-locale keyword brief, rather than translating English word for word.
   2. Translate UI strings with the per-locale glossary (`packages/i18n/glossary/{locale}.json`) and style guide (formality, e.g. `usted`/`tú`, `Sie`/`du`, honorifics for JA and HI), keeping ICU placeholders intact.
   3. A **separate review pass** for fluency, terminology, tone and length, with **back-translation** of titles, descriptions and any legal or privacy wording.
   4. Automated checks: `i18n:check` (placeholders, plurals, missing keys), overflow tests with real strings, `seo:check` (length limits).
   5. A translation memory so that when English changes, only the changed strings are re-translated.
   6. Uncertain terms are flagged in the PR, not guessed. An optional native spot-check of about 10% of pages per locale (privacy and legal wording first) is recommended but not a release blocker; each PR records whether one happened.

## 4. Consequences

**Good**
- Each locale ranks for its own terms, with one static page per tool per locale and clean `hreflang` clusters.
- Adding a locale is data and content only, which keeps the v1.1 wave cheap in code.
- Slug renames are safe by construction (redirect map plus CI check).
- No translation budget is needed, and translations stay in the repo next to the code that uses them.

**Bad**
- **Page count multiplies.** About 130 tools plus format and guide pages × 9 locales at v1.0 and 18 later means thousands of pages and files. Cloudflare Pages allows about 20,000 files per deployment on the Free plan (Inferred, [memory.md](../../memory.md)), so the file count must be checked before each locale wave.
- **Cloudflare `_redirects` has limits** on the number of rules (in the order of 2,000 static and 100 dynamic redirects, Inferred from prior knowledge). Slug churn across 18 locales must stay well inside them; `seo:check` should count the rules.
- **No human translator is in the loop by default.** Quality rests on the workflow and checks; mistakes in legal or privacy wording are the main risk, which is why back-translation targets those strings and the native spot-check prioritises them.
- More content to maintain: every EN change to SEO copy triggers delta re-translation into eight (later seventeen) locales.

## 5. Follow-ups
- **P1-19:** i18n framework, `locales.json`, slug maps, switcher, pseudo-locales `en-XA` and `ar-XB`, `i18n:check`.
- **P1-29:** canonical and hreflang generation, sitemaps, `redirects.json` → `_redirects`, the root `/` page.
- **P1-32:** `seo:check` (including a redirect-rule count) and Lighthouse CI on LTR, RTL and CJK templates.
- **P1-33:** glossary, style guide, translation memory, review checklist, keyword briefs; ES first.
- **P12-01:** the remaining v1.0 locales. **P12-02:** SEO audit per locale.

## 6. Open questions

Questions 1 and 2 were answered in P1-19 (2026-12-14); question 3 in P1-29 (2026-12-18).

1. **Slug script for non-Latin locales. Answered in P1-19: ASCII English slugs for AR, HI, ZH-Hans and JA** (`"slugs": "english"` in `locales.json`; those locales have no `slugs/{code}.json`). Latin-script locales get localised slugs written in ASCII, with diacritics transliterated (`pdf-zusammenfuegen`, not `pdf-zusammenfügen`); `i18n:check` enforces `^[a-z0-9]+(-[a-z0-9]+)*$` for every slug.
   - *Options:* (a) native script (`/ar/دمج-pdf/`), (b) transliteration (`/hi/pdf-jodein/`), (c) English (`/ar/merge-pdf/`).
   - *Why (c):* native-script URLs are percent-encoded whenever they are copied into chat, email or code (`/ar/%D8%AF%D9%85%D8%AC-pdf/`), which makes shared links long and opaque; how Cloudflare Pages, `_redirects` and `_headers` handle non-ASCII paths is untested (Inferred risk). Transliterations are rarely what people type into search for these scripts, so (b) has (a)'s cost in readability without its search benefit (Inferred). The local search terms still appear where they matter most: title, H1, description and body are written in the locale's language and script (§3 point 8.1). How much the URL words themselves weigh in ranking is not verified.
   - *Reversible:* switching a locale to (a) or (b) later is a `locales.json` change plus `slugs/{code}.json`, with one `redirects.json` entry per tool once pages are published. At about 130 tools × 4 locales that is about 520 rules against Cloudflare's 2,000-rule limit (Inferred, §4), so the cheap time to revisit is **before P12-01 publishes those locales**. The P1-33 keyword briefs are the evidence to use; the owner can overturn this before then ([still-open.md](../../still-open.md) §1).
2. **Locale codes in URLs vs `hreflang`. Answered in P1-19:** each `locales.json` entry has `code` (BCP 47, e.g. `pt-BR`, `zh-Hans`), used for `<html lang>`, i18next and `Intl`; `hreflang`, equal to `code`; and `segment`, the URL prefix, which is `code` in lowercase (`/pt-br/`, `/zh-hans/`). `i18n:check` enforces both equalities. **Verified** against Google's documentation ("Tell Google about localized versions of your page", read 2026-12-14): `hreflang` takes an ISO 639-1 language with an optional ISO 3166-1 Alpha-2 region, a script can be given in ISO 15924 form (`zh-Hans`, `zh-Hant` are its examples), and the value is case-insensitive. The pseudo-locales `en-XA` and `ar-XB` are never in a production build, so they never appear in `hreflang`.
3. **The root redirect and crawlers. Answered in P1-29: redirect only on a saved choice; otherwise suggest, never redirect.**
   - *The question:* design.md §3 says `/` "redirects" to the best locale; PRD §6.7 says `/` "uses `Accept-Language` for humans and serves an `x-default` page". A static host can't read `Accept-Language` without a server function, so architecture §6.11 uses `navigator.languages` in an inline script. A crawler that runs that script could be redirected too, and the `x-default` page would then be indexed as a redirect rather than as the chooser.
   - *Evidence:* Google's "Fix Search-related JavaScript problems" page (read 2026-12-18) says the Web Rendering Service follows "server and client redirects, same as a regular browser", and that it "does not retain state across page loads": "Local Storage and Session Storage data are cleared across page loads", and so are cookies. **Verified** against that page. So a `navigator.languages` redirect would be followed by Googlebot (which reports its own language), while a redirect that needs a value saved on an earlier visit can never fire for it. Other crawlers that render JavaScript behaving the same way is **Inferred**.
   - *Options:* (a) redirect on `navigator.languages` (the original §3 point 4): fast for people, but crawlers that render JS may index `/` as a redirect; (b) **redirect only on an explicit saved choice, and only suggest the browser's language** (chosen); (c) no script: always the chooser.
   - *Decision (b):* `apps/web/src/site/root-boot.js`, inlined on `/` only (one more CSP hash, ≤ 1 KiB gzip, allowed byte for byte by `pnpm size`). If `localStorage["anypdf.locale"]` names a locale that has a link on the page, it `location.replace`s to that locale's home. Otherwise it un-hides one pre-rendered suggestion ("Continue in Deutsch", written in that language) above the full list, chosen from `navigator.languages` by exact segment and then by primary language. Nothing moves without a saved choice, so the page crawlers see is always the chooser. The choice is saved by a delegated click listener in the theme boot script on every page, for any link with `data-locale-link` (the header and footer switchers and the root list): picking a language *is* the explicit choice. A first visit costs one extra click compared with (a).
   - *x-default:* in the home cluster `x-default` is `/`. In every other cluster it is the English page: the chooser is not a version of a tool page, and English is the source locale. Pseudo-locale pages are `noindex` and in no cluster.
   - *Still to do:* Settings → Language with "Follow browser", which clears the saved choice, is P1-18. PRD §6.7, design.md §3 and architecture §6.11 were aligned with this decision in P1-29.

## 7. Implementation notes (P1-19)

- `packages/i18n` ([README](../../packages/i18n/README.md)): `locales.json`, catalogues in `locales/{code}/{namespace}.json` (ICU MessageFormat, namespaces `common`, `pages`, `tools`, `app`), `slugs/{code}.json`, i18next + i18next-icu as the one formatter for Astro pages and React islands, `Intl` helpers, and `pnpm i18n:check`.
- Each `locales.json` entry has a `translation` status. Until P12-01 the eight non-English v1.0 locales are `pending`: missing keys fall back to English with a build warning. Setting a locale to `complete` makes every missing key an `i18n:check` error, which is how §3 point 7 ("the build fails on a missing translation") is enforced per locale.
- Pseudo-locales `en-XA` and `ar-XB` are generated from English at load time and built only with `ANYPDF_PSEUDO_LOCALES=1` (the e2e build).
- The two localised slugs in the repo (`es` `unir-pdf`, `de` `pdf-zusammenfuegen`) are this ADR's own examples, so the switcher can be tested across different slugs. P1-33's keyword briefs may change them; before launch that needs no redirect.

## 8. Implementation notes (P1-29)

- **Origin:** every absolute URL comes from `SITE_ORIGIN` in `apps/web/src/site/site-config.ts`, a placeholder (`https://anypdf.invalid`) until D-03; the build warns while it is.
- **Head:** `BaseLayout` takes a typed `seo` prop (`src/site/seo.ts`). Canonical and hreflang are generated from the page's `RouteRef` through `alternates.ts`, never written by hand; `noindex` pages get neither.
- **Checked on every build:** `apps/web/scripts/seo.ts` reads every built page and fails on a missing or wrong canonical, a non-reciprocal or incomplete hreflang cluster, a missing `x-default`, an indexable app or `/dev/` route, or invalid JSON-LD; then writes the per-locale sitemaps and `_redirects` from `packages/i18n/redirects.json` (§3 point 6), checking each rule against the built pages.
- `robots.txt` and `llms.txt` are Astro endpoints (`src/site/crawl-files.ts`).

4. **Digits for Arabic. Answered 2026-12-19 by the product owner: Western (Latin) digits 0–9.** `locales.json` pins `"numbering": "latn"` for `ar`, so every `Intl` formatter and ICU message gets `ar-u-nu-latn` (`formattingLocale()`, packages/i18n/README.md), and the build and every browser print the same digits (the pin was added on 2026-12-18 after WebKit printed Arabic-Indic digits and broke hydration). Hindi also uses `latn`, the current setting; it wasn't decided separately.
