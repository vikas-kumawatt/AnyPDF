import { describe, expect, it } from 'vitest';
import { importsOfWorkerEntries, isWorkerEntry } from './worker-chunks.ts';

describe('worker chunk guard', () => {
  it('recognises worker entries, not the shared chunk', () => {
    expect(isWorkerEntry('_astro/tools.worker-CnlYWJW7.js')).toBe(true);
    expect(isWorkerEntry('_astro/blob-worker-BywkpniP.js')).toBe(true);
    expect(isWorkerEntry('_astro/worker-deps-5-8ocZ8v.js')).toBe(false);
    expect(isWorkerEntry('_astro/src-B7XcsUCb.js')).toBe(false);
  });

  it('reports a lazy chunk that imports its worker entry, and nothing else', () => {
    const dist: Record<string, string> = {
      '_astro/tools.worker-AAAAAAAA.js':
        'import{a as e}from"./worker-deps-BBBBBBBB.js";import("./src-CCCCCCCC.js");',
      '_astro/worker-deps-BBBBBBBB.js': 'export{}',
      '_astro/src-CCCCCCCC.js': 'import{a as e}from"./tools.worker-AAAAAAAA.js";',
      '_astro/ok-DDDDDDDD.js': 'import{a as e}from"./worker-deps-BBBBBBBB.js";',
      // A page that starts the worker holds its URL as a string: that is not an import.
      '_astro/ToolApp-EEEEEEEE.js':
        'var u=`/_astro/tools.worker-AAAAAAAA.js`;new Worker(u,{type:`module`});',
      '_astro/lazy-FFFFFFFF.js': 'import(`./tools.worker-AAAAAAAA.js`);',
    };
    expect(importsOfWorkerEntries(Object.keys(dist), (f) => dist[f] ?? '')).toEqual([
      '_astro/src-CCCCCCCC.js imports the worker entry tools.worker-AAAAAAAA.js',
      '_astro/lazy-FFFFFFFF.js imports the worker entry tools.worker-AAAAAAAA.js',
    ]);
  });
});
