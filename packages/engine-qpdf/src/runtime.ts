/**
 * Runs the qpdf command-line module (wasm/engines/qpdf, built with `-fwasm-exceptions`) in memory.
 *
 * Two rules from the P0-03 spike (memory.md, 2026-12-10):
 * - `callMain` mutates the array it is given, so it always gets a copy.
 * - Every call gets a **fresh module instance**: no option, file or heap state survives from one call
 *   to the next. The compiled `WebAssembly.Module` is shared, so a new instance costs milliseconds.
 *
 * This file never loads anything itself: the caller passes the module factory and the compiled
 * WASM (from the pack cache in the app, from `wasm/dist/qpdf/` in tests). No network calls.
 */

/** The part of the Emscripten module (EM_CLI_FLAGS in wasm/common/env.sh) the adapter uses. */
export interface QpdfModule {
  callMain(args: string[]): number;
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
  };
}

/** Options the adapter passes to the Emscripten factory. */
export interface QpdfModuleOptions {
  /** argv[0]; qpdf prefixes its error messages with it. */
  thisProgram: string;
  print: (line: string) => void;
  printErr: (line: string) => void;
  instantiateWasm: (
    imports: WebAssembly.Imports,
    receiveInstance: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
  ) => object;
}

/** The default export of `qpdf.mjs`. */
export type QpdfModuleFactory = (options: QpdfModuleOptions) => Promise<QpdfModule>;

/** What the adapter needs to run qpdf: the factory from `qpdf.mjs` and the compiled `qpdf.wasm`. */
export interface QpdfRuntime {
  readonly factory: QpdfModuleFactory;
  readonly wasm: WebAssembly.Module;
}

export interface QpdfCall {
  /** Arguments after the program name. May contain passwords: never log them. */
  readonly args: readonly string[];
  /** Files written into the module's in-memory file system before the call. Copied, not kept. */
  readonly files: Readonly<Record<string, Uint8Array>>;
  /** File paths to read back after the call (missing files are left out of `outputs`). */
  readonly read?: readonly string[];
}

export interface QpdfResult {
  /** qpdf's exit code: 0 success, 2 error, 3 success with warnings. */
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly outputs: ReadonlyMap<string, Uint8Array>;
}

/** The module trapped (WASM `unreachable`, abort). Mapped to `engine-crashed` by the adapter. */
export class QpdfCrash extends Error {
  override readonly name = 'QpdfCrash';
}

/** Instantiates a fresh module, runs one qpdf command and returns its exit code, output and files. */
export async function runQpdf(runtime: QpdfRuntime, call: QpdfCall): Promise<QpdfResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  // If instantiation fails, Emscripten never settles the factory promise: race it with the failure.
  let failInstantiation: (error: unknown) => void = () => undefined;
  const instantiationFailed = new Promise<never>((_, reject) => {
    failInstantiation = reject;
  });
  const module = await Promise.race([
    runtime.factory({
      thisProgram: 'qpdf',
      print: (line) => stdout.push(line),
      printErr: (line) => stderr.push(line),
      instantiateWasm: (imports, receiveInstance) => {
        WebAssembly.instantiate(runtime.wasm, imports).then((instance) => {
          receiveInstance(instance, runtime.wasm);
        }, failInstantiation);
        return {};
      },
    }),
    instantiationFailed,
  ]);

  for (const [path, data] of Object.entries(call.files)) module.FS.writeFile(path, data);

  let exitCode: number;
  try {
    exitCode = module.callMain([...call.args]);
  } catch (error) {
    // With -fwasm-exceptions qpdf's own exceptions are caught inside main(); anything that escapes
    // is a trap or an abort, and this instance is not used again.
    throw new QpdfCrash(error instanceof Error ? error.message : String(error), { cause: error });
  }

  const outputs = new Map<string, Uint8Array>();
  for (const path of call.read ?? []) {
    try {
      // A copy, so the result does not keep the module's heap alive.
      outputs.set(path, module.FS.readFile(path).slice());
    } catch {
      // Not written: the caller decides from the exit code.
    }
  }
  return { exitCode, stdout: stdout.join('\n'), stderr: stderr.join('\n'), outputs };
}
