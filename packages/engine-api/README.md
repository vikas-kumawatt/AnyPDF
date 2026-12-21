# @anypdf/engine-api

Engine capability interfaces, typed errors and the lazy `EngineRegistry` ([architecture §4.2](../../architecture.md#42-capability-interfaces-sketch), task P1-09). No engine code lives here: adapters are separate packages (`engine-pdfium` P1-10, [`engine-pdflib`](../engine-pdflib/README.md) P1-11, `engine-qpdf` P1-12).

## What's here

| File | Contents |
|---|---|
| `src/roles.ts` | Role interfaces with capability flags (`Loader` has an optional `outline()` and `PageInfo` an optional `damaged` flag, P1-17): `Loader`, `Renderer`, `TextExtractor` (PDFium), `Assembler` (pdf-lib), `StructureOps` (qpdf); provisional `OcrEngine`, `Converter`, `ImageCodec` |
| `src/engine.ts` | `EngineAdapter` (one engine and the roles it fills), `RoleKey`, `ROLE_KEYS` |
| `src/registry.ts` | `EngineRegistry`: register descriptors, load on first use, share concurrent loads, retry failed loads, choose by `prefer` → `priority` → registration order |
| `src/errors.ts` | `EngineError` with `ENGINE_ERROR_CODES` (for the P1-20 error panel), `toJSON`/`fromJSON` for the worker boundary, `toEngineError` safety net |
| `src/abort.ts` | `throwIfAborted`, `raceAbort` (AbortSignal support for the P1-08 job system) |
| `src/types.ts` | `Rect`, `Rotation`, `RawImage`, `PdfSource`, `OperationOptions` and conventions |

Conventions: page indexes are 0-based; lengths are PDF points; render regions and text boxes are in **view space** (rotation applied, origin top-left of the crop box). Every method rejects only with an `EngineError`, asynchronously.

## Contract suite (test-only)

`@anypdf/engine-api/contract` runs the same tests against every adapter, on files from `bench/corpus/` (synthetic, no personal data). In an adapter package:

```ts
import { describeEngineContract } from '@anypdf/engine-api/contract';

describeEngineContract({
  name: 'qpdf',
  roles: ['structure'],
  create: () => createQpdfEngine(),
  verifier: () => createPdfiumEngine(), // opens what qpdf writes
});
```

`@anypdf/engine-api/testing` has an in-memory fake engine that passes the whole suite (`src/testing/fake-engine.test.ts`), which proves the suite works; use it as a stand-in in other packages' unit tests. Neither entry point may be imported from product code.

The fixture table (`src/contract/fixtures.ts`) is checked against `bench/corpus/manifest.json` and the truth files by `fixtures.test.ts`.
