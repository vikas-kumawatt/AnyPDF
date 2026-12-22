/**
 * The framework tools end to end in Node: their manifests make valid forms with every string in the
 * English catalogue, and their real runs (pdf-lib through the engine registry, as in the tools
 * worker) give the right pages, rotations and names on corpus files. What the assembler keeps
 * (outline, links, fields: the `preserves` flags) is asserted by engine-pdflib's preservation tests
 * on the same corpus files (packages/engine-pdflib/src/preservation.test.ts).
 */
import { readFileSync } from 'node:fs';
import { EngineRegistry } from '@anypdf/engine-api';
import { createPdfLibEngine } from '@anypdf/engine-pdflib';
import { getTranslator } from '@anypdf/i18n/catalogues';
import type { JobContext, JobOptions } from '@anypdf/jobs';
import { describeOptions, runTool, type ToolJobs } from '@anypdf/tool-kit';
import { createToolHandlers } from '@anypdf/tool-kit/worker';
import { describe, expect, it } from 'vitest';
import { catalogue } from './manifests.ts';
import { TOOL_MODULES } from './modules.ts';

const corpus = (path: string, name = path.split('/').pop() ?? path) =>
  new File(
    [readFileSync(new URL(`../../../../bench/corpus/files/${path}`, import.meta.url))],
    name,
    {
      type: 'application/pdf',
    },
  );

function jobs(): ToolJobs {
  const engines = new EngineRegistry();
  engines.register({
    id: 'pdflib',
    roles: ['loader', 'assembler'],
    load: () => Promise.resolve(createPdfLibEngine()),
  });
  const handlers = createToolHandlers(TOOL_MODULES, engines);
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

async function pages(blob: Blob): Promise<number[]> {
  const loader = createPdfLibEngine().roles.loader;
  if (loader === undefined) throw new Error('no loader');
  const handle = await loader.open(new Uint8Array(await blob.arrayBuffer()));
  const infos = await loader.pageInfos(handle);
  await loader.close(handle);
  return infos.map((p) => p.rotation);
}

describe('framework tools', () => {
  it('every worker module has a manifest in the catalogue, and the other way round', () => {
    expect(TOOL_MODULES.map((m) => m.manifest.id).sort()).toEqual(catalogue.ids().sort());
  });

  it('every manifest makes a form whose strings exist in English', () => {
    const tr = getTranslator('en');
    for (const id of catalogue.ids()) {
      const manifest = catalogue.get(id);
      if (manifest === undefined) throw new Error(id);
      // The tool's name and page copy are in its content entry (P1-31); the build checks those.
      const keys = [`tools.${id}.action`];
      for (const field of describeOptions(id, manifest.options)) {
        keys.push(field.labelKey);
        if (field.hintKey !== undefined) keys.push(field.hintKey);
        if (field.kind === 'enum') keys.push(...field.valueKeys);
        if (field.kind === 'number' && field.unitKey !== undefined) keys.push(field.unitKey);
      }
      for (const flag of [...manifest.preserves, ...manifest.drops])
        keys.push(`app.tool.preserve.${flag}`);
      for (const key of keys) expect(tr.has(key), key).toBe(true);
    }
  });

  it('Merge PDF joins every page of every file, and warns when a password was removed', async () => {
    const merge = catalogue.get('ORG-01');
    if (merge === undefined) throw new Error('ORG-01');
    const files = [
      corpus('structure/links.pdf'),
      corpus('structure/outline-named-dests.pdf'),
      corpus('encrypted/aes-256-owner-only-restricted.pdf'),
    ];
    const result = await runTool(jobs(), merge, files, {});
    expect(result.outputs.map((o) => o.name)).toEqual(['links-merged.pdf']);
    expect(await pages(result.outputs[0]?.blob ?? new Blob())).toHaveLength(3 + 6 + 1);
    expect(result.warnings).toEqual([{ code: 'encryption-removed', input: 2 }]);
  });

  it('Rotate PDF turns every page and writes one file per input', async () => {
    const rotate = catalogue.get('ORG-06');
    if (rotate === undefined) throw new Error('ORG-06');
    const result = await runTool(
      jobs(),
      rotate,
      [corpus('structure/links.pdf'), corpus('structure/links.pdf')],
      {
        angle: '270',
      },
    );
    expect(result.outputs.map((o) => o.name)).toEqual([
      'links-rotated.pdf',
      'links-rotated (2).pdf',
    ]);
    for (const output of result.outputs) expect(await pages(output.blob)).toEqual([270, 270, 270]);
    expect(result.warnings).toEqual([]);
  });

  it('without a password provider, a file that needs a password fails with password-required for that input', async () => {
    const rotate = catalogue.get('ORG-06');
    if (rotate === undefined) throw new Error('ORG-06');
    await expect(
      runTool(jobs(), rotate, [corpus('encrypted/aes-256-user-password.pdf')], { angle: '90' }),
    ).rejects.toMatchObject({ code: 'password-required', details: { input: 0 } });
  });

  it('Merge offers Rotate as the next step', () => {
    expect(catalogue.continueTargets('ORG-01').map((t) => t.id)).toEqual(['ORG-06']);
  });
});
