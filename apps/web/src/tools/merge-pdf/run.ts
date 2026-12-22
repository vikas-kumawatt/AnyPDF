/** Merge PDF (ORG-01): runs in the tools worker, through the engine roles only. */
import { defineToolRun } from '@anypdf/tool-kit/worker';
import { mergeManifest } from './manifest.ts';

export const mergeTool = defineToolRun(mergeManifest, async (ctx, inputs) => {
  const loader = await ctx.role('loader');
  const assembler = await ctx.role('assembler');
  // Open every input first: a file that needs a password stops the run here, naming the file, and
  // the runner asks for it (P1-21). pdf-lib writes encrypted inputs out decrypted (P1-11); the
  // runner puts the password back on the result or says it has none (`ctx.openInput` records it).
  for (const [i] of inputs.entries()) {
    ctx.progress({ stage: 'open', page: i, total: inputs.length });
    await loader.close(await ctx.openInput(i));
  }
  ctx.progress({ stage: 'assemble', page: 0, total: 1 });
  const bytes = await assembler.createFrom(
    inputs.map((_, i) => ctx.part(i)),
    { signal: ctx.signal },
  );
  ctx.progress({ stage: 'assemble', page: 1, total: 1 });
  return [{ data: bytes, type: 'application/pdf' }];
});
