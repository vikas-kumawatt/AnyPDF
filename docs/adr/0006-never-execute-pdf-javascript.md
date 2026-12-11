# ADR-0006: Never executing PDF JavaScript

- **Status:** Accepted (2026-12-09)
- **Task:** P0-10 · **Implemented in:** P1-10 and P1-17 (engine and viewer settings), P5-05 (sanitize), P6-05 (form filling) · **Related requirements:** EDT-06, SEC-07, PRD §6.3 · **Related ADRs:** [ADR-0002](0002-pdfium-primary-engine-pdfjs-text-layer.md)

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet tested.

---

## 1. Context

PDFs can carry JavaScript: document open actions (`/OpenAction`), page and field actions (`/AA`), form-field formatting, keystroke, validation and calculation scripts, and (in XFA) whole form logic. Acrobat runs these with its own API (`app`, `this.getField`, `event`, …).

Every input to AnyPDF is untrusted ([architecture §1](../../architecture.md#1-principles), principle 7). Running document scripts in the user's browser, inside our origin, would put a hostile file's code next to the user's other files in OPFS and next to the network APIs the CSP is there to block. Our CSP has no `unsafe-eval` ([PRD §6.3](../../PRD.md#63-privacy-and-security)), so `eval` and `new Function` would fail anyway.

But forms need some of it. Many real AcroForms use Acrobat's built-in formatting and calculation functions, for example a currency field formatted with `AFNumber_Format(2, 0, 0, 0, "$", true)` or a total computed with `AFSimple_Calculate("SUM", [...])`. EDT-06 asks for "JavaScript formatting and calculations where they can run safely".

## 2. Options considered

### (a) Run PDF JavaScript in a sandbox (pdf.js scripting, a JS engine compiled to WASM such as QuickJS, or PDFium with V8)
- Full compatibility with custom scripts.
- Needs either `eval` (blocked by our CSP) or a second JS engine in WASM, which is a large attack surface to keep patched; plus an emulation of the Acrobat API. Sandbox escapes in PDF viewers are a recurring class of vulnerability (Inferred).

### (b) Never run anything
- Safest. Formatted fields show raw values, and totals never update, which breaks common forms.

### (c) Never execute; interpret a whitelist of AcroForm built-in calls (chosen)
- The PDF's script text is **parsed as data**. If it is a call to a known Acrobat built-in with literal arguments, our own TypeScript implementation of that function runs. Anything else is ignored.

## 3. Decision

1. **PDF JavaScript is never executed**: no `eval`, no `new Function`, no embedded JS engine, in any worker or on the main thread.
   - PDFium is built or configured without V8 and XFA scripting. pdf.js runs with scripting disabled (`enableScripting: false`) and with `isEvalSupported: false` (without it pdf.js may compile PostScript functions with `new Function`, which our CSP blocks anyway; Inferred).
   - Document actions (`/OpenAction`, `/AA`, JavaScript actions, `/Launch`) are never triggered. Link annotations with URIs open only on a user click, never automatically.
2. **Form formatting and calculation use our own interpreter** for the AcroForm built-in subset ([architecture §8](../../architecture.md#8-security-architecture)): `AFNumber_Format`/`Keystroke`, `AFPercent_Format`/`Keystroke`, `AFDate_FormatEx`/`KeystrokeEx`, `AFTime_Format`, `AFSpecial_Format`/`Keystroke`, `AFRange_Validate` and `AFSimple_Calculate` (the exact list is fixed in P6-05). The recogniser accepts only a single call with literal arguments (numbers, strings, arrays of field names). It has no variables, loops, property access or user-defined functions, so there is nothing to escape from.
3. **Unrecognised scripts are reported, not run.** The form UI tells the user that a field has custom logic AnyPDF does not run, so calculated values may need to be entered by hand. XFA forms get a notice when unsupported (EDT-06).
4. **Sanitize (SEC-07)** can remove all JavaScript, actions and embedded files from a document and reports what was removed.
5. **Tests:** a hostile-script fixture set (open actions, field actions, scripts that would call the network or loop forever) proves that nothing runs and that the zero cross-origin requests guard stays at zero.

## 4. Consequences

**Good**
- A whole class of attacks (script sandbox escapes, data exfiltration through scripted submit actions, denial of service through infinite loops) does not exist for us.
- Consistent with the CSP: no `unsafe-eval` exception is needed, ever.
- The common forms (currency, percentages, dates, sums, ranges) still behave as their authors intended.

**Bad**
- **Forms with custom scripts lose their behaviour.** A calculation written as plain JavaScript (`event.value = this.getField("a").value * 1.2`) is not run, so that field won't update. How common this is in the forms corpus is unknown (Inferred). Users see a notice, not silently wrong values.
- Our interpreter must match Acrobat's formatting rules (separators, negative styles, currency placement, date patterns) closely enough, which needs a test table per function.
- XFA-dynamic forms remain largely unsupported (best effort, per EDT-06).

## 5. Follow-ups
- **P0-03(a):** confirm the PDFium build has no JS engine and that pdf.js works with scripting and eval disabled under our CSP (ADR-0002 §6 row 12).
- **P1-10, P1-17:** set those flags in the adapters and the viewer; a test asserts them.
- **P5-05:** sanitize removes JavaScript and actions, with a report.
- **P6-05:** the interpreter and its whitelist, a test table per built-in, the custom-script notice, and the XFA notice.
- **P13-01, P13-02:** fuzzing and security review include the hostile-script fixtures.

## 6. Open questions
1. **Answered (2026-12-11): PRD reworded.** PRD v0.2.1 §6.3 now says PDF JavaScript is never executed, in any sandbox, and that known AcroForm built-ins are interpreted by our own code; the EDT-06 row says the same. The decision above is unchanged. The original question follows. **Wording mismatch in the PRD.** PRD §6.3 says PDF JavaScript is never executed "except for sandboxed form calculations in EDT-06", and EDT-06 says "JavaScript formatting and calculations where they can run safely". Both read as if some JavaScript runs in a sandbox. The architecture (§8, P6-05 "no `eval`") and this ADR say no script is executed at all; known built-in calls are recognised as data and our own code runs. The decision here follows the architecture. A docs PR should reword PRD §6.3 and EDT-06 to "never executed; known AcroForm built-ins are interpreted", so nobody later reads the PRD as permission to add a JS sandbox. Not changed in this PR, because it is a PRD edit outside this ticket.
2. **Should the interpreter grow a small arithmetic subset** (field references, `+ - * /`, parentheses) to cover simple custom calculations? It would still be our own parser with no general JS semantics. Decide in P6-05 once the forms corpus shows how many fields need it; any extension is recorded in a new ADR.
