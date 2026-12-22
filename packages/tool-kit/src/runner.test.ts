import { EngineError, EngineRegistry } from '@anypdf/engine-api';
import type { JobContext, JobOptions, JobProgress } from '@anypdf/jobs';
import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import { ToolCatalogue } from './catalogue';
import { defineTool, type ToolManifest } from './manifest';
import { checkInputs, runTool, zipOutputs, type ToolJobs } from './runner';
import { createToolHandlers, defineToolRun } from './worker';

const echoManifest = defineTool({
  id: 'TST-01',
  category: 'organize',
  priority: 'P2',
  inputs: { accept: ['application/pdf'], extensions: ['.pdf'], min: 1, max: 3 },
  outputs: { types: ['application/pdf'], suffix: 'echo', cardinality: 'per-input' },
  options: z.object({ prefix: z._default(z.enum(['A', 'B']), 'A') }),
  capabilities: ['assembler'],
  batchable: true,
  workflowable: true,
  preserves: ['outline'],
  drops: ['tags'],
});

/** Writes each input back with a prefix, through an `assembler` role from the registry. */
const echo = defineToolRun(echoManifest, async (ctx, inputs, options) => {
  const assembler = await ctx.role('assembler');
  const out = [];
  for (const [i, input] of inputs.entries()) {
    ctx.progress({ stage: 'write', page: i, total: inputs.length });
    if (input.name.includes('warn')) ctx.warn('encryption-removed', i);
    const bytes = await assembler.createFrom([{ source: input.file }], { signal: ctx.signal });
    out.push({
      data: new Uint8Array([...new TextEncoder().encode(options.prefix), ...bytes]),
      type: 'application/pdf',
      input: i,
    });
  }
  return out;
});

function registry(): EngineRegistry {
  const engines = new EngineRegistry();
  engines.register({
    id: 'stub',
    roles: ['assembler'],
    load: () =>
      Promise.resolve({
        info: { id: 'stub', version: '0', licence: 'Apache-2.0' },
        roles: {
          assembler: {
            capabilities: {
              preservesOutline: true,
              preservesAcroForm: true,
              preservesEncryption: false,
            },
            createFrom: async (parts, options) => {
              options?.signal?.throwIfAborted();
              const first = parts[0]?.source;
              return first instanceof Blob
                ? new Uint8Array(await first.arrayBuffer())
                : new Uint8Array();
            },
          },
        },
        dispose: () => Promise.resolve(),
      }),
  });
  return engines;
}

/** The tools worker's handlers called directly, as the job system would call them. */
function directJobs(): ToolJobs & { progress: JobProgress[] } {
  const handlers = createToolHandlers([echo], registry());
  const progress: JobProgress[] = [];
  const context = (o: JobOptions): JobContext => ({
    signal: o.signal ?? new AbortController().signal,
    progress: (p) => {
      progress.push(p);
      o.onProgress?.(p);
    },
    transfer: (v) => v,
  });
  return {
    progress,
    runTool: (id, inputs, options, o) => handlers.run(context(o), id, inputs, options),
    zip: (entries, o) => handlers.zip(context(o), entries),
  };
}

const pdf = (name: string, body = '%PDF-1.7') =>
  new File([body], name, { type: 'application/pdf' });

describe('runTool', () => {
  it('runs a tool from its manifest and names each output after its input, without clashes', async () => {
    const jobs = directJobs();
    const result = await runTool(
      jobs,
      echoManifest,
      [pdf('a.pdf'), pdf('A.pdf', 'x'), pdf('warn.pdf')],
      { prefix: 'B' },
      {
        now: () => new Date(2026, 0, 1),
      },
    );
    expect(result.outputs.map((o) => o.name)).toEqual([
      'a-echo.pdf',
      'A-echo (2).pdf',
      'warn-echo.pdf',
    ]);
    expect(await result.outputs[1]?.blob.text()).toBe('Bx');
    expect(result.outputs[0]?.size).toBe(9);
    expect(result.warnings).toEqual([{ code: 'encryption-removed', input: 2 }]);
    expect(result.inputBytes).toBe(8 + 1 + 8);
    expect(jobs.progress.map((p) => p.page)).toEqual([0, 1, 2]);
  });

  it('applies a naming pattern', async () => {
    const result = await runTool(
      directJobs(),
      echoManifest,
      [pdf('in.pdf')],
      { prefix: 'A' },
      {
        pattern: '{date} {name}',
        now: () => new Date(2026, 4, 9),
      },
    );
    expect(result.outputs[0]?.name).toBe('2026-05-09 in.pdf');
  });

  it('rejects inputs and options the manifest does not allow, before any job', async () => {
    const jobs = directJobs();
    await expect(runTool(jobs, echoManifest, [], { prefix: 'A' })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    await expect(
      runTool(jobs, echoManifest, [pdf('a.pdf')], { prefix: 'C' } as never),
    ).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(jobs.progress).toEqual([]);
    expect(checkInputs(echoManifest, [])).toEqual({ code: 'too-few', min: 1 });
    expect(
      checkInputs(
        echoManifest,
        Array.from({ length: 4 }, () => pdf('a.pdf')),
      ),
    ).toEqual({ code: 'too-many', max: 3 });
    expect(
      checkInputs(echoManifest, [pdf('a.pdf'), new File(['x'], 'b.png', { type: 'image/png' })]),
    ).toEqual({
      code: 'wrong-type',
      names: ['b.png'],
    });
    // A file without a type is matched by its extension.
    expect(checkInputs(echoManifest, [new File(['x'], 'scan.PDF')])).toBeUndefined();
  });

  it('checks again in the worker, which trusts no caller', async () => {
    const handlers = createToolHandlers([echo], registry());
    const ctx: JobContext = {
      signal: new AbortController().signal,
      progress: () => undefined,
      transfer: (v) => v,
    };
    const input = { name: 'a.pdf', type: 'application/pdf', file: new Blob(['x']) };
    await expect(handlers.run(ctx, 'TST-01', [input], { prefix: 'Z' })).rejects.toBeInstanceOf(
      EngineError,
    );
    await expect(
      handlers.run(ctx, 'TST-01', [{ ...input, name: 'a.exe', type: 'x' }], {}),
    ).rejects.toThrow(/file type/);
    await expect(handlers.run(ctx, 'NOPE-01', [input], {})).rejects.toThrow(/No tool/);
    expect(await handlers.warm(ctx, 'TST-01')).toBe(true);
  });

  it('stops when cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runTool(
        directJobs(),
        echoManifest,
        [pdf('a.pdf')],
        { prefix: 'A' },
        { signal: controller.signal },
      ),
    ).rejects.toMatchObject({ code: 'aborted' });
  });

  it('zips outputs under the first output name', async () => {
    const jobs = directJobs();
    const result = await runTool(jobs, echoManifest, [pdf('a.pdf'), pdf('a.pdf')], { prefix: 'A' });
    const zip = await zipOutputs(jobs, result.outputs);
    expect(zip.name).toBe('a-echo.zip');
    expect(zip.blob.type).toBe('application/zip');
  });
});

describe('manifests and the catalogue', () => {
  it('checks a manifest when it is defined', () => {
    const bad = (patch: Partial<ToolManifest>) => () => defineTool({ ...echoManifest, ...patch });
    expect(bad({ id: 'merge' })).toThrow(/PRD tool ID/);
    expect(bad({ inputs: { ...echoManifest.inputs, min: 3, max: 2 } })).toThrow(/inconsistent/);
    expect(bad({ outputs: { ...echoManifest.outputs, suffix: 'Big Name' } })).toThrow(/suffix/);
    expect(bad({ drops: ['outline'] })).toThrow(/both preserved and dropped/);
  });

  it('offers as next steps the tools that read what a tool writes', () => {
    const png = defineTool({
      ...echoManifest,
      id: 'TST-02',
      inputs: { ...echoManifest.inputs, accept: ['image/png'], extensions: ['.png'] },
    });
    const other = defineTool({ ...echoManifest, id: 'TST-03', category: 'optimize' });
    const catalogue = new ToolCatalogue([echoManifest, png, other]);
    expect(catalogue.continueTargets('TST-01').map((t) => t.id)).toEqual(['TST-03']);
    expect(catalogue.continueTargets('NOPE')).toEqual([]);
    const ids = (file: { name: string; type: string }) => catalogue.toolsFor(file).map((t) => t.id);
    expect(ids({ name: 'a.pdf', type: 'application/pdf' })).toEqual(['TST-01', 'TST-03']);
    expect(ids({ name: 'A.PDF', type: '' })).toEqual(['TST-01', 'TST-03']);
    expect(ids({ name: 'scan.png', type: 'image/png' })).toEqual(['TST-02']);
    expect(ids({ name: 'notes.txt', type: 'text/plain' })).toEqual([]);
    expect(catalogue.byCategory('optimize').map((t) => t.id)).toEqual(['TST-03']);
    expect(() => new ToolCatalogue([echoManifest, echoManifest])).toThrow(/twice/);
  });
});
