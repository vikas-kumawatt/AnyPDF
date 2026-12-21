/**
 * Guards the worker bundles (P1-13). A chunk must never import a worker's entry file: WebKit runs a
 * module worker's entry again when one of its chunks imports it by URL, so the worker would expose
 * its job API twice and hold two copies of every class in the entry (`EngineError` stops matching
 * `instanceof`). `astro.config.ts` moves what workers share with their lazy chunks into
 * `worker-deps-*.js`; postbuild fails the build if anything still imports an entry.
 */
import { staticImports } from './size.ts';

/**
 * Module imports of a chunk: static ones and `import("…")`. Not `precache.ts`'s `allImports`, which
 * also counts every `"/_astro/….js"` string, such as the worker URL a page passes to `new Worker`.
 */
function moduleImports(code: string): string[] {
  const out = new Set(staticImports(code));
  for (const m of code.matchAll(/\bimport\(\s*(["'`])([^"'`$]+)\1\s*\)/g)) out.add(m[2] ?? '');
  return [...out];
}

/** Worker entries as Vite names them: `tools.worker-<hash>.js`, `blob-worker-<hash>.js`. */
export function isWorkerEntry(file: string): boolean {
  const name = file.split('/').pop() ?? '';
  return !name.startsWith('worker-deps-') && /worker-[\w-]+\.js$/.test(name);
}

/** `chunk → worker entry` for every JS file in `_astro/` that imports a worker entry. */
export function importsOfWorkerEntries(
  files: readonly string[],
  read: (file: string) => string,
): string[] {
  const problems: string[] = [];
  for (const file of files.filter((f) => f.startsWith('_astro/') && f.endsWith('.js'))) {
    for (const spec of moduleImports(read(file))) {
      const target = spec.split('/').pop() ?? '';
      if (isWorkerEntry(target)) problems.push(`${file} imports the worker entry ${target}`);
    }
  }
  return problems;
}
