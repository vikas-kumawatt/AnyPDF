# End-to-end tests

Playwright tests against the built site (`playwright.config.ts`). The commands are in [README.md](../README.md#commands) and how CI runs them is in [Development.md §15](../Development.md#15-continuous-integration).

## Timing tests (`@perf`)

Tests that measure time (so far the viewer's 1,000-page acceptance in `viewer.spec.ts`) are tagged `@perf`. `playwright.config.ts` leaves them out of the browser projects and runs them in `chromium-perf`, `firefox-perf` and `webkit-perf`, which depend on the browser projects: they start only after every other test has passed, one browser at a time, so no parallel test competes for the CPU. If a functional test fails, they are reported as "did not run". To run them alone: `pnpm exec playwright test --project=<browser>-perf --no-deps` (with `--repeat-each`, add `--workers=1`, or the repeats run in parallel).

## Screenshot baselines

`toHaveScreenshot` baselines (`*.spec.ts-snapshots/*-chromium-linux.png`, so far only `ui.spec.ts`) are made and checked in the **official Playwright Docker image** pinned in [`docker/image.json`](docker/image.json). The CI job "E2E (chromium)" runs in that image, and `pnpm test:e2e:docker` runs the suite in it locally. The same image means the same system fonts, font rasteriser settings and Chromium build, so the comparison needs no tolerance: any pixel that changes is a real change.

Why not the bare runner or a looser threshold: baselines made in a Claude cloud container failed on the GitHub runner (run 50266711619, 2026-12-18) because the same self-hosted fonts were rasterised with different glyph advances (text moved by up to a few pixels across a whole row) and the container had JetBrains Mono installed while the runner didn't. A `maxDiffPixelRatio` big enough to hide that (about 1% of each image) would also hide a real change to a label or a border.

After a deliberate visual change:

```bash
pnpm test:e2e:snapshots
```

This rewrites only the baselines that differ (`--update-snapshots=changed`). Look at every changed image before committing. Any Playwright arguments work with the general runner, for example to rewrite every baseline of one file:

```bash
pnpm test:e2e:docker e2e/ui.spec.ts --update-snapshots=all
```

`e2e/docker/run.sh` copies the working tree into the container (without `node_modules`, `.git` and build outputs), installs the dependencies there for Linux, runs Playwright and copies back only `e2e/*-snapshots/`, `playwright-report/` and `test-results/`, so it works from macOS and Windows too and never touches your own `node_modules`. The pnpm store is kept in the Docker volume `anypdf-e2e-pnpm-store`. Behind a TLS-intercepting proxy, set `NODE_EXTRA_CA_CERTS` to its CA file and the script passes it in.

**Upgrading Playwright:** change `@playwright/test` in `package.json`, then the tag and digest in `docker/image.json` and in the `e2e-chromium` job of `.github/workflows/ci.yml` (`docker pull mcr.microsoft.com/playwright:v<version>-noble` prints the digest), then run `pnpm test:e2e:snapshots` and review the images. `tools-cli/src/e2e-image.test.ts` fails if the three disagree.

**No system fonts in snapshots:** `ui.spec.ts` checks that every text node in the catalogue is drawn in a bundled font (`packages/tokens/fonts`). The pseudo-locale only uses accented letters the bundled fonts cover (`packages/i18n/src/pseudo.ts`). The one exception is `font.code`: JetBrains Mono isn't bundled yet, so code text uses the image's monospace ([still-open.md](../still-open.md)).
