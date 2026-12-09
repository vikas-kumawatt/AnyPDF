<!-- PR title: include the task ID, e.g. "feat(split): add split by file size [P2-05]". -->

## Task

Task ID: <!-- e.g. P2-05 -->

## Summary

<!-- What changed and why. Note if a feature was inspired by PDFCraft behaviour (no code copied). -->

## Screenshots

<!-- UI changes: light, dark, RTL and the long-text pseudo-locale. Synthetic or public-domain documents only. Write "n.a." if there is no UI change. -->

## Definition of Done ([Development.md §7](https://github.com/vikas-kumawatt/AnyPDF/blob/main/Development.md#7-definition-of-done-per-tool-or-feature))

<!-- Tick what applies. For items that don't apply to this PR, write "n.a." and why. -->

- [ ] Meets the PRD requirements for its ID, including the common requirements R-C1..R-C12.
- [ ] Runs in a worker, cancellable, reports progress, UI responsive (no main-thread task over 50 ms during the job).
- [ ] Works in batch mode and as a workflow step (if `batchable` / `workflowable`).
- [ ] Unit tests (≥ 80% line coverage for `run.ts`) and an e2e happy path, both green on Chromium, Firefox and WebKit.
- [ ] Every PDF output passes `qpdf --check`. Lossless tools have a pixel-diff test.
- [ ] `preserves` flags asserted in tests.
- [ ] Benchmark entry added (if quality-relevant) with no regression compared with the last release.
- [ ] Accessibility: axe clean, keyboard path tested, labels translated.
- [ ] Error states mapped to friendly messages.
- [ ] No literal visual values. Token lint passes, and the UI was checked in light, dark, RTL and the long-text pseudo-locale.
- [ ] No literal strings. EN strings present, launch-locale translations present or queued (build blocks release without them), localised slugs added.
- [ ] SEO content written for every launch locale. `pnpm seo:check` is clean, and Lighthouse SEO = 100 / Performance ≥ 95 on the tool page.
- [ ] Bundle budget respected (engine loaded lazily if over 100 KB).
- [ ] tasks.md updated, and memory.md updated if anything was learned.

## Benchmark delta

<!-- Quality-relevant changes: before/after numbers from `pnpm bench` (link the report). Otherwise "n.a.". -->

## Checks

- memory.md updated? <!-- yes / no -->
- Native spot-check done? <!-- yes / no / n.a. (translation PRs: record whether a native speaker checked the locale) -->
- `pnpm check` and `pnpm format:check` pass locally? <!-- yes / no -->
