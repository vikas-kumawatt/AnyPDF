/**
 * The password flow (P1-21) through the real runner and worker handlers, over a stub engine whose
 * "encrypted" files name their password (`%PDF-1.7 locked:<password>`). The real engines (pdf-lib
 * decrypting, qpdf re-encrypting) are tested in apps/web/src/tools/tools.engines.test.ts.
 */
import { EngineError, EngineRegistry, type PdfSource } from '@anypdf/engine-api';
import { isCancellation, type JobContext, type JobOptions, type JobProgress } from '@anypdf/jobs';
import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import { defineTool, type ToolManifest } from './manifest';
import {
  withPassword,
  type PasswordAnswer,
  type PasswordProvider,
  type PasswordRequest,
} from './passwords';
import { runTool, type ToolJobs, type ToolResult } from './runner';
import { createToolHandlers, defineToolRun, type ToolInput } from './worker';

const SECRET = 'Zq7-unit-secret';
const OTHER = 'Kx4-other-secret';
const WRONG = 'Wr0ng-typed-guess';

function manifestFor(id: string, cardinality: 'one' | 'per-input'): ToolManifest {
  return defineTool({
    id,
    category: 'organize',
    priority: 'P2',
    inputs: { accept: ['application/pdf'], extensions: ['.pdf'], min: 1 },
    outputs: { types: ['application/pdf'], suffix: 'out', cardinality },
    options: z.object({}),
    capabilities: ['loader', 'assembler'],
    batchable: true,
    workflowable: true,
    preserves: [],
    drops: [],
  });
}

const perInput = manifestFor('TST-11', 'per-input');
const combined = manifestFor('TST-12', 'one');

async function text(source: PdfSource): Promise<string> {
  if (source instanceof Blob) return source.text();
  return new TextDecoder().decode(source);
}

/** A loader and assembler that check `locked:<password>` like an encrypted PDF. */
function stubEngines(): EngineRegistry {
  const engines = new EngineRegistry();
  const unlock = async (source: PdfSource, password: string | undefined) => {
    const body = await text(source);
    const lock = /locked:(\S+)/.exec(body)?.[1];
    if (lock === undefined) return { body, encrypted: false };
    if (password === undefined) throw new EngineError('password-required', 'Encrypted.');
    // Like the real adapters: the message never repeats the password that was tried.
    if (password !== lock) throw new EngineError('wrong-password', 'Wrong password.');
    return { body: body.replace(/locked:\S+/, 'opened'), encrypted: true };
  };
  engines.register({
    id: 'stub',
    roles: ['loader', 'assembler'],
    load: () =>
      Promise.resolve({
        info: { id: 'stub', version: '0', licence: 'Apache-2.0' },
        roles: {
          loader: {
            capabilities: { repairsOnOpen: false },
            open: async (source, options) => {
              const { encrypted } = await unlock(source, options?.password);
              return { id: 'h', engineId: 'stub', pageCount: 1, encrypted };
            },
            pageInfos: () => Promise.resolve([]),
            close: () => Promise.resolve(),
          },
          assembler: {
            capabilities: {
              preservesOutline: true,
              preservesAcroForm: true,
              preservesEncryption: false,
            },
            createFrom: async (parts) => {
              const bodies = [];
              for (const part of parts)
                bodies.push((await unlock(part.source, part.password)).body);
              return new TextEncoder().encode(bodies.join('+'));
            },
          },
        },
        dispose: () => Promise.resolve(),
      }),
  });
  return engines;
}

const tool = (manifest: ToolManifest) =>
  defineToolRun(manifest, async (ctx, inputs) => {
    const loader = await ctx.role('loader');
    const assembler = await ctx.role('assembler');
    for (const [i] of inputs.entries()) await loader.close(await ctx.openInput(i));
    if (manifest.outputs.cardinality === 'one') {
      const data = await assembler.createFrom(inputs.map((_, i) => ctx.part(i)));
      return [{ data, type: 'application/pdf' }];
    }
    const out = [];
    for (const [i] of inputs.entries()) {
      out.push({
        data: await assembler.createFrom([ctx.part(i)]),
        type: 'application/pdf',
        input: i,
      });
    }
    return out;
  });

interface Recorded {
  readonly runs: (readonly ToolInput[])[];
  readonly progress: JobProgress[];
  readonly encrypted: { source: Blob; userPassword: string; ownerPassword: string }[];
}

function jobs(options: { encrypt?: boolean } = {}): ToolJobs & Recorded {
  const handlers = createToolHandlers([tool(perInput), tool(combined)], stubEngines());
  const runs: (readonly ToolInput[])[] = [];
  const progress: JobProgress[] = [];
  const encrypted: Recorded['encrypted'] = [];
  const context = (o: JobOptions): JobContext => ({
    signal: o.signal ?? new AbortController().signal,
    progress: (p) => progress.push(p),
    transfer: (v) => v,
  });
  return {
    runs,
    progress,
    encrypted,
    runTool: (id, inputs, opts, o) => {
      runs.push(inputs);
      return handlers.run(context(o), id, inputs, opts);
    },
    zip: (entries, o) => handlers.zip(context(o), entries),
    ...(options.encrypt === true
      ? {
          encrypt: async (source: Blob, opts: { userPassword: string; ownerPassword: string }) => {
            encrypted.push({ source, ...opts });
            return new TextEncoder().encode(`${await source.text()} locked:${opts.userPassword}`);
          },
        }
      : {}),
  };
}

const pdf = (name: string, password?: string) =>
  new File([`%PDF-1.7 ${name}${password === undefined ? '' : ` locked:${password}`}`], name, {
    type: 'application/pdf',
  });

/** A provider that answers from a list and records what it was asked (never a real prompt). */
function scripted(
  answers: readonly (PasswordAnswer | undefined)[],
): PasswordProvider & { requests: PasswordRequest[] } {
  const requests: PasswordRequest[] = [];
  let next = 0;
  const provider = (request: PasswordRequest) => {
    requests.push(request);
    return Promise.resolve(answers[next++]);
  };
  return Object.assign(provider, { requests });
}

/** Every string a result, a warning or an error could carry, to check no password is among them. */
function everything(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    v instanceof Error
      ? {
          name: v.name,
          message: v.message,
          details: v instanceof EngineError ? v.details : undefined,
          cause: v.cause,
        }
      : v,
  );
}

describe('runTool with a password provider (P1-21)', () => {
  it('asks again after a wrong password, then runs with the right one', async () => {
    const j = jobs();
    const ask = scripted([{ password: WRONG }, { password: SECRET }]);
    const result = await runTool(j, perInput, [pdf('report.pdf', SECRET)], {}, { passwords: ask });
    expect(ask.requests.map((r) => [r.fileName, r.reason, r.attempt])).toEqual([
      ['report.pdf', 'required', 0],
      ['report.pdf', 'wrong', 1],
    ]);
    expect(await result.outputs[0]?.blob.text()).toBe('%PDF-1.7 report.pdf opened');
    // Three runs: none, the wrong password, the right one.
    expect(j.runs.map((inputs) => inputs[0]?.password)).toEqual([undefined, WRONG, SECRET]);
    // No structure engine: the prompt says the result won't have a password, and the result says so.
    expect(ask.requests[0]?.canKeepOnResult).toBe(false);
    expect(result.warnings).toEqual([{ code: 'encryption-removed', input: 0 }]);
  });

  it('cancelling the prompt rejects with password-required for that file, marked cancelled', async () => {
    const ask = scripted([undefined]);
    const error = await runTool(
      jobs(),
      perInput,
      [pdf('a.pdf'), pdf('b.pdf', SECRET)],
      {},
      {
        passwords: ask,
      },
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EngineError);
    expect(error).toMatchObject({
      code: 'password-required',
      details: { input: 1, cancelled: true },
    });
    expect(isCancellation(error)).toBe(false);
    expect(ask.requests.map((r) => r.fileName)).toEqual(['b.pdf']);
  });

  it('cancelling after a wrong password leaves no trace of the password in the error', async () => {
    const error = await runTool(
      jobs(),
      perInput,
      [pdf('a.pdf', SECRET)],
      {},
      {
        passwords: scripted([{ password: WRONG }, undefined]),
      },
    ).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'password-required' });
    expect(everything(error)).not.toContain(WRONG);
    expect(everything(error)).not.toContain(SECRET);
  });

  it('without a provider, a file that needs a password fails as before, naming the file', async () => {
    await expect(runTool(jobs(), perInput, [pdf('a.pdf', SECRET)], {})).rejects.toMatchObject({
      code: 'password-required',
      details: { input: 0 },
    });
  });

  it('cancelling the run while the prompt is open rejects as a cancellation', async () => {
    const controller = new AbortController();
    const provider: PasswordProvider = (request) =>
      new Promise((resolve) => {
        request.signal?.addEventListener('abort', () => {
          resolve(undefined);
        });
        controller.abort();
      });
    const error = await runTool(
      jobs(),
      perInput,
      [pdf('a.pdf', SECRET)],
      {},
      {
        passwords: provider,
        signal: controller.signal,
      },
    ).catch((e: unknown) => e);
    expect(isCancellation(error)).toBe(true);
  });

  it('asks for each encrypted file of one run, in order, and opens them all', async () => {
    const ask = scripted([{ password: SECRET }, { password: OTHER }]);
    const result = await runTool(
      jobs(),
      combined,
      [pdf('one.pdf', SECRET), pdf('plain.pdf'), pdf('two.pdf', OTHER)],
      {},
      { passwords: ask },
    );
    expect(ask.requests.map((r) => [r.fileName, r.reason])).toEqual([
      ['one.pdf', 'required'],
      ['two.pdf', 'required'],
    ]);
    expect(await result.outputs[0]?.blob.text()).toBe(
      '%PDF-1.7 one.pdf opened+%PDF-1.7 plain.pdf+%PDF-1.7 two.pdf opened',
    );
  });

  it('a fake batch of several encrypted files: one run per file, each asked once (the P1-22 contract)', async () => {
    const j = jobs({ encrypt: true });
    const files = [
      pdf('jan.pdf', SECRET),
      pdf('feb.pdf'),
      pdf('mar.pdf', OTHER),
      pdf('apr.pdf', SECRET),
    ];
    const typed: Record<string, string> = {
      'jan.pdf': SECRET,
      'mar.pdf': OTHER,
      'apr.pdf': SECRET,
    };
    const requests: PasswordRequest[] = [];
    const provider: PasswordProvider = (request) => {
      requests.push(request);
      const password = typed[request.fileName];
      return Promise.resolve(password === undefined ? undefined : { password, keepOnResult: true });
    };
    // What P1-22's queue does: the same options and provider for every file, batch priority, and
    // the runs overlapping. The React prompt shows one request at a time; this one answers at once.
    const results = await Promise.all(
      files.map((file) =>
        runTool(j, perInput, [file], {}, { passwords: provider, priority: 'batch' }),
      ),
    );
    expect(requests.map((r) => r.fileName).sort()).toEqual(['apr.pdf', 'jan.pdf', 'mar.pdf']);
    expect(requests.every((r) => r.reason === 'required' && r.canKeepOnResult === true)).toBe(true);
    expect(results.map((r: ToolResult) => r.warnings)).toEqual([
      [{ code: 'encryption-kept', input: 0 }],
      [],
      [{ code: 'encryption-kept', input: 0 }],
      [{ code: 'encryption-kept', input: 0 }],
    ]);
    expect(await results[2]?.outputs[0]?.blob.text()).toBe(
      `%PDF-1.7 mar.pdf opened locked:${OTHER}`,
    );
    expect(await results[1]?.outputs[0]?.blob.text()).toBe('%PDF-1.7 feb.pdf');
  });
});

describe('keeping the password on the result (still-open "Re-encrypt merged output")', () => {
  it('per-input: each result gets its own file password back, when the box stays ticked', async () => {
    const j = jobs({ encrypt: true });
    const result = await runTool(
      j,
      perInput,
      [pdf('a.pdf', SECRET), pdf('b.pdf', OTHER), pdf('c.pdf')],
      {},
      {
        passwords: scripted([
          { password: SECRET, keepOnResult: true },
          { password: OTHER, keepOnResult: false },
        ]),
      },
    );
    expect(j.encrypted.map((e) => [e.userPassword, e.ownerPassword])).toEqual([[SECRET, SECRET]]);
    expect(await result.outputs[0]?.blob.text()).toBe(`%PDF-1.7 a.pdf opened locked:${SECRET}`);
    expect(await result.outputs[1]?.blob.text()).toBe('%PDF-1.7 b.pdf opened');
    expect(result.warnings).toEqual([
      { code: 'encryption-kept', input: 0 },
      { code: 'encryption-removed', input: 1 },
    ]);
    // The sizes are the protected file's.
    expect(result.outputs[0]?.size).toBe(result.outputs[0]?.blob.size);
  });

  it('one result from several files: the first kept password, and the other file is told', async () => {
    const j = jobs({ encrypt: true });
    const result = await runTool(
      j,
      combined,
      [pdf('a.pdf', SECRET), pdf('b.pdf', OTHER)],
      {},
      {
        passwords: scripted([
          { password: SECRET, keepOnResult: true },
          { password: OTHER, keepOnResult: true },
        ]),
      },
    );
    expect(j.encrypted.map((e) => e.userPassword)).toEqual([SECRET]);
    expect(result.warnings).toEqual([
      { code: 'encryption-kept', input: 0 },
      { code: 'encryption-other-password', input: 1 },
    ]);
  });

  it('an unticked box leaves the result without a password, and says so', async () => {
    const j = jobs({ encrypt: true });
    const ask = scripted([{ password: SECRET, keepOnResult: false }]);
    const result = await runTool(
      j,
      combined,
      [pdf('a.pdf', SECRET), pdf('b.pdf')],
      {},
      {
        passwords: ask,
      },
    );
    expect(j.encrypted).toEqual([]);
    expect(result.warnings).toEqual([{ code: 'encryption-removed', input: 0 }]);
  });

  it('a failed encrypt fails the run instead of handing over an unprotected file', async () => {
    const j = jobs();
    const failing: ToolJobs = {
      ...j,
      encrypt: () => Promise.reject(new EngineError('engine-unavailable', 'No qpdf.')),
    };
    await expect(
      runTool(
        failing,
        perInput,
        [pdf('a.pdf', SECRET)],
        {},
        {
          passwords: scripted([{ password: SECRET, keepOnResult: true }]),
        },
      ),
    ).rejects.toMatchObject({ code: 'engine-unavailable' });
  });

  it('passwords never reach progress events, warnings or the result', async () => {
    const j = jobs({ encrypt: true });
    const result = await runTool(
      j,
      combined,
      [pdf('a.pdf', SECRET), pdf('b.pdf', OTHER)],
      {},
      {
        passwords: scripted([
          { password: WRONG },
          { password: SECRET, keepOnResult: true },
          { password: OTHER },
        ]),
      },
    );
    const visible = everything({
      progress: j.progress,
      warnings: result.warnings,
      names: result.outputs.map((o) => o.name),
      result: { ...result, outputs: [] },
    });
    for (const secret of [SECRET, OTHER, WRONG]) expect(visible).not.toContain(secret);
  });
});

describe('withPassword (the viewer and other single opens)', () => {
  const open = (lock: string | undefined) => (password: string | undefined) => {
    if (lock === undefined) return Promise.resolve('opened');
    if (password === undefined)
      return Promise.reject(new EngineError('password-required', 'Encrypted.'));
    if (password !== lock) return Promise.reject(new EngineError('password-required', 'No key.'));
    return Promise.resolve('opened');
  };

  it('does not ask for a file without a password', async () => {
    const ask = scripted([]);
    await expect(withPassword(open(undefined), ask, { fileName: 'a.pdf' })).resolves.toEqual({
      value: 'opened',
      password: undefined,
    });
    expect(ask.requests).toEqual([]);
  });

  it('treats a second "password required" as a wrong password, and returns the one that worked', async () => {
    const ask = scripted([{ password: WRONG }, { password: SECRET }]);
    const opened = await withPassword(open(SECRET), ask, { fileName: 'a.pdf' });
    expect(opened.password).toBe(SECRET);
    expect(ask.requests.map((r) => [r.reason, r.attempt, r.canKeepOnResult])).toEqual([
      ['required', 0, undefined],
      ['wrong', 1, undefined],
    ]);
  });

  it('rejects with password-required when cancelled, and passes other errors through', async () => {
    await expect(
      withPassword(open(SECRET), scripted([undefined]), { fileName: 'a.pdf' }),
    ).rejects.toMatchObject({ code: 'password-required', details: { cancelled: true } });
    await expect(
      withPassword(() => Promise.reject(new EngineError('damaged-file', 'x')), scripted([]), {
        fileName: 'a.pdf',
      }),
    ).rejects.toMatchObject({ code: 'damaged-file' });
  });
});
