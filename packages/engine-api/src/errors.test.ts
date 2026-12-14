import { describe, expect, it } from 'vitest';
import { raceAbort, throwIfAborted } from './abort';
import { ENGINE_ERROR_CODES, EngineError, isEngineError, toEngineError } from './errors';
import { normaliseRotation, sourceBytes } from './types';

describe('EngineError', () => {
  it('survives a structured-clone round trip through toJSON / fromJSON', () => {
    const error = new EngineError('wrong-password', 'nope', {
      engineId: 'pdfium',
      details: { attempt: 2 },
    });
    const copy = EngineError.fromJSON(structuredClone(error.toJSON()));
    expect(copy).toBeInstanceOf(EngineError);
    expect(copy).toMatchObject({
      code: 'wrong-password',
      message: 'nope',
      engineId: 'pdfium',
      details: { attempt: 2 },
    });
  });

  it('maps an unknown code from another version to internal', () => {
    expect(
      EngineError.fromJSON({
        name: 'EngineError',
        code: 'from-the-future',
        message: 'm',
        details: {},
      }).code,
    ).toBe('internal');
  });

  it('has unique codes', () => {
    expect(new Set(ENGINE_ERROR_CODES).size).toBe(ENGINE_ERROR_CODES.length);
  });
});

describe('toEngineError', () => {
  it('keeps EngineErrors and classifies aborts, memory failures and WASM traps', () => {
    const own = new EngineError('damaged-file', 'x');
    expect(toEngineError(own)).toBe(own);
    expect(toEngineError(new DOMException('stop', 'AbortError')).code).toBe('aborted');
    expect(toEngineError(new RangeError('Array buffer allocation failed')).code).toBe(
      'out-of-memory',
    );
    expect(toEngineError(new Error('Cannot enlarge memory arrays')).code).toBe('out-of-memory');
    expect(toEngineError(new WebAssembly.RuntimeError('unreachable'), 'qpdf')).toMatchObject({
      code: 'engine-crashed',
      engineId: 'qpdf',
    });
    const other = toEngineError('boom');
    expect(other.code).toBe('internal');
    expect(other.cause).toBe('boom');
    expect(isEngineError(other, 'internal')).toBe(true);
    expect(isEngineError(other, 'aborted')).toBe(false);
  });
});

describe('abort helpers', () => {
  it('throwIfAborted throws an aborted EngineError only when aborted', () => {
    expect(() => {
      throwIfAborted(undefined);
    }).not.toThrow();
    expect(() => {
      throwIfAborted(new AbortController().signal);
    }).not.toThrow();
    expect(() => {
      throwIfAborted(AbortSignal.abort());
    }).toThrow(expect.objectContaining({ code: 'aborted' }) as Error);
  });

  it('raceAbort settles with the promise, or rejects as soon as the signal aborts', async () => {
    await expect(raceAbort(Promise.resolve(1), new AbortController().signal)).resolves.toBe(1);
    const controller = new AbortController();
    const never = new Promise<number>(() => undefined);
    const raced = raceAbort(never, controller.signal);
    controller.abort();
    await expect(raced).rejects.toMatchObject({ code: 'aborted' });
  });
});

describe('types helpers', () => {
  it('normaliseRotation', () => {
    expect([0, 90, -90, 450, 720, 45].map(normaliseRotation)).toEqual([
      0,
      90,
      270,
      90,
      0,
      undefined,
    ]);
  });

  it('sourceBytes returns the same Uint8Array and reads Blobs', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(await sourceBytes(bytes)).toBe(bytes);
    expect(await sourceBytes(new Blob([bytes]))).toEqual(bytes);
  });
});
