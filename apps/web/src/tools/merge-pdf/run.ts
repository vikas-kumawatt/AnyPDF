/** Merge PDF (ORG-01): runs in the tools worker, through the engine roles only. */
import { defineToolRun } from '@anypdf/tool-kit/worker';
import { mergeManifest } from './manifest.ts';

export const mergeTool = defineToolRun(mergeManifest, async (ctx, inputs) => {
  const loader = await ctx.role('loader');
  const assembler = await ctx.role('assembler');
  // pdf-lib writes encrypted inputs out decrypted (P1-11). Say so; re-encrypting is P1-21's flow.
  for (const [i, input] of inputs.entries()) {
    ctx.progress({ stage: 'open', page: i, total: inputs.length });
    const handle = await loader.open(input.file, { signal: ctx.signal });
    try {
      if (handle.encrypted) ctx.warn('encryption-removed', i);
    } finally {
      await loader.close(handle);
    }
  }
  ctx.progress({ stage: 'assemble', page: 0, total: 1 });
  const bytes = await assembler.createFrom(
    inputs.map((input) => ({ source: input.file })),
    { signal: ctx.signal },
  );
  ctx.progress({ stage: 'assemble', page: 1, total: 1 });
  return [{ data: bytes, type: 'application/pdf' }];
});
