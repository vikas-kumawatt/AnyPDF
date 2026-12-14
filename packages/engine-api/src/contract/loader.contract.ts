import { describe, expect, it } from 'vitest';
import { FIXTURES, readFixture } from './fixtures';
import { role, withOpen, type ContractContext } from './context';
import { abortedSignal, expectEngineError } from './helpers';

export function describeLoaderContract(ctx: ContractContext): void {
  describe('loader', () => {
    const loader = () => role(ctx.engine(), 'loader');

    it('opens a Uint8Array and reports page count, encryption and its engine id', async () => {
      const bytes = await readFixture(FIXTURES.report);
      const a = await loader().open(bytes);
      const b = await loader().open(bytes);
      try {
        expect(a).toMatchObject({ pageCount: 1, encrypted: false, engineId: ctx.engine().info.id });
        expect(b.id, 'handle ids must be unique').not.toBe(a.id);
      } finally {
        await loader().close(a);
        await loader().close(b);
      }
    });

    it('opens a Blob', async () => {
      const handle = await loader().open(
        new Blob([(await readFixture(FIXTURES.mixedSizes)).slice()]),
      );
      try {
        expect(handle.pageCount).toBe(FIXTURES.mixedSizes.pages);
      } finally {
        await loader().close(handle);
      }
    });

    it('does not modify, detach or transfer the input bytes', async () => {
      const bytes = await readFixture(FIXTURES.report);
      const copy = bytes.slice();
      await withOpen(ctx.engine(), bytes, () => Promise.resolve());
      expect(bytes.byteLength).toBe(copy.byteLength);
      expect(bytes).toEqual(copy);
    });

    it('reports crop box sizes in points, in page order', async () => {
      const infos = await withOpen(ctx.engine(), FIXTURES.mixedSizes, (h) => loader().pageInfos(h));
      expect(infos.map((p) => p.index)).toEqual([0, 1, 2, 3, 4, 5]);
      FIXTURES.mixedSizes.pageSizes.forEach(([w, h], i) => {
        expect(infos[i]?.width, `page ${String(i)} width`).toBeCloseTo(w, 1);
        expect(infos[i]?.height, `page ${String(i)} height`).toBeCloseTo(h, 1);
      });
    });

    it('normalises /Rotate to 0, 90, 180 or 270 (−90 → 270) and keeps sizes unrotated', async () => {
      const infos = await withOpen(ctx.engine(), FIXTURES.rotated, (h) => loader().pageInfos(h));
      expect(infos.map((p) => p.rotation)).toEqual(FIXTURES.rotated.rotations);
      for (const p of infos) {
        expect(p.width).toBeCloseTo(595.28, 1);
        expect(p.height).toBeCloseTo(841.89, 1);
      }
    });

    describe('encrypted files', () => {
      const { userPassword, ownerPassword } = FIXTURES.encrypted.encrypted;

      it('rejects with password-required when no password is given', async () => {
        await expectEngineError(
          loader().open(await readFixture(FIXTURES.encrypted)),
          'password-required',
        );
      });

      it('rejects with wrong-password for a wrong password', async () => {
        await expectEngineError(
          loader().open(await readFixture(FIXTURES.encrypted), { password: 'not-the-password' }),
          'wrong-password',
        );
      });

      it('opens with the user password or the owner password', async () => {
        for (const password of [userPassword, ownerPassword]) {
          const handle = await withOpen(
            ctx.engine(),
            FIXTURES.encrypted,
            (h) => Promise.resolve(h),
            password,
          );
          expect(handle).toMatchObject({ pageCount: 1, encrypted: true });
        }
      });

      it('ignores a password for a file that is not encrypted', async () => {
        const handle = await withOpen(
          ctx.engine(),
          FIXTURES.report,
          (h) => Promise.resolve(h),
          'unused',
        );
        expect(handle).toMatchObject({ pageCount: 1, encrypted: false });
      });
    });

    it('rejects files that are not PDFs with not-a-pdf', async () => {
      for (const fixture of [FIXTURES.notPdf, FIXTURES.empty]) {
        await expectEngineError(loader().open(await readFixture(fixture)), 'not-a-pdf');
      }
    });

    it('opens a damaged file with the right page count, or rejects with damaged-file', async () => {
      const opening = withOpen(ctx.engine(), FIXTURES.damaged, (h) => Promise.resolve(h));
      const outcome = await opening.then(
        (handle) => ({ handle }),
        () => undefined,
      );
      if (outcome === undefined) await expectEngineError(opening, 'damaged-file');
      else expect(outcome.handle.pageCount).toBe(FIXTURES.damaged.pages);
    });

    it('rejects a closed handle with invalid-handle, and closing twice does nothing', async () => {
      const handle = await loader().open(await readFixture(FIXTURES.report));
      await loader().close(handle);
      await loader().close(handle);
      await expectEngineError(loader().pageInfos(handle), 'invalid-handle');
    });

    it('rejects a handle from another engine with invalid-handle', async () => {
      const handle = await loader().open(await readFixture(FIXTURES.report));
      try {
        const foreign = { ...handle, engineId: `${handle.engineId}-other` };
        await expectEngineError(loader().pageInfos(foreign), 'invalid-handle');
      } finally {
        await loader().close(handle);
      }
    });

    it('rejects with aborted when the signal is already aborted', async () => {
      const bytes = await readFixture(FIXTURES.report);
      await expectEngineError(loader().open(bytes, { signal: abortedSignal() }), 'aborted');
      await withOpen(ctx.engine(), bytes, async (h) => {
        await expectEngineError(loader().pageInfos(h, { signal: abortedSignal() }), 'aborted');
      });
    });
  });
}
