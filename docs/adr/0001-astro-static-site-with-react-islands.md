# ADR-0001: Astro static site with React islands

- **Status:** Accepted (2026-12-09). Revises the earlier "Vite SPA" choice, which was never built.
- **Task:** P0-10 · **Related requirements:** PLAT-07, PLAT-08, PLAT-13 (PRD §6.7) · **Related ADRs:** [ADR-0008](0008-locale-urls-slugs-and-translation.md) (URLs), [ADR-0007](0007-design-tokens-monochrome-fonts.md) (styling)
- **Decided by:** the product owner's "SEO heavy" requirement, which raised PLAT-07 and PLAT-08 to P0; recorded in [memory.md](../../memory.md) (2026-12-09, "SEO at P0 moved the build from a Vite SPA to Astro static + React islands")

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet tested. This ADR was written before any app existed; §6 records what P1-01 (2026-12-14, Astro 7.5.1, React 19.3.1) measured on the first build. Statements elsewhere stay Inferred unless §6 says otherwise.

---

## 1. Context

AnyPDF is a static PWA with no server ([PRD §1.1](../../PRD.md#11-what-fully-local-no-cloud-no-server-means)): the deployable is a folder of files on Cloudflare Pages (D-02). Two requirements pull in different directions:

- **The tools are heavy client apps.** Viewer, editor, workspace and workflow builder need React, workers and WASM, and behave like a single-page app.
- **SEO is P0** ([PRD §6.7](../../PRD.md#67-seo-requirements-plat-08-plat-13)). About 130 tools, plus format pages and guides, across 9 locales at v1.0 (D-05) and 18 after v1.1, is roughly 2,000–3,500 indexable pages ([architecture §3](../../architecture.md#3-tech-stack)). Every one must be static HTML with its full content visible without JavaScript, and must hit LCP ≤ 2.0 s, INP ≤ 200 ms, CLS ≤ 0.05 at p75 on mobile, Lighthouse SEO = 100 and Performance ≥ 95.

The first plan was a Vite SPA. That was written before SEO became P0, and it was revised on 2026-12-09.

## 2. Options considered

### (a) Vite + React SPA (the original plan)
- One `index.html`, client-side routing, everything rendered in the browser. Simple, fast to develop, fits the "app" half well.
- Public pages would be empty shells until JS runs. Crawlers that don't run JS see nothing, and those that do index late. Adding a pre-render step (a headless browser snapshotting each route) gives HTML, but the page still ships and hydrates the whole SPA bundle, which costs LCP and INP on mobile (Inferred).
- Rejected because PRD §6.7 requires static HTML with zero required JS for content.

### (b) Next.js with static export
- Mature React framework; `output: 'export'` produces static files. PDFCraft is built on Next.js 15 (Verified, [PRD §4.1](../../PRD.md#41-sources-and-confidence)).
- In static export, the server features (middleware, ISR, image optimisation, route handlers) are unavailable, so we would carry a framework designed around a server while using its static subset (Inferred).
- Pages still hydrate as a full React tree by default; making content zero-JS means fighting the framework with React Server Components boundaries, which are a server-first model (Inferred).
- The docs record this option only by name; the reasoning above is reconstructed for this ADR (Inferred).

### (c) Astro static output with React islands (chosen)
- Pre-renders every route to plain HTML at build time and **ships no JavaScript by default**. Interactive parts are React components marked as islands, hydrated on their own.
- File-based routes with `getStaticPaths()` over locale × tool / format pair / guide generate the whole public site ([architecture §3](../../architecture.md#3-tech-stack), [§6.11](../../architecture.md#611-i18n-and-seo-rendering-pipeline-plat-07-plat-08-plat-13)).
- Vite underneath, so Vite plugins and the PWA plugin (`@vite-pwa/astro`, Workbox) still apply.
- Content Collections (typed Markdown/MDX frontmatter per locale) for tool copy, FAQs, guides and format pages.
- Output is still a folder of static files: no server, nothing changes for hosting.

### (d) Hand-rolled static generator plus a separate SPA
- Rejected without detailed study: two build systems, two routers and duplicated layout code, for what Astro gives as one (Inferred).

## 3. Decision

1. **The site is built with Astro, `output: 'static'`, with React 19 islands.** Every public page (tool × locale, format pages, guides, FAQ, about, privacy, licences) is pre-rendered HTML whose content does not depend on client JS.
2. **Island hydration strategy** ([architecture §6.11](../../architecture.md#611-i18n-and-seo-rendering-pipeline-plat-07-plat-08-plat-13)):
   - The `ToolApp` island hydrates with `client:idle`, or `client:visible` when it is below the fold. It takes the tool ID and locale as props.
   - The static HTML around it carries the H1, lead, steps, FAQ and related links, so the LCP element is text (design.md §10).
   - Other islands (`Workspace`, `Viewer`, `WorkflowBuilder`, `CommandPalette`) live in `apps/web/src/islands/` and hydrate only where used.
3. **App-only pages** (`/{locale}/workspace`, `/viewer`, `/workflows`, `/settings`) are Astro pages that mount a client-side React app with TanStack Router. They are `noindex` and disallowed in `robots.txt`.
4. **Build settings fixed now** (from P0-08, carried into P1-01): `build.format: 'directory'`, `trailingSlash: 'always'`, `build.inlineStylesheets: 'never'`.
5. **Public content never depends on client JS.** Heavy interactivity stays inside islands.

## 4. Consequences

**Good**
- Public pages are crawlable HTML with near-zero JS, which is the best starting point for the Core Web Vitals and Lighthouse budgets (Inferred; confirmed or refuted by Lighthouse CI in P1-32).
- One codebase and one router per concern: Astro for public pages, TanStack Router only inside `noindex` app pages.
- SEO metadata, hreflang, JSON-LD, sitemaps and OG images are generated at build time from content and tokens (P1-29, P1-30), with no runtime cost.
- Hosting is unchanged: static files, `_headers` and `_redirects` on Cloudflare Pages.

**Bad**
- **The strict CSP has to accommodate Astro's inline scripts.** Astro inlines small scripts (the island hydration runtime, and our locale redirect on `/`). With `script-src 'self'` and no hashes these are blocked, and a `<meta>` CSP cannot relax a header CSP because the browser enforces both ([memory.md](../../memory.md), 2026-12-09, Inferred). So:
  - a post-build step (P1-01) hashes every executable inline `<script>` in `dist/**/*.html` and writes the `'sha256-…'` values into `script-src` in `dist/_headers` ([architecture §8](../../architecture.md#8-security-architecture));
  - `'unsafe-inline'` is never added;
  - stylesheets are never inlined (`build.inlineStylesheets: 'never'`), because `style-src 'self'` has no hashes either;
  - the Astro island runtime and pdf.js must be checked for Trusted Types violations (`require-trusted-types-for 'script'`) in P1-01 and P0-03(a).
- The hash list grows with every distinct inline script. Cloudflare `_headers` lines are limited to 2,000 characters ([memory.md](../../memory.md), Inferred), so the number of distinct inline scripts must stay small.
- Build time grows with locales × pages; thousands of pages per build (Inferred; measure in P1-01 and P1-32).
- Two mental models for developers: static Astro components (no state, no hooks) and React islands. Islands can't share React context with each other; shared state goes through Zustand stores.
- Hydration timing (`client:idle`) means a file dropped in the first moments after load might land before the drop zone is live. The tool island needs a fallback (Inferred; checked in P1-13/P1-16).

## 5. Follow-ups
- **P1-01:** Astro site, layouts, client app shell; CSP hash step; build settings above; move `deploy/cloudflare/_headers` and `_redirects` to `apps/web/public/`.
- **P1-29:** `BaseLayout` with the typed `seo` prop, hreflang, JSON-LD, sitemaps.
- **P1-31:** Content Collections schemas.
- **P1-32:** Lighthouse CI on LTR, RTL and CJK templates, which turns the performance claims here from Inferred into Verified.
- **P1-05:** security headers in dev and prod, and the zero cross-origin requests guard.

## 6. Open questions
1. **Inline `<style>` and `style=""` attributes under `style-src 'self'`.** *Answered in P1-01, see below.* As far as we know, Astro adds a small inline `<style>` for its island elements (`astro-island { display: contents }`), and React components rendered to static HTML emit `style="…"` attributes for any `style` prop. `build.inlineStylesheets: 'never'` covers bundled CSS but probably not these. A header CSP with `style-src 'self'` blocks both (Inferred, not tested). P1-01 should check the built HTML for inline styles and either hash them into `style-src` (`'unsafe-hashes'` for attributes), or keep `style` props out of server-rendered islands. This doesn't change the decision; it adds work to P1-01 next to the script hashes.

   **Answer (P1-01, 2026-12-14). Verified** on the built site (Astro 7.5.1, @astrojs/react 7.1.10, React 19.3.1) by grepping `apps/web/dist/**/*.html` and by the e2e suite under the production headers in Chromium (`e2e/site.spec.ts`):
   - **Inline `<style>`:** Astro emits exactly one, `astro-island,astro-slot,astro-static-slot{display:contents}`, on every page with an island. Bundled CSS is external (`build.inlineStylesheets: 'never'`).
   - **`style=""` attributes:** none. React only emits one for a `style` prop, and the shell uses none.
   - **Inline scripts:** three distinct ones: the island runtime (`astro-island` custom element), plus one per hydration directive in use (`client:idle`, `client:only`). Pages without islands have no script at all.
   - **Decision:** the post-build step (`apps/web/scripts/postbuild.ts`) hashes every inline `<style>` into `style-src` and every executable inline `<script>` into `script-src` of `dist/_headers`. A `<style>` element hash needs no `'unsafe-hashes'`. **`style=""` attributes are not allowed**: the step fails the build if one appears, so `'unsafe-hashes'` never enters the CSP. Keep `style` props out of server-rendered React; setting `element.style` from JS after hydration is unaffected. `base.css` repeats the `display: contents` rule so layout does not depend on the inline one.
   - **Trusted Types:** the island runtime and TanStack Router hydrate and navigate under `require-trusted-types-for 'script'` with no violation in Chromium (the runtime only reads `innerHTML`). Firefox and WebKit are covered by the CI e2e matrix, not yet observed in a real run.
   - **CSP line length:** 545 characters with the four hashes, well under Cloudflare's 2,000. The step fails the build above 2,000.
   - **Build time:** 137 pages (9 locales) build in about 1.1 s in the cloud container. Extrapolating to ~3,000 pages gives tens of seconds (Inferred; measure again in P1-32).
