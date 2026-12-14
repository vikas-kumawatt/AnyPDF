import { describe, expect, it, vi } from 'vitest';
import type { EngineAdapter, RoleKey } from './engine';
import { EngineError, isEngineError } from './errors';
import { EngineRegistry, type EngineDescriptor } from './registry';
import { createFakeEngine } from './testing/fake-engine';

function descriptor(
  id: string,
  roles: readonly RoleKey[] = ['loader', 'renderer'],
  extra: Partial<EngineDescriptor> = {},
): EngineDescriptor & { load: ReturnType<typeof vi.fn<EngineDescriptor['load']>> } {
  const load = vi.fn<EngineDescriptor['load']>(() => Promise.resolve(createFakeEngine({ id })));
  return { id, roles, load, ...extra } as EngineDescriptor & { load: typeof load };
}

async function rejection(promise: Promise<unknown>): Promise<EngineError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(EngineError);
  return error as EngineError;
}

describe('EngineRegistry', () => {
  it('loads nothing until a role is requested, then loads once', async () => {
    const registry = new EngineRegistry();
    const pdfium = descriptor('pdfium');
    registry.register(pdfium);
    expect(pdfium.load).not.toHaveBeenCalled();
    expect(registry.isLoaded('pdfium')).toBe(false);

    const loader = await registry.get('loader');
    const renderer = await registry.get('renderer');
    expect(pdfium.load).toHaveBeenCalledTimes(1);
    expect(registry.isLoaded('pdfium')).toBe(true);
    expect(loader.capabilities.repairsOnOpen).toBe(true);
    expect(renderer.capabilities.maxPixels).toBeGreaterThan(0);
  });

  it('shares one load between concurrent callers', async () => {
    const registry = new EngineRegistry();
    const pdfium = descriptor('pdfium');
    registry.register(pdfium);
    const [a, b] = await Promise.all([
      registry.engineFor('loader'),
      registry.engineFor('renderer'),
    ]);
    expect(a).toBe(b);
    expect(pdfium.load).toHaveBeenCalledTimes(1);
  });

  it('picks the preferred engine, then the highest priority, then the first registered', async () => {
    const registry = new EngineRegistry({ prefer: { text: 'third' } });
    registry.register(descriptor('first', ['loader', 'text']));
    registry.register(descriptor('second', ['loader', 'text'], { priority: 5 }));
    registry.register(descriptor('third', ['loader', 'text']));
    expect(registry.providers('loader').map((d) => d.id)).toEqual(['second', 'first', 'third']);
    expect(registry.providers('text').map((d) => d.id)).toEqual(['third', 'second', 'first']);
    expect((await registry.engineFor('text')).info.id).toBe('third');
    expect((await registry.engineFor('loader', { engineId: 'first' })).info.id).toBe('first');
  });

  it('rejects with engine-unavailable when no engine provides a role', async () => {
    const registry = new EngineRegistry();
    registry.register(
      descriptor('pdflib', ['assembler'], {
        load: () => Promise.resolve(createFakeEngine({ id: 'pdflib' })),
      }),
    );
    expect(registry.has('ocr')).toBe(false);
    expect((await rejection(registry.get('ocr'))).code).toBe('engine-unavailable');
    expect((await rejection(registry.get('assembler', { engineId: 'nope' }))).code).toBe(
      'engine-unavailable',
    );
    expect((await rejection(registry.engine('nope'))).code).toBe('engine-unavailable');
  });

  it('does not cache a failed load: the next call tries again', async () => {
    const registry = new EngineRegistry();
    let attempts = 0;
    registry.register({
      id: 'qpdf',
      roles: ['structure'],
      load: () => {
        attempts++;
        return attempts === 1
          ? Promise.reject(new Error('pack not installed'))
          : Promise.resolve(createFakeEngine({ id: 'qpdf' }));
      },
    });
    const error = await rejection(registry.get('structure'));
    expect(error.code).toBe('engine-unavailable');
    expect(error.engineId).toBe('qpdf');
    expect(error.cause).toBeInstanceOf(Error);
    expect(registry.isLoaded('qpdf')).toBe(false);
    await expect(registry.get('structure')).resolves.toBeDefined();
    expect(attempts).toBe(2);
  });

  it('rejects an adapter that lacks a declared role or has another id', async () => {
    const lacking: EngineAdapter = { ...createFakeEngine({ id: 'x' }), roles: {} };
    const dispose = vi.spyOn(lacking, 'dispose');
    const registry = new EngineRegistry();
    registry.register({ id: 'x', roles: ['loader'], load: () => Promise.resolve(lacking) });
    registry.register({
      id: 'y',
      roles: ['text'],
      load: () => Promise.resolve(createFakeEngine({ id: 'z' })),
    });
    expect((await rejection(registry.get('loader'))).code).toBe('engine-unavailable');
    expect(dispose).toHaveBeenCalled();
    expect((await rejection(registry.get('text'))).code).toBe('engine-unavailable');
  });

  it("aborting one caller's wait does not cancel the shared load", async () => {
    const registry = new EngineRegistry();
    let finish: (engine: EngineAdapter) => void = () => undefined;
    const load = vi.fn(() => new Promise<EngineAdapter>((resolve) => (finish = resolve)));
    registry.register({ id: 'pdfium', roles: ['loader'], load });
    const controller = new AbortController();
    const waiting = registry.get('loader', { signal: controller.signal });
    const other = registry.get('loader');
    controller.abort();
    expect((await rejection(waiting)).code).toBe('aborted');
    finish(createFakeEngine({ id: 'pdfium' }));
    await expect(other).resolves.toBeDefined();
    expect(load).toHaveBeenCalledTimes(1);
    expect((await rejection(registry.get('loader', { signal: AbortSignal.abort() }))).code).toBe(
      'aborted',
    );
  });

  it('dispose aborts pending loads and disposes loaded engines; they reload on demand', async () => {
    const registry = new EngineRegistry();
    const engine = createFakeEngine({ id: 'pdfium' });
    const dispose = vi.spyOn(engine, 'dispose');
    let signal: AbortSignal | undefined;
    registry.register({
      id: 'pdfium',
      roles: ['loader'],
      load: (ctx) => {
        signal = ctx.signal;
        return Promise.resolve(engine);
      },
    });
    await registry.get('loader');
    await registry.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(true);
    expect(registry.isLoaded('pdfium')).toBe(false);
    await registry.get('loader');
    expect(registry.isLoaded('pdfium')).toBe(true);
  });

  it('a load that finishes after dispose is disposed and reported as aborted', async () => {
    const registry = new EngineRegistry();
    const engine = createFakeEngine({ id: 'slow' });
    const dispose = vi.spyOn(engine, 'dispose');
    let finish: () => void = () => undefined;
    registry.register({
      id: 'slow',
      roles: ['loader'],
      load: () =>
        new Promise<EngineAdapter>((resolve) => {
          finish = () => {
            resolve(engine);
          };
        }),
    });
    const pending = registry.get('loader');
    await registry.dispose();
    finish();
    expect((await rejection(pending)).code).toBe('aborted');
    expect(dispose).toHaveBeenCalled();
    expect(registry.isLoaded('slow')).toBe(false);
  });

  it('rejects duplicate ids and engines without roles; unregister disposes', async () => {
    const registry = new EngineRegistry();
    registry.register(descriptor('a'));
    expect(() => {
      registry.register(descriptor('a'));
    }).toThrow(EngineError);
    expect(() => {
      registry.register(descriptor('b', []));
    }).toThrow(EngineError);
    const adapter = await registry.engine('a');
    const dispose = vi.spyOn(adapter, 'dispose');
    await registry.unregister('a');
    expect(dispose).toHaveBeenCalled();
    expect(registry.has('loader')).toBe(false);
    expect(
      isEngineError(await registry.get('loader').catch((e: unknown) => e), 'engine-unavailable'),
    ).toBe(true);
  });
});
