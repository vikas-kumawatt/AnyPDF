// Adapter behaviour that needs no WASM: a scripted stand-in for the Emscripten module.
import { isEngineError, type EngineAdapter, type EngineError } from '@anypdf/engine-api';
import { describe, expect, it } from 'vitest';
import { createQpdfEngine } from './engine';
import type { QpdfModule, QpdfModuleOptions, QpdfRuntime } from './runtime';

/** The adapter's two roles, failing the test if either is missing. */
function rolesOf(engine: EngineAdapter) {
  const { loader, structure } = engine.roles;
  if (loader === undefined || structure === undefined) throw new Error('missing roles');
  return { loader, structure };
}

const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< >>\nendobj\n');

/** A runtime whose `main` is `script`; records every argument list it was given. */
function scripted(
  script: (args: string[], io: QpdfModuleOptions, fs: Map<string, Uint8Array>) => number,
): { runtime: QpdfRuntime; calls: string[][]; instances: () => number } {
  const calls: string[][] = [];
  let instances = 0;
  const runtime: QpdfRuntime = {
    wasm: Object.create(null) as WebAssembly.Module,
    factory: (io) => {
      instances++;
      const fs = new Map<string, Uint8Array>();
      const module: QpdfModule = {
        callMain: (args) => {
          calls.push([...args]);
          const rc = script(args, io, fs);
          args.length = 0; // like Emscripten: the array is consumed
          return rc;
        },
        FS: {
          writeFile: (path, data) => fs.set(path, data.slice()),
          readFile: (path) => {
            const data = fs.get(path);
            if (data === undefined) throw new Error('ENOENT');
            return data;
          },
        },
      };
      return Promise.resolve(module);
    },
  };
  return { runtime, calls, instances: () => instances };
}

async function rejection(promise: Promise<unknown>): Promise<EngineError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(isEngineError(error)).toBe(true);
  return error as EngineError;
}

describe('qpdf adapter (scripted module)', () => {
  it('reports a module that fails to load as engine-unavailable', async () => {
    const error = await rejection(
      createQpdfEngine({ load: () => Promise.reject(new Error('nope')) }),
    );
    expect(error.code).toBe('engine-unavailable');
  });

  it('maps a trap in main() to engine-crashed and uses a fresh instance for every call', async () => {
    const s = scripted(() => {
      throw new WebAssembly.RuntimeError('unreachable');
    });
    const structure = rolesOf(
      await createQpdfEngine({ load: () => Promise.resolve(s.runtime) }),
    ).structure;
    expect((await rejection(structure.linearize(PDF))).code).toBe('engine-crashed');
    expect((await rejection(structure.repair(PDF))).code).toBe('engine-crashed');
    expect(s.instances()).toBe(2);
  });

  it('passes passwords only as arguments and never reports them', async () => {
    const secret = 'correct horse é';
    const s = scripted((args, io) => {
      io.printErr(`qpdf: /in.pdf: echoing ${args.join(' ')}`);
      return 2;
    });
    const logged: unknown[] = [];
    const original = { ...console };
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      console[level] = (...args: unknown[]) => logged.push(args);
    }
    try {
      const engine = await createQpdfEngine({ load: () => Promise.resolve(s.runtime) });
      const errors = [
        await rejection(rolesOf(engine).structure.decrypt(PDF, secret)),
        await rejection(
          rolesOf(engine).structure.encrypt(PDF, {
            algorithm: 'aes-256',
            userPassword: secret,
            ownerPassword: `${secret}-owner`,
            password: secret,
          }),
        ),
        await rejection(rolesOf(engine).loader.open(PDF, { password: secret })),
      ];
      const report = await rolesOf(engine).structure.check(PDF, { password: secret });
      for (const error of errors) {
        expect(error.code).toBe('damaged-file');
        expect(JSON.stringify(error.toJSON())).not.toContain('correct horse');
        expect(error.cause instanceof Error ? error.cause.message : '').not.toContain(
          'correct horse',
        );
      }
      expect(JSON.stringify(report)).not.toContain('correct horse');
      expect(s.calls.some((a) => a.includes(`--password=${secret}`))).toBe(true);
      expect(s.calls.some((a) => a.includes(`--user-password=${secret}`))).toBe(true);
    } finally {
      Object.assign(console, original);
    }
    expect(logged).toEqual([]);
  });

  it('rejects a password with a NUL, an empty owner password and RC4 before running qpdf', async () => {
    const s = scripted(() => 0);
    const structure = rolesOf(
      await createQpdfEngine({ load: () => Promise.resolve(s.runtime) }),
    ).structure;
    expect((await rejection(structure.decrypt(PDF, 'a\u0000b'))).code).toBe('invalid-argument');
    const base = { algorithm: 'aes-256', userPassword: 'u', ownerPassword: '' } as const;
    expect((await rejection(structure.encrypt(PDF, base))).code).toBe('invalid-argument');
    expect(
      (
        await rejection(
          structure.encrypt(PDF, { ...base, algorithm: 'rc4-128', ownerPassword: 'o' }),
        )
      ).code,
    ).toBe('unsupported-feature');
    expect(s.calls).toEqual([]);
  });

  it('reports a disposed engine as engine-unavailable', async () => {
    const s = scripted(() => 0);
    const engine = await createQpdfEngine({ load: () => Promise.resolve(s.runtime) });
    await engine.dispose();
    expect((await rejection(rolesOf(engine).structure.linearize(PDF))).code).toBe(
      'engine-unavailable',
    );
  });
});
