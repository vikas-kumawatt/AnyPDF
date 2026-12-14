/**
 * Shared value types for the engine roles.
 *
 * Conventions used by every role:
 * - **Page indexes are 0-based.**
 * - **Lengths are PDF points** (1/72 inch) unless a name says pixels.
 * - **View space**: the page as displayed, after its `/Rotate` is applied, with the origin at the
 *   top-left corner of the crop box and y growing downwards. Render regions and text boxes use it,
 *   so a viewer can overlay text on a rendered page without transforms of its own.
 */

/** A rectangle in view space (points), or in pixels where a name says so. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A page rotation, normalised to a multiple of 90 in [0, 360). `/Rotate -90` is reported as 270. */
export type Rotation = 0 | 90 | 180 | 270;

/** Colour components 0–255. Used for render backgrounds; not a UI colour (UI colours come from tokens). */
export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/**
 * PDF input. A `Blob` lets callers pass an OPFS `File` without reading it into the JS heap first
 * (architecture §4.3). Adapters must not detach, transfer or modify a `Uint8Array` they are given.
 */
export type PdfSource = Uint8Array | Blob;

/** Pixels in memory: 8-bit RGBA, rows top to bottom. `data` can be transferred to another thread. */
export interface RawImage {
  readonly width: number;
  readonly height: number;
  /** Bytes per row; at least `width * 4`. */
  readonly stride: number;
  readonly format: 'rgba8';
  readonly data: Uint8ClampedArray;
}

/** Progress of a long operation, reported in whatever unit the operation counts (usually pages). */
export interface EngineProgress {
  readonly done: number;
  readonly total: number;
}

/** Options every engine operation accepts. */
export interface OperationOptions {
  /** Cancels the operation; it then rejects with an `aborted` EngineError. */
  readonly signal?: AbortSignal;
  /** Called as work progresses. Optional for adapters to call; never required for correctness. */
  readonly onProgress?: (progress: EngineProgress) => void;
}

/** Reads a {@link PdfSource} into bytes. Returns the same `Uint8Array` if given one (never a copy to modify). */
export async function sourceBytes(source: PdfSource): Promise<Uint8Array> {
  if (source instanceof Uint8Array) return source;
  return new Uint8Array(await source.arrayBuffer());
}

/** Normalises any multiple of 90 (including negatives) to a {@link Rotation}; returns undefined otherwise. */
export function normaliseRotation(degrees: number): Rotation | undefined {
  if (!Number.isInteger(degrees) || degrees % 90 !== 0) return undefined;
  return (((degrees % 360) + 360) % 360) as Rotation;
}
