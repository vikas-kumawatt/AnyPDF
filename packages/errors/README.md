# @anypdf/errors

What every error means for the person using AnyPDF (PRD R-C11, design.md §6, task P1-20). Errors are explained in plain language with a suggested fix, never as a raw exception.

```tsx
import { describeError } from '@anypdf/errors';
import { ErrorPanel } from '@anypdf/ui';

const description = describeError(error); // anything a job, the storage or the pack manager threw
<ErrorPanel
  error={description} // renders nothing when description.silent (a cancellation)
  onAction={(action) => run(action)} // 'retry', 'try-repair', 'enter-password', …
  supportedActions={['retry', 'try-repair', 'choose-another-file']} // what this screen can do
  live
/>;
```

The island must pass the `errors` namespace with `ui`: `islandMessages(locale, ['ui', 'errors'])`.

## Stable API (for the tool framework P1-13 and the viewer P1-17)

| Export | What it is |
|---|---|
| `describeError(error, { online? })` | Any thrown value → `ErrorDescription`. Never throws. Works on structured-clone copies from workers (`{ name, code }`) too. |
| `ErrorDescription` | `errorClass`; `title`, `why`, `fix` (message keys); `actions` (main fix first); `silent` (cancellation: show nothing); `bug` (a fault in AnyPDF); `diagnostics` (`{ errorClass, engineId? }`, safe to log or report). |
| `ERROR_CLASSES`, `ErrorClass` | Every class, `<source>/<code>` (table below). |
| `ERROR_ACTIONS`, `ErrorAction`, `ACTION_LABELS` | The actions and their button labels. |
| `classOf`, `describeClass` | The class of an error; the description of a class without an error. |
| `BrowserSupportError(feature)` | Throw from a feature check (no WebAssembly, no workers…). |
| `repairAndReopen`, `offersRepair`, `RepairFailedError` | The repair flow, below. |

Adding a code to `EngineErrorCode`, `StorageErrorCode` or `PackErrorCode` without a rule here is a type error (`RULES` is a `Record` over every class; the storage lists are checked against the storage types in the test), and `src/errors.test.ts` fails if a class has no English title, explanation or fix, if a message has an ICU argument, or if an engine code's main action disagrees with `classifyError` in `@anypdf/jobs`.

## Error classes

| Class | Copy | Actions (first = main fix) |
|---|---|---|
| `engine/not-a-pdf` | notAPdf | choose-another-file |
| `engine/damaged-file` | damaged | try-repair, choose-another-file |
| `engine/password-required` | passwordRequired | enter-password, choose-another-file |
| `engine/wrong-password` | wrongPassword | retry-password, choose-another-file |
| `engine/unsupported-feature` | unsupportedFeature | choose-another-file |
| `engine/out-of-memory` | outOfMemory | retry, change-options |
| `engine/limit-exceeded` | limitExceeded | change-options |
| `engine/aborted`, `pack/aborted` | cancelled (silent) | — |
| `engine/invalid-argument`, `engine/invalid-handle`, `engine/internal`, `unknown` | bug | report, reload |
| `engine/engine-unavailable` | engineUnavailable | install-pack, retry |
| `engine/engine-crashed` | engineCrashed | retry, try-repair |
| `storage/unsupported` | storageUnsupported | — (files still work in the tab) |
| `storage/not-found` | notFound | choose-another-file |
| `storage/quota-exceeded`, `pack/quota-exceeded` | quota | free-space, retry |
| `storage/busy` | busy | retry |
| `storage/unknown` (also Dexie's `OpenFailedError`, `DatabaseClosedError`) | storageUnknown | retry, reload |
| `pack/invalid-manifest` | packManifest (bug) | retry, report |
| `pack/network` | packNetwork | retry |
| `pack/offline` (a `network` failure while `navigator.onLine` is false) | packOffline | retry |
| `pack/cross-origin` | packCrossOrigin (bug) | report |
| `pack/integrity` | packIntegrity | retry |
| `pack/not-installed` | packNotInstalled | install-pack |
| `pack/unsupported` | packUnsupported | — |
| `browser/unsupported` (also Dexie's `MissingAPIError`: no IndexedDB) | browserUnsupported | — |
| `repair/failed` | repairFailed | choose-another-file |
| `intake/unsupported-type` (`UnsupportedFileError`: a dropped, pasted, shared or opened file of a type AnyPDF can't take; P1-16) | unsupportedType | choose-another-file |

**Storage.** `openStorage()` doesn't raise `storage/unsupported` any more: where OPFS is missing or has no root (WebKit's ephemeral sessions), it keeps files in memory instead (P1-06). That is a state, not an error: `storage.files.persistent` is false, and the workspace (P1-25) shows its own notice for it. The class still comes from `OpfsBlobStore.open()` called directly. IndexedDB has no fallback, so Dexie's open errors reach the caller unwrapped and are mapped by name (table above).

Copy is in `packages/i18n/locales/en/errors.json` (`errors.copy.<id>.title|why|fix`, `errors.action.*`, `errors.repair.*`). Rules for it: plain and specific, never blame the person, no ICU arguments (so no file name or file content can reach it), the title without a full stop (`ErrorPanel` adds "Error: "), and the fix a full sentence. The pack consent dialog keeps its own short in-dialog failure lines (`ui.packDialog.failed*`).

**Diagnostics** (PRD §6.3): a report holds only `errorClass` and an engine id that looks like one of ours (`pdfium`, `qpdf`). Never the error's message, its `details`, a file name, a password or file contents.

## Repair flow (`try-repair`)

PDFium rejects some damaged files that qpdf can rebuild. The contract, for every place that opens files:

1. `open(source)` rejects with `damaged-file`. `describeError` offers `try-repair` first. Offer it only if a structure engine with `capabilities.repair` can be loaded; otherwise leave it out of `supportedActions`.
2. The person presses "Repair a copy". It is never automatic: it rewrites the file, and qpdf may need its pack first (`engine-unavailable` → `install-pack`).
3. Show `errors.repair.working` and call `repairAndReopen(source, { open, repair }, { signal, password, onRepaired })`, with `open` = the loader's `open` and `repair` = `StructureOps.repair`, directly or through the job scheduler.
4. Success: `{ handle, copy }`. The repaired bytes (`copy.bytes`) replace the file in the working set; the original file on the device is unchanged. Show `errors.repair.done` as an info status.
5. Failure: `RepairFailedError` (`repair/failed`) when qpdf can't rebuild the file or the loader still can't open the copy; any other error (`aborted`, `out-of-memory`, `engine-unavailable`, `password-required`…) is passed through for `describeError`. If the reopen needs a password, open the bytes kept from `onRepaired`, not the original.

On the damaged corpus (`src/repair.engines.test.ts`, qpdf 12.4.3 and PDFium 3.6.0 builds): of the four files PDFium alone rejects, `garbage-before-header` and `objects-only-no-structure` open after repair with all 3 pages; `no-header` and `truncated-half` end as `repair/failed`. The test needs `pnpm wasm:build pdfium` and `pnpm wasm:build qpdf` (Docker) and skips without them unless `ANYPDF_REQUIRE_WASM=1`.
