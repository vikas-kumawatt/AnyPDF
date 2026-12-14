# @anypdf/engine-qpdf

The qpdf adapter (task P1-12): qpdf 12.4.3 compiled to WASM by [`wasm/engines/qpdf`](../../wasm/engines/qpdf) (with `-fwasm-exceptions`, P0-03 §4), behind the roles in [`@anypdf/engine-api`](../engine-api/README.md).

| Role | What it does | qpdf command |
|---|---|---|
| `structure.check` | Problems as `issues` (qpdf `WARNING:` lines are warnings; a fatal error is an error). A damaged file is reported, not thrown; non-PDFs reject with `not-a-pdf` | `--check` |
| `structure.encrypt` | AES-256 (R6) or AES-128, with permissions. RC4 rejects with `unsupported-feature` (qpdf calls it weak crypto; AnyPDF never writes it). An owner password is required (`invalid-argument` otherwise) | `--encrypt --user-password= --owner-password= --bits= …` |
| `structure.decrypt` | Needs the user or owner password; decrypts every corpus scheme including RC4 and 40-bit. An unknown security handler rejects with `unsupported-feature` | `--decrypt --password=` |
| `structure.linearize` | Keeps encryption when given the password | `--linearize` |
| `structure.repair` | Rewrites the file, rebuilding the cross-reference table; `changed` when qpdf had to fix something | `in.pdf out.pdf` |
| `loader` | Structural only: page count, crop box sizes, `/Rotate`, encryption. No rendering or text. PDFium (P1-10) is the product's loader; this one lets the contract suite verify qpdf's output without it | `--json=2` |

```ts
import { createQpdfEngine } from '@anypdf/engine-qpdf';

// `factory` is the default export of qpdf.mjs, `wasm` the compiled qpdf.wasm, both from the
// engine pack (P1-07). The adapter makes no network calls of its own.
const engine = await createQpdfEngine({ load: async () => ({ factory, wasm }) });
const encrypted = await engine.roles.structure!.encrypt(bytes, {
  algorithm: 'aes-256',
  userPassword,
  ownerPassword,
});
```

## How it runs qpdf

- **A fresh module instance for every call** (memory.md, P0-03): the compiled `WebAssembly.Module` is shared, so an instance costs a few milliseconds. `callMain` gets a copy of its arguments, because it mutates them.
- **Passwords** are passed only as `--password=…`, `--user-password=…` and `--owner-password=…` arguments of that one call. They are never logged, never kept after the call, and removed from every error message and issue (`redact` in `src/errors.ts`). A password containing NUL rejects with `invalid-argument` (qpdf would cut it short).
- **Cancellation:** a qpdf call is synchronous WASM, so the signal is checked before and after it. Stopping a call midway is the job system's job (P1-08), by terminating the worker.
- **qpdf quirk:** when the input has no trailer at all (`damaged/objects-only-no-structure.pdf`), qpdf writes a trailer without `/Size`, so the "repaired" file would need reconstruction again. `repair` adds `/Size` (`src/trailer.ts`) and reports it as a warning.

## Tests and the WASM binary

The binary is not committed (`wasm/dist/` is git-ignored, [wasm/README.md](../../wasm/README.md)), and nothing is published for `pnpm wasm:fetch` yet. To run the WASM tests:

```bash
pnpm wasm:build qpdf      # needs Docker; writes wasm/dist/qpdf/
pnpm exec vitest run --project engine-qpdf
```

| File | Needs the binary | What |
|---|---|---|
| `src/*.test.ts` | No | JSON parsing, error mapping, password redaction, crash and load-failure mapping (a scripted stand-in for the module) |
| `test/contract.test.ts` | Yes | The shared engine contract (`describeEngineContract`) for `loader` and `structure` |
| `test/qpdf.test.ts` | Yes | AES-256 round trips (Unicode passwords, permissions, re-encryption, linearised + encrypted), decrypting every encrypted corpus file, and repair of every damaged corpus file, each with its expected outcome |

Without the binary those two files skip with a message naming the build command, so `pnpm check` stays green on machines without Docker. `ANYPDF_REQUIRE_WASM=1` turns the skip into a failure; CI's `engine-wasm` job sets it after building qpdf. `ANYPDF_QPDF_DIST` points the tests at another folder.

### Repair on the damaged corpus (qpdf 12.4.3)

| Outcome | Files |
|---|---|
| Repaired, page count matches the truth file | `bad-startxref`, `broken-prev-chain`, `decompression-bomb`, `duplicate-object-numbers`, **`garbage-before-header`** (PDFium can't open it), `no-xref-table`, `objects-only-no-structure`, `page-count-wrong`, `stream-length-wrong`, `truncated-no-eof`, `xref-offsets-shifted`, `zero-pages` (0 pages) |
| Repaired, but loses a page | `missing-page-object` (2 of 3: the dangling page), `deep-nesting` (2 of 3: qpdf's nesting limit) |
| Repaired, content stream still corrupt | `corrupt-flate-stream` (3 pages; qpdf copies streams without decoding them, so `check` still reports the bad stream) |
| `damaged-file` | `no-header`, `page-tree-cycle`, `trailer-root-missing-object`, `truncated-half`, `xref-stream-bad-w` |
| `not-a-pdf` | `empty-file`, `not-a-pdf-html`, `not-a-pdf-zip` |
