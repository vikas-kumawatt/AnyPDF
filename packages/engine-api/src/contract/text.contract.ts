import { describe, expect, it } from 'vitest';
import type { PageText } from '../roles';
import { FIXTURES, readTruthText } from './fixtures';
import { role, withOpen, type ContractContext } from './context';
import {
  abortedSignal,
  characterErrorRate,
  codePoints,
  expectEngineError,
  hasForbiddenControls,
  normaliseText,
} from './helpers';

/** Checks the invariants every PageText must meet on a page of the given view size. */
function expectWellFormed(
  page: PageText,
  view: { width: number; height: number },
  charBoxes: boolean,
): void {
  const tolerance = 1;
  expect(hasForbiddenControls(page.text), 'C0 control characters in page text').toBe(false);
  for (const run of page.runs) {
    expect(run.text.length, 'empty run').toBeGreaterThan(0);
    expect(hasForbiddenControls(run.text), 'C0 control characters in a run').toBe(false);
    const { x, y, width, height } = run.box;
    for (const n of [x, y, width, height]) expect(Number.isFinite(n)).toBe(true);
    expect(width).toBeGreaterThanOrEqual(0);
    expect(height).toBeGreaterThanOrEqual(0);
    expect(x, `run "${run.text}" left of the page`).toBeGreaterThanOrEqual(-tolerance);
    expect(y, `run "${run.text}" above the page`).toBeGreaterThanOrEqual(-tolerance);
    expect(x + width, `run "${run.text}" right of the page`).toBeLessThanOrEqual(
      view.width + tolerance,
    );
    expect(y + height, `run "${run.text}" below the page`).toBeLessThanOrEqual(
      view.height + tolerance,
    );
    if (charBoxes)
      expect(run.chars?.length, `char boxes of "${run.text}"`).toBe(codePoints(run.text).length);
  }
}

export function describeTextContract(ctx: ContractContext): void {
  describe('text', () => {
    const text = () => role(ctx.engine(), 'text');
    const maxRate = ctx.subject.maxTextErrorRate ?? 0.05;

    it('shares handles with a loader in the same engine', () => {
      expect(
        ctx.engine().roles.loader,
        'a text extractor needs a loader in the same engine',
      ).toBeDefined();
    });

    it(`extracts the report's text within a character error rate of ${String(maxRate)}`, async () => {
      const [truth = ''] = await readTruthText(FIXTURES.report);
      const page = await withOpen(ctx.engine(), FIXTURES.report, (h) => text().pageText(h, 0));
      const rate = characterErrorRate(normaliseText(truth), normaliseText(page.text));
      expect(rate).toBeLessThanOrEqual(maxRate);
      const [info] = await withOpen(ctx.engine(), FIXTURES.report, (h) =>
        role(ctx.engine(), 'loader').pageInfos(h),
      );
      expectWellFormed(
        page,
        { width: info?.width ?? 0, height: info?.height ?? 0 },
        text().capabilities.charBoxes,
      );
    });

    it('gives boxes in view space on a rotated page', async () => {
      const truth = await readTruthText(FIXTURES.rotated);
      const page = await withOpen(ctx.engine(), FIXTURES.rotated, (h) => text().pageText(h, 1));
      expect(normaliseText(page.text)).toBe(normaliseText(truth[1] ?? ''));
      expectWellFormed(page, { width: 841.89, height: 595.28 }, text().capabilities.charBoxes);
    });

    it('returns no text and no runs for blank pages', async () => {
      await withOpen(ctx.engine(), FIXTURES.blank, async (h) => {
        for (const index of FIXTURES.blank.blankPages) {
          const page = await text().pageText(h, index);
          expect(page.text.trim()).toBe('');
          expect(page.runs).toEqual([]);
        }
      });
    });

    it('rejects bad page indexes, aborted signals and closed handles', async () => {
      const handle = await withOpen(ctx.engine(), FIXTURES.blank, async (h) => {
        for (const index of [-1, h.pageCount, 1.5]) {
          await expectEngineError(text().pageText(h, index), 'invalid-argument');
        }
        await expectEngineError(text().pageText(h, 0, { signal: abortedSignal() }), 'aborted');
        return h;
      });
      await expectEngineError(text().pageText(handle, 0), 'invalid-handle');
    });
  });
}
