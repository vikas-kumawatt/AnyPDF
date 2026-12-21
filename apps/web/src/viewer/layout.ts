/**
 * Viewer geometry (P1-17), pure so it can be unit-tested: page sizes as displayed, the vertical
 * stack of pages at a zoom, which pages a scroll position shows, fit zooms and render tiles.
 *
 * Units: page sizes come from the engine in PDF points (view space, ADR-0002). Zoom 1 (100 %) shows
 * a point as 96/72 CSS pixels, as desktop PDF readers do. Everything else here is in CSS pixels.
 */
import type { PageInfo } from '@anypdf/engine-api';

export const CSS_PX_PER_PT = 96 / 72;

/** Zoom presets the +/- buttons step through. */
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8] as const;
export const MIN_ZOOM: number = ZOOM_STEPS[0];
export const MAX_ZOOM: number = ZOOM_STEPS[10];

/**
 * A page drawn whole up to this many device pixels; above it, a low-resolution base plus sharp tiles
 * of the part on screen. 4 MP is about A4 at 200 DPI: one render of ≈ 15–30 ms (P1-10 README).
 */
export const WHOLE_PAGE_MAX_PIXELS = 4_000_000;
/** The low-resolution base under the tiles. */
export const BASE_MAX_PIXELS = 1_000_000;
/** Tile edge in CSS pixels. */
export const TILE_CSS_PX = 512;

/** One page as displayed: `/Rotate` applied, in points. */
export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** Sizes as displayed: a quarter turn swaps width and height. */
export function displaySizes(pages: readonly PageInfo[]): PageSize[] {
  return pages.map((p) =>
    p.rotation === 90 || p.rotation === 270
      ? { width: p.height, height: p.width }
      : { width: p.width, height: p.height },
  );
}

export interface StackLayout {
  readonly zoom: number;
  /** CSS px per point at this zoom. */
  readonly scale: number;
  readonly gap: number;
  /** Top of each page, CSS px from the top of the stack. */
  readonly tops: Float64Array;
  readonly widths: Float64Array;
  readonly heights: Float64Array;
  readonly totalHeight: number;
  readonly maxWidth: number;
}

/** Pages stacked vertically with `gap` CSS px before, between and after them. */
export function stackLayout(sizes: readonly PageSize[], zoom: number, gap: number): StackLayout {
  const scale = zoom * CSS_PX_PER_PT;
  const n = sizes.length;
  const tops = new Float64Array(n);
  const widths = new Float64Array(n);
  const heights = new Float64Array(n);
  let y = gap;
  let maxWidth = 0;
  for (let i = 0; i < n; i++) {
    const s = sizes[i] ?? { width: 0, height: 0 };
    tops[i] = y;
    widths[i] = Math.round(s.width * scale);
    heights[i] = Math.round(s.height * scale);
    y += (heights[i] ?? 0) + gap;
    maxWidth = Math.max(maxWidth, widths[i] ?? 0);
  }
  return { zoom, scale, gap, tops, widths, heights, totalHeight: y, maxWidth };
}

/** The page whose box (with the gap after it) contains `y`; clamped to the document. */
export function pageAt(layout: StackLayout, y: number): number {
  const { tops } = layout;
  let lo = 0;
  let hi = tops.length - 1;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((tops[mid] ?? 0) <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface PageRange {
  readonly first: number;
  readonly last: number;
}

/** Pages that intersect [top, top + height), widened by `overscan` CSS px each way. */
export function visibleRange(
  layout: StackLayout,
  top: number,
  height: number,
  overscan = 0,
): PageRange {
  const n = layout.tops.length;
  if (n === 0) return { first: 0, last: -1 };
  const first = pageAt(layout, Math.max(0, top - overscan));
  // A page starts below the window only if its top is past the window's bottom.
  const bottom = top + height + overscan;
  let last = pageAt(layout, bottom);
  if ((layout.tops[last] ?? 0) >= bottom && last > first) last--;
  return { first, last: Math.min(n - 1, last) };
}

/** The page most of the viewport shows: the one under a line a third of the way down. */
export function currentPage(layout: StackLayout, top: number, height: number): number {
  return pageAt(layout, top + height / 3);
}

export type FitMode = 'width' | 'page';

/** Zoom that fits `page` into a viewport (CSS px) with `gap` around it, clamped to the zoom range. */
export function fitZoom(
  mode: FitMode,
  page: PageSize,
  viewport: { width: number; height: number },
  gap: number,
): number {
  if (page.width <= 0 || page.height <= 0) return 1;
  const byWidth = (viewport.width - 2 * gap) / (page.width * CSS_PX_PER_PT);
  const byHeight = (viewport.height - 2 * gap) / (page.height * CSS_PX_PER_PT);
  const zoom = mode === 'width' ? byWidth : Math.min(byWidth, byHeight);
  return clampZoom(zoom);
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** The next preset above (`+1`) or below (`-1`) the current zoom. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const eps = 1e-6;
  if (direction > 0) return ZOOM_STEPS.find((z) => z > zoom + eps) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - eps) ?? MIN_ZOOM;
}

/** How to render a page shown at `cssWidth` × `cssHeight` on a screen with `dpr`. */
export interface RenderPlan {
  /** Device pixels per point for the whole-page (or base) render. */
  readonly baseScale: number;
  /** Device pixels per point for tiles; undefined when the page is drawn whole. */
  readonly tileScale: number | undefined;
}

export function renderPlan(
  page: PageSize,
  cssScale: number,
  dpr: number,
  maxWhole = WHOLE_PAGE_MAX_PIXELS,
  maxBase = BASE_MAX_PIXELS,
): RenderPlan {
  const full = cssScale * dpr;
  const area = page.width * page.height;
  if (area <= 0 || area * full * full <= maxWhole) return { baseScale: full, tileScale: undefined };
  return { baseScale: Math.sqrt(maxBase / area), tileScale: full };
}

/** A tile: its key and its region of the page, in points (view space). */
export interface Tile {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Tiles of a page (`page` in points) that intersect `visible`, a rectangle in page CSS px at
 * `cssScale`. Tiles are `tileCss` CSS px square on a fixed grid, so keys stay stable while scrolling.
 */
export function visibleTiles(
  page: PageSize,
  cssScale: number,
  visible: { x: number; y: number; width: number; height: number },
  tileCss = TILE_CSS_PX,
): Tile[] {
  const tilePt = tileCss / cssScale;
  const x0 = Math.max(0, Math.floor(visible.x / tileCss));
  const y0 = Math.max(0, Math.floor(visible.y / tileCss));
  const x1 = Math.min(
    Math.ceil(page.width / tilePt),
    Math.ceil((visible.x + visible.width) / tileCss),
  );
  const y1 = Math.min(
    Math.ceil(page.height / tilePt),
    Math.ceil((visible.y + visible.height) / tileCss),
  );
  const tiles: Tile[] = [];
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const x = tx * tilePt;
      const y = ty * tilePt;
      tiles.push({
        key: `${String(tx)}:${String(ty)}`,
        x,
        y,
        width: Math.min(tilePt, page.width - x),
        height: Math.min(tilePt, page.height - y),
      });
    }
  }
  return tiles;
}
