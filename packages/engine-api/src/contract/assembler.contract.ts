import { describe, expect, it } from 'vitest';
import { FIXTURES, readFixture } from './fixtures';
import { role, withOpen, type ContractContext } from './context';
import { abortedSignal, expectEngineError } from './helpers';

export function describeAssemblerContract(ctx: ContractContext): void {
  describe('assembler', () => {
    const assembler = () => role(ctx.engine(), 'assembler');
    const inspect = (bytes: Uint8Array, password?: string) =>
      withOpen(
        ctx.verifier(),
        bytes,
        async (h) => ({ handle: h, pages: await role(ctx.verifier(), 'loader').pageInfos(h) }),
        password,
      );

    it('merges every page of several documents, in order', async () => {
      const out = await assembler().createFrom([
        { source: await readFixture(FIXTURES.report) },
        { source: await readFixture(FIXTURES.mixedSizes) },
      ]);
      const { handle, pages } = await inspect(out);
      expect(handle.pageCount).toBe(1 + FIXTURES.mixedSizes.pages);
      expect(pages[1]?.width).toBeCloseTo(FIXTURES.mixedSizes.pageSizes[0][0], 1);
      expect(pages[6]?.width).toBeCloseTo(FIXTURES.mixedSizes.pageSizes[5][0], 1);
    });

    it('selects, reorders and repeats pages', async () => {
      const out = await assembler().createFrom([
        { source: await readFixture(FIXTURES.mixedSizes), pages: [5, 0, 0, 2] },
      ]);
      const { pages } = await inspect(out);
      const sizes = FIXTURES.mixedSizes.pageSizes;
      expect(pages.map((p) => [Math.round(p.width), Math.round(p.height)])).toEqual(
        [5, 0, 0, 2].map((i) => [Math.round(sizes[i]?.[0] ?? 0), Math.round(sizes[i]?.[1] ?? 0)]),
      );
    });

    it('adds rotation through /Rotate on top of the existing rotation', async () => {
      const out = await assembler().createFrom([
        { source: await readFixture(FIXTURES.rotated), pages: [0, 1, 3], rotate: 90 },
      ]);
      const { pages } = await inspect(out);
      expect(pages.map((p) => p.rotation)).toEqual([90, 180, 0]);
      expect(pages[0]?.width).toBeCloseTo(595.28, 1);
    });

    it('needs the password of an encrypted input, and reports honestly whether encryption survives', async () => {
      const source = await readFixture(FIXTURES.encrypted);
      const { userPassword } = FIXTURES.encrypted.encrypted;
      await expectEngineError(assembler().createFrom([{ source }]), 'password-required');
      await expectEngineError(
        assembler().createFrom([{ source, password: 'wrong' }]),
        'wrong-password',
      );
      const out = await assembler().createFrom([{ source, password: userPassword }]);
      const { handle } = await inspect(out, userPassword);
      expect(handle.pageCount).toBe(1);
      expect(handle.encrypted, 'encrypted output must match preservesEncryption').toBe(
        assembler().capabilities.preservesEncryption,
      );
    });

    it('rejects no parts, out-of-range pages and non-PDF inputs', async () => {
      const source = await readFixture(FIXTURES.report);
      await expectEngineError(assembler().createFrom([]), 'invalid-argument');
      await expectEngineError(assembler().createFrom([{ source, pages: [1] }]), 'invalid-argument');
      await expectEngineError(
        assembler().createFrom([{ source, pages: [-1] }]),
        'invalid-argument',
      );
      await expectEngineError(
        assembler().createFrom([{ source }, { source: await readFixture(FIXTURES.notPdf) }]),
        'not-a-pdf',
      );
    });

    it('does not modify its inputs and honours an aborted signal', async () => {
      const source = await readFixture(FIXTURES.report);
      const copy = source.slice();
      await assembler().createFrom([{ source }, { source }]);
      expect(source).toEqual(copy);
      await expectEngineError(
        assembler().createFrom([{ source }], { signal: abortedSignal() }),
        'aborted',
      );
    });
  });
}
