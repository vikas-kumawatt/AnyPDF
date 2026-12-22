/** Rotate PDF (ORG-06): runs in the tools worker, through the engine roles only. */
import type { Rotation } from '@anypdf/engine-api';
import { defineToolRun } from '@anypdf/tool-kit/worker';
import { rotateManifest } from './manifest.ts';

export const rotateTool = defineToolRun(rotateManifest, async (ctx, inputs, options) => {
  const loader = await ctx.role('loader');
  const assembler = await ctx.role('assembler');
  const rotate = Number(options.angle) as Rotation;
  const outputs = [];
  for (const [i] of inputs.entries()) {
    ctx.progress({ stage: 'rotate', page: i, total: inputs.length });
    // Names the file in a password or open error (P1-21) and records whether it was encrypted.
    await loader.close(await ctx.openInput(i));
    const data = await assembler.createFrom([ctx.part(i, { rotate })], { signal: ctx.signal });
    outputs.push({ data, type: 'application/pdf', input: i });
  }
  ctx.progress({ stage: 'rotate', page: inputs.length, total: inputs.length });
  return outputs;
});
