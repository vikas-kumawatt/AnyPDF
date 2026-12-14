import { afterEach, describe, expect, it, vi } from 'vitest';

import { createStorageEstimateStore, hasRoomFor, toSnapshot } from './quota';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

describe('toSnapshot', () => {
  it('is unknown without a quota', () => {
    expect(toSnapshot(undefined).level).toBe('unknown');
    expect(toSnapshot({ usage: 5, quota: 0 }).level).toBe('unknown');
  });

  it('grades by free bytes and by fraction used', () => {
    expect(toSnapshot({ usage: 1 * GiB, quota: 10 * GiB }).level).toBe('ok');
    expect(toSnapshot({ usage: 8 * GiB, quota: 10 * GiB }).level).toBe('low');
    expect(toSnapshot({ usage: 100 * MiB, quota: 1 * GiB }).level).toBe('low');
    expect(toSnapshot({ usage: 900 * MiB, quota: 1 * GiB }).level).toBe('critical');
    expect(toSnapshot({ usage: 96 * GiB, quota: 100 * GiB }).level).toBe('critical');
  });

  it('never reports negative space', () => {
    const s = toSnapshot({ usage: 12, quota: 10 });
    expect(s.available).toBe(0);
    expect(s.fraction).toBe(1);
  });
});

describe('hasRoomFor', () => {
  it('keeps the critical margin free', () => {
    const s = toSnapshot({ usage: 0, quota: 1 * GiB });
    expect(hasRoomFor(s, 500 * MiB)).toBe(true);
    expect(hasRoomFor(s, 900 * MiB)).toBe(false);
  });

  it('lets the write decide when the quota is unknown', () => {
    expect(hasRoomFor(toSnapshot(undefined), 10 * GiB)).toBe(true);
  });
});

describe('createStorageEstimateStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('notifies subscribers when the estimate changes', async () => {
    let usage = 1 * GiB;
    vi.stubGlobal('navigator', {
      storage: { estimate: () => Promise.resolve({ usage, quota: 10 * GiB }) },
    });
    const store = createStorageEstimateStore({ intervalMs: 60_000 });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledTimes(1);
    });
    expect(store.getSnapshot().level).toBe('ok');

    await store.refresh();
    expect(listener).toHaveBeenCalledTimes(1);

    usage = 9.5 * GiB;
    await store.refresh();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().level).toBe('critical');
    unsubscribe();
  });
});
