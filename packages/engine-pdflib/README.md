# @anypdf/engine-pdflib

The pdf-lib engine adapter (task P1-11): [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) 2.11.1 (MIT), pure JavaScript. It implements two roles from [`@anypdf/engine-api`](../engine-api/README.md):

- **`assembler`**: builds a new document from pages of other documents. It merges, selects, reorders, repeats and rotates pages (through `/Rotate`), and keeps each input's **outline** and **AcroForm fields**, which pdf-lib alone drops on merge ([P0-03 spike (b)](../../docs/spikes/P0-03-engine-spikes.md) §3).
- **`loader`**: opens documents, including AES and RC4 encrypted ones, for page count, crop box sizes and rotation. PDFium (P1-10) is the main loader; this one lets the assembler be contract-tested on its own.

```ts
import { createPdfLibEngine } from '@anypdf/engine-pdflib';

const engine = createPdfLibEngine();
const bytes = await engine.roles.assembler!.createFrom([
  { source: a },
  { source: b, pages: [2, 0], rotate: 90 },
]);
```

## What the assembler keeps

| Part | Behaviour | Code |
|---|---|---|
| Pages | Copied with only what they reference. A link, a field or an annotation that points at a page left out becomes `null` instead of dragging that page into the file as an unreachable object. Resources shared by pages of one input are copied once. Inherited attributes (resources, boxes, rotation) are written onto each page | `src/copy.ts` |
| Repeated pages | A new page object sharing the first copy's content and resources. Annotations are duplicated, **except form widgets and pop-ups**: a widget belongs to one page, so a repeated page shows its fields on the first occurrence only | `repeatPage` in `src/engine.ts` |
| Outline | Each part's bookmarks, one part after another, pointing at that part's own copy of the page. Named destinations become explicit ones; fit mode and zoom are kept. A bookmark to a page left out is dropped, unless it has children that survive (it then stays as a heading). Title, colour, style and open state are kept. URI, Named and GoToR actions are copied; JavaScript and Launch actions are not | `src/outline.ts`, `src/destinations.ts` |
| Links | Internal links are re-pointed at the output pages (named destinations resolved first). Links to pages left out lose their destination. URI links are kept | `rewriteLinks` in `src/engine.ts` |
| AcroForm | Rebuilt from the widgets on the output pages: root fields in page order, `/Kids` pruned to the output pages, `/DR` merged, `/DA` and `/Q` from the first input, `/NeedAppearances` and `/SigFlags` combined, `/CO` filtered. Fields with the same name from **different** inputs are renamed `name_2`, `name_3`, … so each keeps its value (JavaScript that names a renamed field will not follow). `/XFA` is not copied | `src/acroform.ts` |
| Document info | Copied from the first input | `build` in `src/engine.ts` |

Not kept (yet): page labels, the tagged structure tree, optional content configuration (`/OCProperties`), embedded files and document-level JavaScript in the name tree, XMP metadata, and fields that have no widget. These are listed in [still-open.md](../../still-open.md).

## Encryption

pdf-lib writes its output **decrypted** (`capabilities.preservesEncryption` is `false`). This adapter does not encrypt: that is the `structure` role (qpdf, P1-12). A tool that takes an encrypted input:

1. opens it with `loader.open(source, { password })` and reads `handle.encrypted`;
2. calls `assembler.createFrom(...)` with the same password;
3. if any input was encrypted, passes the output to `structure.encrypt(...)` with the passwords and permissions the user chooses.

`src/preservation.test.ts` checks that the decrypted output passes `qpdf --check`, that `qpdf --encrypt … 256` accepts it, and that the re-encrypted file opens with its new password.

## Errors

Inputs that fail to open reject with `not-a-pdf`, `damaged-file`, `password-required`, `wrong-password` or `unsupported-feature` (an unknown security handler), mapped in `src/errors.ts` from pdf-lib's exceptions (some by message, checked against 2.11.1). After the inputs are open, a failure is `internal`, `aborted` or `out-of-memory`.

## Tests

- `src/engine.contract.test.ts` runs the shared contract suite (`loader`, `assembler`), with pdf-lib as its own verifier until PDFium (P1-10) can verify it.
- `src/preservation.test.ts` checks outlines, links and fields on `bench/corpus/` files (`structure/outline-named-dests.pdf`, `structure/links.pdf`, `forms/*`, `encrypted/aes-256-user-password.pdf`). When the `qpdf` command is installed it also runs `qpdf --check` on every output and compares outlines and fields through `qpdf --json`; without it, those checks are skipped and the pdf-lib checks still run.

Speed: merging 5 × 1,000 pages (`large/1000-pages.pdf`) took 0.65–0.98 s in the 4-vCPU cloud container (the P0-03 spike measured 1.34 s for plain `copyPages`).
