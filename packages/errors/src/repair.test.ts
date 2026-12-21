import { EngineError, type RepairResult } from '@anypdf/engine-api';
import { describe, expect, it, vi } from 'vitest';
import { RepairFailedError, describeError } from './describe';
import { offersRepair, repairAndReopen } from './repair';

const original = new Uint8Array([1, 2, 3]);
const repaired: RepairResult = { bytes: new Uint8Array([4, 5, 6]), changed: true, issues: [] };

describe('repairAndReopen', () => {
  it('is offered for damaged files and crashes only', () => {
    expect(offersRepair(describeError(new EngineError('damaged-file', 'x')))).toBe(true);
    expect(offersRepair(describeError(new EngineError('engine-crashed', 'x')))).toBe(true);
    expect(offersRepair(describeError(new EngineError('not-a-pdf', 'x')))).toBe(false);
    expect(offersRepair(describeError(new EngineError('password-required', 'x')))).toBe(false);
  });

  it('repairs, hands over the copy, then opens the repaired bytes, not the original', async () => {
    const signal = new AbortController().signal;
    const repair = vi.fn(() => Promise.resolve(repaired));
    const open = vi.fn((source: unknown) => Promise.resolve({ opened: source }));
    const onRepaired = vi.fn();
    const result = await repairAndReopen(original, { open, repair }, { signal, onRepaired });
    expect(repair).toHaveBeenCalledWith(original, { signal });
    expect(onRepaired).toHaveBeenCalledWith(repaired);
    expect(open).toHaveBeenCalledWith(repaired.bytes, { signal });
    expect(result).toEqual({ handle: { opened: repaired.bytes }, copy: repaired });
    expect([...original]).toEqual([1, 2, 3]);
  });

  it('passes the password to both calls', async () => {
    const repair = vi.fn(() => Promise.resolve(repaired));
    const open = vi.fn(() => Promise.resolve('h'));
    await repairAndReopen(original, { open, repair }, { password: 'pw' });
    expect(repair).toHaveBeenCalledWith(original, { password: 'pw' });
    expect(open).toHaveBeenCalledWith(repaired.bytes, { password: 'pw' });
  });

  it('is repair/failed when qpdf can’t rebuild the file or PDFium still can’t open it', async () => {
    const damaged = () => Promise.reject(new EngineError('damaged-file', 'x'));
    const open = vi.fn(() => Promise.resolve('h'));
    await expect(repairAndReopen(original, { open, repair: damaged })).rejects.toBeInstanceOf(
      RepairFailedError,
    );
    expect(open).not.toHaveBeenCalled();
    for (const code of ['damaged-file', 'not-a-pdf'] as const) {
      const error = await repairAndReopen(original, {
        repair: () => Promise.resolve(repaired),
        // A structured-clone copy, as it arrives from a worker.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the point of the test
        open: () => Promise.reject(new EngineError(code, 'x').toJSON()),
      }).catch((e: unknown) => e);
      expect(describeError(error).errorClass).toBe('repair/failed');
    }
  });

  it('passes every other error through, so it is described as usual', async () => {
    for (const code of [
      'not-a-pdf',
      'aborted',
      'out-of-memory',
      'engine-unavailable',
      'password-required',
    ] as const) {
      const error = new EngineError(code, 'x');
      await expect(
        repairAndReopen(original, { open: vi.fn(), repair: () => Promise.reject(error) }),
      ).rejects.toBe(error);
    }
    const wrong = new EngineError('wrong-password', 'x');
    const onRepaired = vi.fn();
    await expect(
      repairAndReopen(
        original,
        { repair: () => Promise.resolve(repaired), open: () => Promise.reject(wrong) },
        { onRepaired },
      ),
    ).rejects.toBe(wrong);
    expect(onRepaired).toHaveBeenCalledWith(repaired);
  });
});
