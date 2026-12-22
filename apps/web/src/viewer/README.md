# The viewer (`/{locale}/viewer/`)

Task P1-17 (VIEW-01, [design.md §4.4](../../../../design.md#44-viewer-and-editor)). An app route (noindex), loaded lazily by the app shell (`src/app/AppShell.tsx`), so other app routes don't carry it. Everything runs in the browser: the file goes to a PDFium worker as a `File` and is never uploaded.

| File | What it does |
|---|---|
| `ViewerScreen.tsx` | Opening: `?file=<id>` and the list of PDFs in the workspace storage (`openAppStorage()`, one instance per screen); files from intake (P1-16, [`../intake/`](../intake/): the picker, drop anywhere, paste, "Open with", shares), which it stores in the workspace and opens, the first PDF at once; open errors (a short local mapping, still-open "Viewer: describe its errors with `describeError`"). An encrypted file asks for its password (P1-21, `withPassword` + `usePasswordPrompt` from `@anypdf/tool-kit`), again after a wrong one; the password stays in the session's `DocumentRef` (memory only, so any PDFium worker can reopen the file) until the document is closed. Cancel shows `describeError`'s password panel with "Enter password" and "Choose another file". Warms the PDFium pool on arrival. |
| `Viewer.tsx` | Toolbar, sidebar, the virtualised page stack, zoom, find, night mode, presentation, print, keyboard shortcuts. |
| `PageView.tsx` | One page: the bitmap, high-zoom tiles, the text layer, search highlights, a per-page error. `RenderCanvas` asks the worker pool for an `ImageBitmap` and cancels on unmount. |
| `Sidebar.tsx` | Virtualised thumbnails and the outline. |
| `Presentation.tsx`, `print.ts` | Presentation mode and printing. |
| `layout.ts`, `search.ts`, `session.ts` | Pure geometry and search (unit-tested), and the open document over the job system. |
| `../styles/viewer.css` | Tokens only, logical properties, monochrome. |

## How it works

- **Engine.** Every call goes to the app's PDFium pool (P1-08, `createAppScheduler`) with the document key as affinity. New handlers in `@anypdf/jobs`: `renderBitmap` (the worker turns the pixels into an `ImageBitmap` and transfers it; the page canvas takes it with a `bitmaprenderer` context, so the main thread never copies pixels), `renderBlob` (JPEG encoded in the worker, for print) and `outline`. The engine API gained `Loader.outline()` and `PageInfo.damaged`.
- **Virtualisation.** `layout.ts` stacks every page once per zoom (1,000 pages: arrays of numbers, no DOM). Only pages within one screen of the window are mounted. Pages on screen ask for pixels at once with `interactive` priority; the rest wait 120 ms with `batch` priority, so pages that only fly past never start a job. Unmounting aborts the job (queued jobs are dropped, running ones rejected, P1-08).
- **Zoom.** 100 % shows a point as 96/72 CSS px. Fit width and fit page follow the window. While a new zoom renders, the old bitmap stays, stretched, so the page never flashes blank. A page is drawn whole up to 4 MP; above that (for example 300 % on a letter page, 288 DPI), as a 1 MP base plus 512 px tiles of the part on screen only.
- **Text layer** (ADR-0002 §3 point 2). One transparent span per PDFium text run, placed by percentages of the page and stretched horizontally (`scaleX`) to the run's box, with `<br>` or a space between runs so selection and copy read like the page. Right-to-left runs carry `dir="rtl"`. The page box is `dir="ltr"` because PDF coordinates run left to right in every UI language.
- **Find.** Each page's runs are folded once (NFKD, marks dropped, lower case, whitespace collapsed) with a map back to character boxes, so a match gives highlight rectangles even where folding changes the length (`ﬀ` → `ff`). Pages are searched 16 at a time with `batch` priority; the first match at or after the page being read becomes current. Matches invert the ink under them (`backdrop-filter: invert(1)`); the current one adds a double ring. Ctrl/Cmd+F opens the viewer's find, because the browser's own find sees only the mounted pages.
- **Night mode** inverts the rendered pages to light ink on dark paper, in grey (`filter: grayscale(1) invert(1)`): a rendering mode, not a colour. Saved in `localStorage["anypdf.viewer.night"]`.
- **Presentation** goes full screen where the browser allows it (otherwise a fixed overlay), one page fitted to the screen; → ↓ Page Down Space Enter next, ← ↑ Page Up Backspace previous, Home, End, Esc.
- **Print** renders every page at 150 DPI in the workers, as JPEG, into a print-only container, then opens the print dialog; Ctrl/Cmd+P does the same. Unloadable pages print blank.
- **Unloadable pages** (`PageInfo.damaged`, or a render that fails) show the error pattern in place of the page ("Error: Page 4 can't be shown", why, what to do), not a blank.

Keyboard: `+`/`=` and `-` zoom, `F` or Ctrl/Cmd+F find, Enter / Shift+Enter next and previous match, Esc closes find. The page stack is a focusable region, so arrow keys and Page Up/Down scroll it.

## Measured (Chromium, 4-vCPU cloud container, 2026-12-18)

From `e2e/viewer.spec.ts`, against the built site under the production CSP, Trusted Types and COOP/COEP:

| Check | Result |
|---|---|
| First page of `large/1000-pages.pdf`, from choosing the file to its bitmap on screen, cold (new context and workers each run, 5 runs) | median 318–462 ms over three suite runs, max 520 ms, with the rest of the suite running in parallel; 186–196 ms alone (budget 1 s) |
| Fling through the same file, 2,000 CSS px per frame for 400 frames (reaches page 614) | frames median 16.7 ms, p95 16.7 ms, max 33.3 ms; 0 long tasks; of 1,435 render requests, 775 never started and 216 were cancelled while running |
| 300 % zoom (288 DPI) on a letter page | 6 tiles on screen sharp 86–97 ms after the change, including the 60 ms tile debounce; about 1.6 MP drawn instead of the 8 MP page |
| Find "Page 500 of 1000" in 1,000 pages | 1 match, scrolled to page 500 |
| axe (WCAG 2.2 AA + best practice) | no violations: empty, with a document, with find open, in presentation |

### Firefox and WebKit (Playwright 1.63, same container, 2026-12-21)

The timing tests are tagged `@perf` and run in the `<browser>-perf` Playwright projects, after every other test and one browser at a time (`playwright.config.ts`). With other specs running beside them, the first page took up to 1.1 s in Firefox and WebKit.

| Check | Firefox 155 | WebKit 26.6 |
|---|---|---|
| First page of 1,000, cold, 5 runs, alone | median 525–575 ms, max 701 ms | median 332–344 ms, max 854 ms |
| Fling (same as above) | frames median 16.7 ms, p95 17.2 ms; long tasks not observable | frames median 43–49 ms, p95 84–96 ms; not checked (below) |

Neither browser exposes `longtask` entries, so the long-task check is Chromium-only. The frame budget is not checked in WebKit: Playwright's WebKit on Linux paints in software and an empty 2,000,000 px gradient scroller already gives median 37 ms, p95 43 ms frames, so its numbers say nothing about the viewer. Real Safari is still to be measured (still-open.md).

Presentation mode in WebKit: `requestFullscreen()` resolves, but the entering `fullscreenchange` can arrive after Escape, when `fullscreenElement` already reads null again (14 of 20 runs). The viewer counts a resolved request as "entered", so leaving full screen always leaves presentation mode.

## Accessibility of the text layer: what is tested, and the manual check

Automated (`e2e/viewer.spec.ts`): axe finds no violations in the four states above; the accessibility tree has the page stack as a region ("Pages of the document"), each page as a group ("Page 1 of 1") and the page's text inside it; selection and copy return the page text with line breaks.

**Not yet done: a real screen-reader pass** (ADR-0002 §7 question 3, still-open.md). Plan, for NVDA + Firefox and JAWS + Chrome on Windows, VoiceOver + Safari on macOS and iOS, and TalkBack + Chrome on Android, each with `text/report-en.pdf`, `multilingual/ar.pdf`, `multilingual/ja.pdf` and `structure/outline-named-dests.pdf`:

1. Open the file from the picker; the page heading (file name) and the toolbar are announced; every toolbar button has a name and its pressed state.
2. Read the page continuously (browse mode / VoiceOver read all): the text comes in reading order, words are whole, lines don't run together, nothing is read twice.
3. Arabic: reading order and words (PDFium breaks some Arabic words at joins, see still-open.md); Japanese: characters read as text, not one by one per span.
4. Move by page (group navigation): "Page N of M" is announced; scrolling with the reader loads the next pages.
5. Find: the result count ("Match 3 of 12") is announced as it changes; Enter moves to the next match.
6. Select text with the reader's selection commands and copy; paste into a text editor and compare.
7. Outline and thumbnails: tabs are announced, bookmarks and "Go to page N" move the reading position.
8. A damaged page (`damaged/page-count-wrong.pdf`, page 4) reads its error.
9. Presentation mode: the dialog, the page position and the exit button are announced; Esc leaves.

Record each result (pass, fail with what was heard) in this file. If the layer fails where pdf.js's would pass, ADR-0002 §3 point 2 names pdf.js's `TextLayer` as the fallback.
