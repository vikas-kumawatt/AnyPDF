/**
 * Page space → view space (engine-api `types.ts`): PDF user space has its origin at the bottom left
 * and y growing upwards; view space is the page as displayed, `/Rotate` applied, origin at the top
 * left of the crop box, y growing downwards. Pure functions, no WASM.
 */
import type { Rect, Rotation } from '@anypdf/engine-api';

/** The page's visible box in user space: PDFium's media box ∩ crop box. */
export interface PageBox {
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
}

/** An axis-aligned box in user space (left < right, bottom < top). */
export type UserRect = PageBox;

/** Size of the page in view space. */
export function viewSize(box: PageBox, rotation: Rotation): { width: number; height: number } {
  const width = box.right - box.left;
  const height = box.top - box.bottom;
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

/** Maps a user-space point to view space for a page rotated clockwise by `rotation`. */
export function pointToView(
  box: PageBox,
  rotation: Rotation,
  x: number,
  y: number,
): { x: number; y: number } {
  switch (rotation) {
    case 0:
      return { x: x - box.left, y: box.top - y };
    case 90:
      return { x: y - box.bottom, y: x - box.left };
    case 180:
      return { x: box.right - x, y: y - box.bottom };
    case 270:
      return { x: box.top - y, y: box.right - x };
  }
}

/** Maps a user-space rectangle to view space (still axis-aligned: rotations are quarter turns). */
export function rectToView(box: PageBox, rotation: Rotation, r: UserRect): Rect {
  const a = pointToView(box, rotation, r.left, r.bottom);
  const b = pointToView(box, rotation, r.right, r.top);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** Clips a rectangle to [0, width] × [0, height]; an outside rectangle becomes empty at the edge. */
export function clampRect(r: Rect, width: number, height: number): Rect {
  const x0 = Math.min(Math.max(r.x, 0), width);
  const y0 = Math.min(Math.max(r.y, 0), height);
  const x1 = Math.min(Math.max(r.x + r.width, 0), width);
  const y1 = Math.min(Math.max(r.y + r.height, 0), height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The smallest rectangle containing all of `rects` (which must not be empty). */
export function unionRects(rects: readonly Rect[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
