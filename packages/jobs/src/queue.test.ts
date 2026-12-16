import { describe, expect, it } from 'vitest';
import { JobQueue } from './queue';
import type { JobPriority } from './types';

const item = (seq: number, priority: JobPriority) => ({ seq, priority });

describe('JobQueue', () => {
  it('orders interactive before batch, first in first out within a class', () => {
    const q = new JobQueue<ReturnType<typeof item>>();
    q.push(item(1, 'batch'));
    q.push(item(2, 'interactive'));
    q.push(item(3, 'batch'));
    q.push(item(4, 'interactive'));
    expect([...q].map((i) => i.seq)).toEqual([2, 4, 1, 3]);
  });

  it('removes and drains', () => {
    const q = new JobQueue<ReturnType<typeof item>>();
    const a = item(1, 'batch');
    q.push(a);
    q.push(item(2, 'batch'));
    expect(q.remove(a)).toBe(true);
    expect(q.remove(a)).toBe(false);
    expect(q.drain().map((i) => i.seq)).toEqual([2]);
    expect(q.size).toBe(0);
  });
});
