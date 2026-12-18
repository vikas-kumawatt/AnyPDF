import { describe, expect, it } from 'vitest';
import {
  CSS_PX_PER_PT,
  currentPage,
  displaySizes,
  fitZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  renderPlan,
  stackLayout,
  stepZoom,
  visibleRange,
  visibleTiles,
} from './layout.ts';

const A4 = { width: 595, height: 842 };

describe('viewer layout', () => {
  it('swaps width and height for quarter-turn pages', () => {
    expect(
      displaySizes([
        { index: 0, width: 100, height: 200, rotation: 0 },
        { index: 1, width: 100, height: 200, rotation: 90 },
        { index: 2, width: 100, height: 200, rotation: 270 },
      ]),
    ).toEqual([
      { width: 100, height: 200 },
      { width: 200, height: 100 },
      { width: 200, height: 100 },
    ]);
  });

  it('stacks pages with gaps and finds the pages a window shows', () => {
    const layout = stackLayout(
      Array.from({ length: 1000 }, () => A4),
      1,
      10,
    );
    const h = Math.round(842 * CSS_PX_PER_PT);
    expect(layout.tops[0]).toBe(10);
    expect(layout.tops[1]).toBe(20 + h);
    expect(layout.totalHeight).toBe(10 + 1000 * (h + 10));
    expect(visibleRange(layout, 0, 500)).toEqual({ first: 0, last: 0 });
    expect(visibleRange(layout, 0, h + 30)).toEqual({ first: 0, last: 1 });
    const mid = layout.tops[500] ?? 0;
    expect(visibleRange(layout, mid, 10)).toEqual({ first: 500, last: 500 });
    expect(visibleRange(layout, mid, 10, h)).toEqual({ first: 499, last: 500 });
    expect(visibleRange(layout, mid, 10, h + 20)).toEqual({ first: 498, last: 501 });
    expect(visibleRange(layout, layout.totalHeight, 100)).toEqual({ first: 999, last: 999 });
    expect(currentPage(layout, mid - 5, 600)).toBe(500);
  });

  it('handles an empty document', () => {
    const layout = stackLayout([], 1, 10);
    expect(visibleRange(layout, 0, 100)).toEqual({ first: 0, last: -1 });
  });

  it('fits width and page, clamped to the zoom range', () => {
    const viewport = { width: 1000, height: 800 };
    const width = fitZoom('width', A4, viewport, 0);
    expect(A4.width * CSS_PX_PER_PT * width).toBeCloseTo(1000);
    const page = fitZoom('page', A4, viewport, 0);
    expect(A4.height * CSS_PX_PER_PT * page).toBeCloseTo(800);
    expect(fitZoom('width', { width: 1, height: 1 }, viewport, 0)).toBe(MAX_ZOOM);
    expect(fitZoom('page', { width: 1e6, height: 1e6 }, viewport, 0)).toBe(MIN_ZOOM);
  });

  it('steps through the zoom presets', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(1.1, 1)).toBe(1.25);
    expect(stepZoom(1.1, -1)).toBe(1);
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });

  it('draws small pages whole and big ones as a base plus tiles', () => {
    expect(renderPlan(A4, CSS_PX_PER_PT, 1)).toEqual({
      baseScale: CSS_PX_PER_PT,
      tileScale: undefined,
    });
    const big = renderPlan(A4, 3 * CSS_PX_PER_PT, 2);
    expect(big.tileScale).toBeCloseTo(8);
    expect(A4.width * A4.height * big.baseScale ** 2).toBeCloseTo(1_000_000);
  });

  it('lists only the tiles that intersect the visible part', () => {
    const scale = 4; // CSS px per point: the page is 2380 × 3368 CSS px
    const tiles = visibleTiles(A4, scale, { x: 0, y: 0, width: 600, height: 300 }, 512);
    expect(tiles.map((t) => t.key)).toEqual(['0:0', '1:0']);
    expect(tiles[1]?.x).toBe(128);
    const edge = visibleTiles(A4, scale, { x: 2300, y: 3300, width: 512, height: 512 }, 512);
    expect(edge.map((t) => t.key)).toEqual(['4:6']);
    expect((edge[0]?.x ?? 0) + (edge[0]?.width ?? 0)).toBeCloseTo(A4.width);
    expect((edge[0]?.y ?? 0) + (edge[0]?.height ?? 0)).toBeCloseTo(A4.height);
  });
});
