# AnyPDF

AnyPDF is a PDF toolkit that runs **entirely on your device**. It is a Progressive Web App (PWA): you load it once from a static host, can install it, and it works offline from then on. **No file is ever uploaded** and no server processes anything. A strict Content-Security-Policy (`connect-src 'self'`) enforces this in the browser. See [PRD §1](PRD.md#1-summary) for what "fully local" allows and forbids.

The goal is to match the tool range of the leading PDF websites and beat them on output quality: compression, OCR, conversions, redaction and editing fidelity.

## Status

**Phase 0: Foundations & decisions.** There is no usable app yet. The repository holds the planning documents and the monorepo scaffold (pnpm, Turborepo, TypeScript, ESLint, Stylelint, Prettier, Vitest, Playwright). Progress is tracked in [tasks.md](tasks.md).

## Quick start

Requires Node.js ≥ 22.13 (see [Development.md §2](Development.md#2-prerequisites)).

```bash
corepack enable && pnpm install && pnpm check
```

`pnpm check` runs lint, typecheck and unit tests. To run the end-to-end tests with only Chromium installed:

```bash
PW_BROWSERS=chromium pnpm test:e2e
```

CI runs e2e on Chromium, Firefox and WebKit.

## Documents

| Document | What it covers |
|---|---|
| [PRD.md](PRD.md) | Product requirements: scope, feature catalogue, quality targets |
| [architecture.md](architecture.md) | Architecture, engines, monorepo layout |
| [design.md](design.md) | Design system: monochrome UI, tokens, typography |
| [phase.md](phase.md) | Phases, task definitions and exit criteria |
| [tasks.md](tasks.md) | Task tracker (status of every task ID) |
| [Development.md](Development.md) | Ground rules, conventions, Definition of Done, testing |
| [memory.md](memory.md) | Learnings log: read it before starting a task |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to contribute |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability |

## Licence

AnyPDF is licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE).

The licence decision and the policy for third-party engines, fonts and models are in [ADR-0003](docs/adr/0003-licence-and-engine-policy.md): only permissive, MPL-2.0 and (as separate, replaceable modules) LGPL components are shipped. No AGPL or GPL engine is shipped, and no code from AGPL projects such as PDFCraft is used.
