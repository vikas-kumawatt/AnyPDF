# Benchmark results

`pnpm bench` writes `<date>.json` (schema in `bench/src/harness/types.ts`) and a self-contained `<date>.html` report here. Results are gitignored: CI keeps the nightly run as a build artifact.

Competitor comparisons are done by hand with public sample files only, because competitor tools upload files (PRD.md, quality targets). When one is recorded, commit it here as a Markdown file that names the corpus version, the date, the tool and its version.
