# Architecture decision records

An ADR records one significant decision: the context, the options we weighed, what we chose and what it costs. Development.md §4 requires one for any significant decision.

## Index

| No. | Title | Status | Date |
|---|---|---|---|
| [0001](0001-astro-static-site-with-react-islands.md) | Astro static site with React islands (revised from a Vite SPA) | Accepted | 2026-12-09 |
| [0002](0002-pdfium-primary-engine-pdfjs-text-layer.md) | PDFium WASM as the primary engine, with the viewer text layer built from PDFium (revised from "pdf.js for the viewer text layer") | Accepted, revised (P0-03 [spike report](../spikes/P0-03-engine-spikes.md)) | 2026-12-10 (proposed 2026-12-09) |
| [0003](0003-licence-and-engine-policy.md) | AnyPDF licence and engine licence policy (D-01) | Accepted | 2026-12-09 |
| [0004](0004-opfs-first-file-storage.md) | OPFS-first file storage | Accepted | 2026-12-09 |
| [0005](0005-own-layout-engine-for-pdf-to-office.md) | Our own layout engine for PDF → Office | Accepted | 2026-12-09 (direction first recorded 2026-12-07) |
| [0006](0006-never-execute-pdf-javascript.md) | Never executing PDF JavaScript | Accepted | 2026-12-09 |
| [0007](0007-design-tokens-monochrome-fonts.md) | Design tokens as the single source of visual values; monochrome UI; Playfair Display + Instrument Sans | Accepted | 2026-12-09 |
| [0008](0008-locale-urls-slugs-and-translation.md) | Locale-prefixed URLs with localised slugs; v1.0 locales; translation workflow | Accepted | 2026-12-09 |
| [0009](0009-service-worker-and-precache.md) | Service worker, precache scope and update flow | Accepted | 2026-12-16 |

## How to write an ADR

1. **File name:** `NNNN-kebab-title.md`, using the next free number. Numbers are never reused.
2. **Header:** Status, date, task ID, related requirements and ADRs, and who decided (the product owner, or Claude under a named delegation).
3. **Sections:** Context · Options considered · Decision · Consequences (good **and** bad) · Follow-ups with task IDs. Add **Open questions** when something is unresolved or looks wrong; don't hide it in the consequences.
4. **Labels:** mark statements **Verified** (with the source) or **Inferred**, as in memory.md. Proposed thresholds are labelled as proposed.
5. **Status values:** `Proposed` (written, waiting for evidence or a decision) → `Accepted`, or `Rejected`. An accepted ADR can later be `Superseded by ADR-NNNN`.
6. **Never edit the decision of an accepted ADR.** To change it, write a new ADR that supersedes it, and change only the old one's Status line to point at the new one. Fixing typos, broken links and follow-up task status is fine. A Proposed ADR may be edited until it is accepted.
7. Update this index and the list in [architecture.md §11](../../architecture.md#11-architecture-decision-records) in the same PR.
