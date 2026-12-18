/** Rotate PDF (ORG-06): runs in the tools worker, through the engine roles only. */
import type { Rotation } from '@anypdf/engine-api';
import { defineToolRun } from '@anypdf/tool-kit/worker';
import { rotateManifest } from './manifest.ts';

export const rotateTool = defineToolRun(rotateManifest, async (ctx, inputs, options) => {
  const loader = await ctx.role('loader');
  const assembler = await ctx.role('assembler');
  const rotate = Number(options.angle) as Rotation;
  const outputs = [];
  for (const [i, input] of inputs.entries()) {
    ctx.progress({ stage: 'rotate', page: i, total: inputs.length });
    const handle = await loader.open(input.file, { signal: ctx.signal });
    try {
      if (handle.encrypted) ctx.warn('encryption-removed', i);
    } finally {
      await loader.close(handle);
    }
    const data = await assembler.createFrom([{ source: input.file, rotate }], {
      signal: ctx.signal,
    });
    outputs.push({ data, type: 'application/pdf', input: i });
  }
  ctx.progress({ stage: 'rotate', page: inputs.length, total: inputs.length });
  return outputs;
});
