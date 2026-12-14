import { describe, expect, it } from 'vitest';
import { clampRect, pointToView, rectToView, unionRects, viewSize } from './geometry';

// A crop box that does not start at the origin, so offsets are checked too.
const box = { left: 10, bottom: 20, right: 110, top: 220 }; // 100 × 200

describe('page space → view space', () => {
  it('swaps the view size for quarter turns', () => {
    expect(viewSize(box, 0)).toEqual({ width: 100, height: 200 });
    expect(viewSize(box, 90)).toEqual({ width: 200, height: 100 });
    expect(viewSize(box, 180)).toEqual({ width: 100, height: 200 });
    expect(viewSize(box, 270)).toEqual({ width: 200, height: 100 });
  });

  it('maps the page corners to the view corners, turning clockwise', () => {
    // Top-left of the unrotated page lands: 0 → top-left, 90 → top-right, 180 → bottom-right, 270 → bottom-left.
    expect(pointToView(box, 0, 10, 220)).toEqual({ x: 0, y: 0 });
    expect(pointToView(box, 90, 10, 220)).toEqual({ x: 200, y: 0 });
    expect(pointToView(box, 180, 10, 220)).toEqual({ x: 100, y: 200 });
    expect(pointToView(box, 270, 10, 220)).toEqual({ x: 0, y: 100 });
  });

  it('keeps rectangles axis-aligned with positive sizes', () => {
    const r = { left: 20, bottom: 200, right: 50, top: 210 };
    expect(rectToView(box, 0, r)).toEqual({ x: 10, y: 10, width: 30, height: 10 });
    expect(rectToView(box, 90, r)).toEqual({ x: 180, y: 10, width: 10, height: 30 });
    expect(rectToView(box, 180, r)).toEqual({ x: 60, y: 180, width: 30, height: 10 });
    expect(rectToView(box, 270, r)).toEqual({ x: 10, y: 60, width: 10, height: 30 });
  });

  it('clamps and unions rectangles', () => {
    expect(clampRect({ x: -5, y: 90, width: 20, height: 20 }, 100, 100)).toEqual({
      x: 0,
      y: 90,
      width: 15,
      height: 10,
    });
    expect(
      unionRects([
        { x: 0, y: 0, width: 1, height: 1 },
        { x: 5, y: 2, width: 1, height: 3 },
      ]),
    ).toEqual({ x: 0, y: 0, width: 6, height: 5 });
  });
});
