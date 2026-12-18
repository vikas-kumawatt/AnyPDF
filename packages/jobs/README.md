# @anypdf/jobs

The job system (task P1-08, [architecture §6.2](../../architecture.md#62-job-system)): pools of workers per engine, Comlink RPC, a priority queue, progress events, cancellation through `AbortSignal`, and the error classifier. Every heavy call (parse, render, encrypt) runs in a worker; the main thread only coordinates.

```ts
import { createAppScheduler } from '../apps/web/src/jobs/scheduler'; // the app's wiring

const jobs = createAppScheduler();
const doc = { key: fileId, source: opfsFile }; // a File/Blob crosses to the worker without a copy
const controller = new AbortController();
const image = await jobs.run('pdfium', 'render', [doc, 0, { scale: 2 }], {
  affinity: doc.key, // prefer the worker that already has this file open
  priority: 'interactive', // or 'batch'
  signal: controller.signal,
  onProgress: (p) => update(p.stage, p.page, p.total),
});
```

## What's here

| File | Contents |
|---|---|
| `src/scheduler.ts` | `JobScheduler`: one pool per engine kind, lazy worker start (`warm()` to start early), queue, cancellation, worker replacement, `broadcast()`, `stats()`, `recentJobs()` and the `onJobSettled` option for the diagnostics panel (P1-23; timings and outcome codes only, never arguments) |
| `src/queue.ts` | `JobQueue`: interactive before batch, first in first out within a class |
| `src/errors.ts` | `classifyError()`: for each `EngineError` code, a `kind` (`password`, `input`, `resources`, `environment`, `crash`, `bug`, `cancelled`), a suggested `fix` for the P1-20 error panel, `retryable` and `restartWorker` |
| `src/trusted-types.ts` | `createModuleWorker()` through the one `anypdf-worker` Trusted Types policy, which accepts only same-origin http(s) URLs |
| `src/worker.ts` | Worker side: `exposeJobWorker(setup)`; `@anypdf/jobs/worker` |
| `src/engines/pdfium.ts` | PDFium handlers: `open`, `render` (pixels transferred), `renderBitmap` (an `ImageBitmap` made in the worker and transferred; the viewer paints it with a `bitmaprenderer` canvas, P1-17), `renderBlob` (JPEG or PNG from an `OffscreenCanvas`, for print), `text`, `outline`, `close`; each worker keeps up to 4 documents open by key (LRU) |
| `src/engines/qpdf.ts` | qpdf handlers: `check`, `encrypt`, `decrypt`, `linearize`, `repair` (outputs transferred) |
| `src/workers/*.worker.ts` | Worker entries, bundled by Vite with `?worker&url` |
| `src/testing/fake-worker.ts` | Test-only: a MessageChannel "worker" for Node tests |

## How it behaves

- **Pools.** Default size `navigator.hardwareConcurrency - 1` (at least 1). The app uses that for PDFium (ADR-0002 §3 point 4: single-threaded PDFium in a pool) and 1 for qpdf, whose jobs hold whole files.
- **Priority.** `interactive` jobs start before `batch` jobs; within a class, in submission order. A job never waits for a busy worker if another is idle; `affinity` only chooses among idle workers.
- **Results and errors.** Results come back in an envelope so the `EngineError` code survives the boundary (Comlink keeps only an error's message). Handlers pass large buffers back with `ctx.transfer()`; callers pass theirs with `transfer`. Progress travels on its own channel and is flushed before the result, so no event arrives after a job settles.
- **Cancellation.** A queued job is dropped. A running job's promise rejects at once with `aborted`, its worker's `AbortSignal` aborts, and if the worker hasn't finished within the pool's `graceMs` (default 100 ms) it is terminated and a fresh worker is started in its place. A synchronous WASM call can't see the signal, so the qpdf pool uses `graceMs: 0` (terminate at once).
- **Crashes.** A job that fails with `engine-crashed` or `out-of-memory`, or a worker that raises an uncaught error, gets its worker replaced. A worker that fails to start (glue missing, Trusted Types refusal) fails its job with `engine-unavailable`; the next job tries again.
- **Engines.** PDFium is not bundled: the site build serves `embedpdf.browser.js` and `embedpdf.wasm` under `/engines/pdfium/` with content-hashed names (`apps/web/scripts/lib/engines.ts`, architecture §7), and the worker loads them by URL. Each new PDFium worker compiles the WASM itself (the browser's code cache helps on repeat loads); the job system can't compile it once on the main thread without a `fetch` of its own (Development.md §1 rule 4). The qpdf worker takes the compiled `WebAssembly.Module` from its init config, so a replacement worker only instantiates it.
- **Progress shape.** `{ stage, page?, total?, bytesOut? }`. `stage` is a machine id (`open`, `render`, `encrypt`, …), never text for users; architecture §6.2's `message` is left out so no untranslated text reaches the UI.

## Measured (Chromium, 4-vCPU cloud container, 2026-12-16)

From `e2e/jobs.spec.ts`, under the production CSP, Trusted Types and COOP/COEP:

| Check | Result |
|---|---|
| 3 jobs at once (3 × 400 ms synchronous) | all three busy at once, distinct workers, done in about one job's time |
| Cancel a cooperative job | rejects in < 1 ms; worker free again well within 500 ms; not replaced |
| Cancel a job stuck in synchronous code (`graceMs` 100) | rejects in < 1 ms; terminated, replaced and answering again in under 500 ms |
| Cancel a qpdf AES-256 encrypt of a 48 MB synthetic file | rejects in about 1 ms; the next qpdf job is answered by a fresh worker 20–30 ms after the cancel |
| PDFium: 3 workers warm | 80–240 ms (cold, `no-store`). Started all at once, Chromium aborts the streamed `.wasm` for all but one and the glue logs a warning before compiling from bytes; warm one first, then the rest (P1-17, [still-open.md](../../still-open.md)) |
| PDFium: 3 files rendered at once at 216 DPI | 90–160 ms, all three workers busy |
| Long tasks on the main thread during any of the above | none (PerformanceObserver `longtask`) |

Firefox and WebKit: not run yet (the CI e2e matrix runs them).

## Tests

- `src/*.test.ts`: scheduler behaviour on MessagePort "workers" in Node (concurrency, priority, cancel, terminate and respawn, crash replacement, init failure, affinity, broadcast, transfer, dispose), the classifier, the queue and the Trusted Types policy.
- `src/engines/pdfium.test.ts`: the PDFium handlers through the scheduler on the Node build (`pnpm wasm:build pdfium`; skipped without it locally, required in CI).
- `src/engines/qpdf.test.ts`: the qpdf handlers through the scheduler (`pnpm wasm:build qpdf`, Docker; skipped without it).
- `e2e/jobs.spec.ts`: the acceptance checks above in a browser, with the app's own wiring.
