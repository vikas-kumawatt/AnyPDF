import { describe, expect, it } from 'vitest';
import type { RawImage, Rgba } from '../types';
import { FIXTURES } from './fixtures';
import { role, withOpen, type ContractContext } from './context';
import { abortedSignal, expectEngineError } from './helpers';

/** True if every pixel equals `colour`. */
function isUniform(image: RawImage, colour: Rgba): boolean {
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const o = y * image.stride + x * 4;
      const d = image.data;
      if (
        d[o] !== colour.r ||
        d[o + 1] !== colour.g ||
        d[o + 2] !== colour.b ||
        d[o + 3] !== colour.a
      ) {
        return false;
      }
    }
  }
  return true;
}

function expectSize(image: RawImage, width: number, height: number): void {
  expect(image.format).toBe('rgba8');
  expect(
    Math.abs(image.width - Math.round(width)),
    `width ${String(image.width)} vs ${String(width)}`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(image.height - Math.round(height)),
    `height ${String(image.height)} vs ${String(height)}`,
  ).toBeLessThanOrEqual(1);
  expect(image.stride).toBeGreaterThanOrEqual(image.width * 4);
  expect(image.data.length).toBeGreaterThanOrEqual(
    image.stride * (image.height - 1) + image.width * 4,
  );
}

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 255 };

export function describeRendererContract(ctx: ContractContext): void {
  describe('renderer', () => {
    const renderer = () => role(ctx.engine(), 'renderer');

    it('shares handles with a loader in the same engine', () => {
      expect(
        ctx.engine().roles.loader,
        'a renderer needs a loader in the same engine',
      ).toBeDefined();
    });

    it('renders the whole page at round(size × scale) pixels', async () => {
      await withOpen(ctx.engine(), FIXTURES.mixedSizes, async (h) => {
        for (const [index, scale] of [
          [0, 1],
          [5, 2],
          [3, 0.25],
        ] as const) {
          const [w, ht] = FIXTURES.mixedSizes.pageSizes[index];
          expectSize(await renderer().renderPage(h, index, { scale }), w * scale, ht * scale);
        }
      });
    });

    it('applies /Rotate: 90° and 270° pages come out landscape', async () => {
      await withOpen(ctx.engine(), FIXTURES.rotated, async (h) => {
        expectSize(await renderer().renderPage(h, 1, { scale: 0.5 }), 841.89 / 2, 595.28 / 2);
        expectSize(await renderer().renderPage(h, 3, { scale: 0.5 }), 841.89 / 2, 595.28 / 2);
        expectSize(await renderer().renderPage(h, 2, { scale: 0.5 }), 595.28 / 2, 841.89 / 2);
      });
    });

    it('paints the default background (opaque white) on a blank page, and ink on a page with text', async () => {
      await withOpen(ctx.engine(), FIXTURES.blank, async (h) => {
        for (const index of FIXTURES.blank.blankPages) {
          expect(
            isUniform(await renderer().renderPage(h, index, { scale: 0.5 }), WHITE),
            `page ${String(index)}`,
          ).toBe(true);
        }
        expect(isUniform(await renderer().renderPage(h, 0, { scale: 0.5 }), WHITE)).toBe(false);
      });
    });

    it('honours the background option', async () => {
      const black: Rgba = { r: 0, g: 0, b: 0, a: 255 };
      const clear: Rgba = { r: 0, g: 0, b: 0, a: 0 };
      await withOpen(ctx.engine(), FIXTURES.blank, async (h) => {
        expect(
          isUniform(await renderer().renderPage(h, 1, { scale: 0.25, background: black }), black),
        ).toBe(true);
        if (renderer().capabilities.transparentBackground) {
          expect(
            isUniform(await renderer().renderPage(h, 1, { scale: 0.25, background: clear }), clear),
          ).toBe(true);
        }
      });
    });

    it('renders a region in view space when it supports regions', async () => {
      if (!renderer().capabilities.regions) return;
      await withOpen(ctx.engine(), FIXTURES.rotated, async (h) => {
        const region = { x: 100, y: 50, width: 300, height: 200 };
        expectSize(await renderer().renderPage(h, 1, { scale: 2, region }), 600, 400);
        await expectEngineError(
          renderer().renderPage(h, 0, {
            scale: 1,
            region: { x: 500, y: 0, width: 200, height: 100 },
          }),
          'invalid-argument',
        );
      });
    });

    it('rejects a render above maxPixels with limit-exceeded', async () => {
      const { maxPixels } = renderer().capabilities;
      expect(maxPixels).toBeGreaterThan(0);
      await withOpen(ctx.engine(), FIXTURES.report, async (h) => {
        const [info] = await role(ctx.engine(), 'loader').pageInfos(h);
        const area = (info?.width ?? 1) * (info?.height ?? 1);
        const scale = Math.sqrt((maxPixels * 4) / area);
        await expectEngineError(renderer().renderPage(h, 0, { scale }), 'limit-exceeded');
      });
    });

    it('rejects bad page indexes and scales with invalid-argument', async () => {
      await withOpen(ctx.engine(), FIXTURES.blank, async (h) => {
        for (const index of [-1, h.pageCount, 0.5]) {
          await expectEngineError(
            renderer().renderPage(h, index, { scale: 1 }),
            'invalid-argument',
          );
        }
        for (const scale of [0, -1, Number.NaN]) {
          await expectEngineError(renderer().renderPage(h, 0, { scale }), 'invalid-argument');
        }
      });
    });

    it('rejects an aborted signal with aborted and a closed handle with invalid-handle', async () => {
      const handle = await withOpen(ctx.engine(), FIXTURES.report, async (h) => {
        await expectEngineError(
          renderer().renderPage(h, 0, { scale: 1, signal: abortedSignal() }),
          'aborted',
        );
        return h;
      });
      await expectEngineError(renderer().renderPage(handle, 0, { scale: 1 }), 'invalid-handle');
    });
  });
}
