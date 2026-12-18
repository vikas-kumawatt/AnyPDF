# Deploying AnyPDF to Cloudflare Pages

as_of: 2026-12-09 · Task: P0-08 · Decision: D-02 (Cloudflare Pages) · Related: [PRD §6.3](../../PRD.md#63-privacy-and-security), [PRD §6.7](../../PRD.md#67-seo-requirements-plat-08-plat-13), [architecture §7, §8, §10](../../architecture.md#7-pwa-and-offline)

AnyPDF is a folder of static files. Cloudflare Pages serves it and sets the response headers that the app depends on: COOP/COEP (multithreaded WASM), the strict CSP, and the caching rules.

> **Source labels.** This guide was written without access to the Cloudflare dashboard or the Cloudflare docs site (blocked by the session's network allow-list). The Cloudflare behaviour it describes is **Inferred** from prior knowledge unless marked **Verified**. Section 5 lists the checks that confirm it on the first preview deploy.

## 1. Files

| File | Source (since P1-01) | In the build output |
|---|---|---|
| `_headers` | `apps/web/public/_headers` | Astro copies it to `apps/web/dist/_headers`; `apps/web/scripts/postbuild.ts` then adds the inline script and style hashes to the CSP. Edit the source, never `dist/` |
| `_redirects` | `packages/i18n/redirects.json` | Generated into `apps/web/dist/_redirects` by `apps/web/scripts/seo.ts` (P1-29), which checks every rule against the built pages; never edit the generated file |

Cloudflare reads both files **only from the root of the build output directory**. A copy anywhere else does nothing.

## 2. Project settings (Workers & Pages → Create → Pages → Connect to Git)

| Setting | Value | Why |
|---|---|---|
| Repository | `vikas-kumawatt/AnyPDF` | |
| Production branch | `main` | |
| Framework preset | None | The build is driven by Turborepo, not a preset |
| Root directory | `/` (repository root) | pnpm workspace and lockfile live at the root |
| Build command | `pnpm build` | Runs `turbo run build`: `wasm:build pdfium` (downloads the pinned PDFium npm tarball from registry.npmjs.org and checks its sha256; cached after the first build) → `tokens:build` → `i18n:check` → `astro build`, which copies the engine into `dist/engines/pdfium/` with content-hashed names (architecture §7, P1-08) |
| Build output directory | `apps/web/dist` | |
| Build system version | v3 (latest) | Needed for Node 22 and current pnpm |

### Environment variables (Production **and** Preview)

| Variable | Value | Why |
|---|---|---|
| `NODE_VERSION` | `22.23.4` or later 22.x | `package.json` has `engines.node >= 22.23.4` (required by Astro 7, P1-01) and `.npmrc` has `engine-strict=true`, so an older Node fails the install. The build image also reads `.node-version` (`22`), but setting the exact version avoids getting an older 22.x |
| `PNPM_VERSION` | `10.28.0` | Must match `packageManager` in `package.json`. The build image detects pnpm from `pnpm-lock.yaml`, and this variable pins its version |
| `ASTRO_TELEMETRY_DISABLED` | `1` | Stops the Astro CLI sending anonymous usage data during the build (CI sets the same; `turbo.json` passes it through) |

No secrets are needed: the build makes no network calls apart from installing packages.

### Limits that affect the design

| Limit (Inferred, check the current plan) | Effect on AnyPDF |
|---|---|
| **25 MiB per file** | Large engines (LibreOffice WASM ~75 MB, other large packs) **must be split into chunks under 25 MiB** and joined again by the pack loader, with a sha256 check per chunk and for the whole file (architecture §7) |
| 20,000 files per deployment (Free plan) | ~2,000–3,500 HTML pages plus assets and OG images fits. Check the count again before adding v1.1 locales |
| `_headers`: 100 rules, 2,000 characters per line | Keep the CSP on one line, and keep it short when the build adds script hashes |
| `_redirects`: 2,000 static and 100 dynamic rules | Slug renames × locales stay far below this. Use static rules only |

## 3. Preview deployments

- Every push to a branch other than `main` builds a **preview** at `https://<commit-hash>.<project>.pages.dev` and a stable alias `https://<branch>.<project>.pages.dev` (branch names are slugified).
- Previews use the same `_headers`, so COOP, COEP and CSP can be tested before merging. The `https://:project.pages.dev/*` rule adds `X-Robots-Tag: noindex` to every `pages.dev` URL. The production `pages.dev` alias is also noindexed, because the public site will be served from the custom domain (D-03).
- *Settings → Builds & deployments → Preview branch control* can limit previews to some branches if build minutes run short.
- CI-driven deploys (`wrangler pages deploy apps/web/dist`) are an option for P0-06. They need a Cloudflare API token, which goes only in the GitHub Actions secret store, never in the repo. Git integration (above) needs no token and is enough until then.

## 4. What the headers do

| Path | Headers | Purpose |
|---|---|---|
| `/*` | COOP `same-origin`, COEP `require-corp`, CORP `same-origin` | Makes `crossOriginIsolated` true, so `SharedArrayBuffer` works for multithreaded WASM. Every resource is same-origin, so `require-corp` blocks nothing we load |
| `/*` | `Content-Security-Policy` (below) | PRD §6.3 / architecture §8 |
| `/*` | `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` | Hardening. `X-Frame-Options` repeats `frame-ancestors 'none'` for old browsers |
| `/*` | `Permissions-Policy: camera=(self), …=()` | Camera for Scan to PDF on our own origin only. Everything else is off |
| `/*` | `Cache-Control: no-cache` | HTML (and anything not listed below) always revalidates, so a deploy is picked up immediately |
| `/_astro/*`, `/engines/*`, `/packs/*` | `Cache-Control: public, max-age=31536000, immutable` | Content-hashed or versioned file names only. Never put an unhashed file in these folders |
| `/packs/:name/manifest.json` | `no-cache` | Pack manifests change in place |
| `/*.wasm` | `Content-Type: application/wasm` | `WebAssembly.instantiateStreaming` requires this exact type |
| `/sw.js`, `/manifest.webmanifest` | `no-cache` (`no-store` for the service worker) | Service-worker updates must not be held back by HTTP caching |
| `/:locale/workspace/*`, `/:locale/viewer/*`, `/:locale/workflows/*`, `/:locale/settings/*` | `X-Robots-Tag: noindex` | App-only routes (PRD §6.7, design.md §3). The pages also carry `<meta name="robots" content="noindex">` |

### CSP

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:;
font-src 'self'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; object-src 'none';
frame-ancestors 'none'; base-uri 'self'; form-action 'self'; require-trusted-types-for 'script'
```

What it means for the code:
- **Inline scripts and styles need hashes.** Astro emits small inline scripts (the island hydration runtime and one per `client:*` directive; later the locale redirect on `/`, architecture §6.11) and one inline `<style>` for `astro-island`. `apps/web/scripts/postbuild.ts` (run by `pnpm build`) hashes them and writes the `'sha256-…'` sources into `script-src` and `style-src` in `dist/_headers`. Never use `'unsafe-inline'` or `'unsafe-eval'`. JSON-LD blocks don't execute and need no hash.
- **No `style=""` attributes in the HTML.** The post-build step fails the build if one appears (ADR-0001 §6). Bundled CSS is never inlined (`build.inlineStylesheets: 'never'`). Setting `element.style` from JS is not affected.
- **Locally:** `pnpm build && pnpm preview` serves `apps/web/dist` on `http://127.0.0.1:4321/` with the headers from `dist/_headers` (`apps/web/scripts/serve.ts`, a small reader of the rules above). The e2e suite runs against it, and fails any test whose browser requests another origin (`e2e/fixtures.ts`, P1-05).
- **Dev server (P1-05):** `pnpm dev` sends the same headers, read from `apps/web/public/_headers` on every request with the same reader, so COOP/COEP, Trusted Types and `connect-src 'self'` apply while developing. The CSP differs in two ways only, listed in `DEV_CSP_RELAXATIONS` (`apps/web/scripts/lib/dev-headers.ts`):
  - `style-src 'self' 'unsafe-inline'`: Vite serves CSS in dev as `<style>` elements and rewrites them on every hot update, so no hash can match;
  - `script-src` gets a `'sha256-…'` hash for each inline script of the HTML response being served, as `postbuild.ts` does for the build.

  Vite's hot-update WebSocket is same-origin, so `connect-src 'self'` covers it. The plugin is `apply: 'serve'`, so it never runs in `astro build`, and `postbuild.ts` fails the build if the CSP contains `'unsafe-inline'`, `'unsafe-eval'`, `'unsafe-hashes'`, a scheme (`https:`, `wss:`…) or a wildcard, or lacks `require-trusted-types-for 'script'` (`assertProductionCsp`). Tests: `apps/web/scripts/lib/dev-headers.test.ts`, `csp.test.ts` and `e2e/dev-headers.spec.ts` (runs `astro dev` and compares its headers with the built site's).
- **No `fetch()` of `blob:` or `data:` URLs** (`connect-src 'self'`). Pass `File`, `ArrayBuffer` or streams to workers and engines. `blob:` is allowed for images (previews) and workers.
- **Trusted Types.** `innerHTML` and similar sinks only accept `TrustedHTML`. Libraries that write HTML strings (check pdf.js text and annotation layers, and the Astro island runtime) need a named policy or a different API. Enforced in Chromium-based browsers. If a policy-name allow-list is wanted later, add a `trusted-types` directive.

## 5. Verifying a deploy

Run these against the preview URL (`$URL`) after the first deploy, and again whenever `_headers` changes.

1. Headers on an HTML page:
   ```bash
   curl -sI "$URL/" | grep -iE 'cross-origin|content-security|permissions-policy|referrer|x-content-type|x-frame|cache-control|x-robots'
   ```
   Expect COOP `same-origin`, COEP `require-corp`, the full CSP (with its `'sha256-…'` sources) **exactly once** (a second CSP header means two rules matched and both policies apply), and `cache-control: no-cache`.
2. Hashed asset caching (take any file name from `dist/_astro/`):
   ```bash
   curl -sI "$URL/_astro/<file>.js" | grep -i cache-control
   ```
   Expect only `public, max-age=31536000, immutable`, with no `no-cache` joined on. If both appear, the `! Cache-Control` detach did not work and the rules need restructuring.
3. WASM type:
   ```bash
   curl -sI "$URL/engines/<file>.wasm" | grep -i content-type
   ```
   Expect exactly `content-type: application/wasm`. If the value is repeated (`application/wasm, application/wasm`), remove the `/*.wasm` rule, because Pages already sets the type.
4. Service worker:
   ```bash
   curl -sI "$URL/sw.js" | grep -i cache-control
   ```
5. In the browser (DevTools console on the preview):
   ```js
   crossOriginIsolated            // must be true
   typeof SharedArrayBuffer       // "function"
   ```
   Then check the console for CSP or Trusted Types violations while you open a tool, load a PDF and run it. Each violation is either fixed in code or recorded as a decision. Never fix it by loosening the CSP without a PRD change.
6. Clickjacking check: embedding the page in an `<iframe>` on another origin must fail.
7. App routes are noindexed and public pages are not (checks that `:locale` placeholders and the trailing `*` match `/{locale}/workspace/` on Pages, which is Inferred):
   ```bash
   curl -sI "$URL/en/workspace/" | grep -i x-robots-tag    # noindex (twice on pages.dev: the pages.dev rule adds one)
   curl -sI "$URL/en/merge-pdf/" | grep -ic x-robots-tag   # 0 on the custom domain
   ```

P0-08's acceptance criterion (`crossOriginIsolated === true` on the preview deploy, phase.md) is met once step 5 passes on a real preview.

## 6. Not covered here

- Custom domain, DNS and HSTS (`Strict-Transport-Security`): after D-03 picks a domain. `*.pages.dev` is already HTTPS-only.
- The CI deploy job and production promotion: P0-06.
- The `robots.txt` and sitemap generators: P1-01 / PLAT-08 (PRD §6.7).
