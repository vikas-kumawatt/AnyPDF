/**
 * Turns PDFium's per-character text (FPDFText_*) into the engine-api `PageText`: page text in
 * reading order with `\n` between lines, and runs of characters that share a line, font, size and
 * direction, each with its box and one box per code point. Pure, no WASM.
 *
 * Rules (memory.md, P0-03 §2):
 * - C0 control characters other than tab and newline are dropped; PDFium emits them for CIDs it
 *   cannot map to Unicode. So are surrogates and the noncharacters U+FFFE and U+FFFF.
 * - PDFium inserts generated characters: `\r\n` between lines (dropped here, `\n` kept as the line
 *   break) and spaces between words. Generated spaces have no real box: they get a zero-width box at
 *   the end of the character before them.
 * - Whitespace never starts a run and never splits one; runs that would hold only whitespace are
 *   dropped.
 */
import type { PageText, Rect, TextDirection, TextRun } from '@anypdf/engine-api';
import { clampRect, unionRects } from './geometry';

export interface RawChar {
  readonly codePoint: number;
  readonly generated: boolean;
  /** View-space box (unclamped), or undefined if PDFium gave none or an empty one. */
  readonly box: Rect | undefined;
  readonly fontName?: string | undefined;
  readonly fontSize?: number | undefined;
}

const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const TAB = 0x09;

/** True for code points that must never reach the text layer. */
export function isDroppedCodePoint(cp: number): boolean {
  if (cp === TAB || cp === LINE_FEED) return false;
  return (
    cp < 0x20 || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0xfffe || cp === 0xffff || cp > 0x10ffff
  );
}

/** Strong direction of a code point: right-to-left scripts, left-to-right letters, or neutral. */
export function strongDirection(cp: number): 'ltr' | 'rtl' | undefined {
  if (
    (cp >= 0x0590 && cp <= 0x08ff) || // Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic
    (cp >= 0xfb1d && cp <= 0xfdff) || // Hebrew and Arabic presentation forms A
    (cp >= 0xfe70 && cp <= 0xfeff) || // Arabic presentation forms B
    (cp >= 0x10800 && cp <= 0x10fff) || // historic RTL scripts
    (cp >= 0x1e800 && cp <= 0x1efff) // Adlam, Mende Kikakui, Arabic mathematical symbols
  ) {
    return 'rtl';
  }
  // Letters and other strong LTR characters: anything that is not ASCII/Latin-1 punctuation,
  // digits, spaces or general punctuation counts as LTR. Digits and punctuation are neutral.
  if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) return 'ltr';
  if (cp < 0xc0 || (cp >= 0x2000 && cp <= 0x2bff) || (cp >= 0x3000 && cp <= 0x303f)) {
    return undefined;
  }
  return 'ltr';
}

function isWhitespace(cp: number): boolean {
  return (
    cp === 0x20 || cp === TAB || cp === 0xa0 || (cp >= 0x2000 && cp <= 0x200b) || cp === 0x3000
  );
}

/** Drops a font subset tag (`ABCDEF+NotoSerif` → `NotoSerif`, ISO 32000-1 §9.6.4). */
export function cleanFontName(name: string | undefined): string | undefined {
  if (name === undefined || name === '') return undefined;
  return name.replace(/^[A-Z]{6}\+/, '');
}

interface OpenRun {
  text: string;
  boxes: Rect[];
  direction: TextDirection | undefined;
  fontName: string | undefined;
  fontSize: number | undefined;
}

export function buildPageText(
  chars: readonly RawChar[],
  view: { width: number; height: number },
): PageText {
  const lines: string[] = [];
  const runs: TextRun[] = [];
  let line = '';
  let run: OpenRun | undefined;

  const endRun = (): void => {
    if (run !== undefined && run.text.trim() !== '' && run.boxes.length > 0) {
      runs.push({
        text: run.text,
        box: unionRects(run.boxes),
        direction: run.direction ?? 'ltr',
        ...(run.fontName === undefined ? {} : { fontName: run.fontName }),
        ...(run.fontSize === undefined ? {} : { fontSize: run.fontSize }),
        chars: run.boxes,
      });
    }
    run = undefined;
  };

  const endLine = (): void => {
    endRun();
    lines.push(line.trimEnd());
    line = '';
  };

  for (const c of chars) {
    const cp = c.codePoint;
    if (cp === CARRIAGE_RETURN) continue;
    if (cp === LINE_FEED) {
      endLine();
      continue;
    }
    if (isDroppedCodePoint(cp)) continue;
    const ch = String.fromCodePoint(cp);
    line += ch;

    const space = isWhitespace(cp);
    if (space) {
      // Joins the open run (with a box after its last character); never starts one.
      if (run === undefined) continue;
      const last = run.boxes[run.boxes.length - 1];
      const box =
        c.box !== undefined && !c.generated
          ? clampRect(c.box, view.width, view.height)
          : last === undefined
            ? undefined
            : { x: last.x + last.width, y: last.y, width: 0, height: last.height };
      if (box === undefined) continue;
      run.text += ch;
      run.boxes.push(box);
      continue;
    }

    const box = c.box === undefined ? undefined : clampRect(c.box, view.width, view.height);
    if (box === undefined) continue; // A visible character without a box cannot be placed.
    const direction = strongDirection(cp);
    const fontName = cleanFontName(c.fontName);
    const fontSize = c.fontSize !== undefined && c.fontSize > 0 ? c.fontSize : undefined;
    if (
      run !== undefined &&
      (run.fontName !== fontName ||
        run.fontSize !== fontSize ||
        (direction !== undefined && run.direction !== undefined && direction !== run.direction))
    ) {
      // A run ends with the whitespace before the change; the next starts at this character.
      endRun();
    }
    if (run === undefined) {
      run = { text: '', boxes: [], direction: undefined, fontName, fontSize };
    }
    run.direction ??= direction;
    run.text += ch;
    run.boxes.push(box);
  }
  endLine();

  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return { text: lines.join('\n'), runs };
}
