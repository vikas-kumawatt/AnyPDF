import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import { MAX_PRESETS, PresetStore, storageKey, type KeyValueStore } from './presets';

const schema = z.object({
  angle: z._default(z.enum(['90', '180']), '90'),
  keep: z._default(z.boolean(), false),
});

function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

describe('PresetStore (R-C9)', () => {
  it('remembers the last options per tool', () => {
    const store = memory();
    const a = new PresetStore('ORG-06', schema, store);
    expect(a.last()).toEqual({ options: { angle: '90', keep: false }, pattern: undefined });
    a.remember({ options: { angle: '180', keep: true }, pattern: '{name}-x' });
    expect(new PresetStore('ORG-06', schema, store).last()).toEqual({
      options: { angle: '180', keep: true },
      pattern: '{name}-x',
    });
    expect(new PresetStore('ORG-01', schema, store).last().options.angle).toBe('90');
  });

  it('saves, replaces (ignoring case), lists and removes named presets', () => {
    const p = new PresetStore('ORG-06', schema, memory());
    expect(
      p.save('Upside down', { options: { angle: '180', keep: false }, pattern: undefined }),
    ).toBe(true);
    expect(p.save('  ', { options: { angle: '90', keep: false }, pattern: undefined })).toBe(false);
    expect(
      p.save('UPSIDE DOWN', { options: { angle: '90', keep: true }, pattern: undefined }),
    ).toBe(true);
    expect(p.list()).toEqual([
      { name: 'UPSIDE DOWN', options: { angle: '90', keep: true }, pattern: undefined },
    ]);
    p.remove('UPSIDE DOWN');
    expect(p.list()).toEqual([]);
  });

  it('caps the number of presets', () => {
    const p = new PresetStore('ORG-06', schema, memory());
    const settings = { options: { angle: '90' as const, keep: false }, pattern: undefined };
    for (let i = 0; i < MAX_PRESETS; i++) expect(p.save(`p${String(i)}`, settings)).toBe(true);
    expect(p.save('one more', settings)).toBe(false);
  });

  it('survives data from an older version, damaged JSON and a store that throws', () => {
    const store = memory();
    store.data.set(
      storageKey('ORG-06'),
      JSON.stringify({
        v: 1,
        last: { options: { angle: '45', keep: true }, pattern: '{bad}' },
        presets: [
          { name: 'Old', options: { angle: 'x' } },
          { name: '', options: {} },
        ],
      }),
    );
    const p = new PresetStore('ORG-06', schema, store);
    expect(p.last()).toEqual({ options: { angle: '90', keep: true }, pattern: undefined });
    expect(p.list()).toEqual([
      { name: 'Old', options: { angle: '90', keep: false }, pattern: undefined },
    ]);

    store.data.set(storageKey('ORG-06'), '{not json');
    expect(p.list()).toEqual([]);

    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const q = new PresetStore('ORG-06', schema, broken);
    expect(q.last().options).toEqual({ angle: '90', keep: false });
    expect(q.save('x', q.last())).toBe(false);
    expect(new PresetStore('ORG-06', schema, undefined).remember(q.last())).toBe(false);
  });
});
