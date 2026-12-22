/**
 * Test helpers for framework tools in Node (Vitest only; nothing in the app imports this): corpus
 * files as `File`s, the tools worker's handlers over pdf-lib without a worker, and page rotations of
 * an output. `tools.test.ts` and every tool's own `run.test.ts` (`pnpm new:tool`, P1-24) use them.
 */
import { readFileSync } from 'node:fs';
import { EngineRegistry } from '@anypdf/engine-api';
import { createPdfLibEngine } from '@anypdf/engine-pdflib';
import type { JobContext, JobOptions } from '@anypdf/jobs';
import type { ToolJobs } from '@anypdf/tool-kit';
import { createToolHandlers, type ToolModule } from '@anypdf/tool-kit/worker';

/** A benchmark corpus file (`bench/corpus/files/<path>`), as the person's `File` would be. */
export const corpusFile = (path: string, name = path.split('/').pop() ?? path): File =>
  new File(
    [readFileSync(new URL(`../../../../bench/corpus/files/${path}`, import.meta.url))],
    name,
    { type: 'application/pdf' },
  );

/** `ToolJobs` that call the tools worker's handlers directly, with the engines it registers. */
export function toolJobs(modules: readonly ToolModule[]): ToolJobs {
  const engines = new EngineRegistry();
  engines.register({
    id: 'pdflib',
    roles: ['loader', 'assembler'],
    load: () => Promise.resolve(createPdfLibEngine()),
  });
  const handlers = createToolHandlers(modules, engines);
  const ctx = (o: JobOptions): JobContext => ({
    signal: o.signal ?? new AbortController().signal,
    progress: () => undefined,
    transfer: (v) => v,
  });
  return {
    runTool: (id, inputs, options, o) => handlers.run(ctx(o), id, inputs, options),
    zip: (entries, o) => handlers.zip(ctx(o), entries),
  };
}

/** The rotation of each page of a PDF output, so its length is the page count. */
export async function pageRotations(blob: Blob): Promise<number[]> {
  const loader = createPdfLibEngine().roles.loader;
  if (loader === undefined) throw new Error('no loader');
  const handle = await loader.open(new Uint8Array(await blob.arrayBuffer()));
  const infos = await loader.pageInfos(handle);
  await loader.close(handle);
  return infos.map((p) => p.rotation);
}
