/**
 * Serves the core engines under /engines/ (architecture §7, P1-08): the PDFium glue and WASM from
 * `wasm/dist/pdfium/` (`pnpm wasm:build pdfium`, which `pnpm build` runs first), each with a
 * content hash in its name so `/engines/*` can be cached as immutable (public/_headers), plus the
 * licence files that ship with them (licence register finding F3).
 *
 * - The Astro integration copies the files into dist/engines/ after the build and serves them in
 *   `astro dev`.
 * - The Vite plugin provides `virtual:anypdf/engines`, which exports the URLs for worker init
 *   configs (src/jobs/scheduler.ts). Nothing imports the engines as modules: workers load them at
 *   run time, so they stay out of dist/_astro and out of the precache (still-open.md §6, P1-04).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

export const ENGINES_PATH = '/engines/';
export const VIRTUAL_ID = 'virtual:anypdf/engines';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const HASH_CHARS = 16;

export const WASM_DIST = fileURLToPath(new URL('../../../../wasm/dist/', import.meta.url));

export type EngineFileRole = 'glue' | 'wasm' | 'licence';

export interface ServedEngineFile {
  readonly engine: string;
  readonly role: EngineFileRole;
  /** Absolute path of the build output in wasm/dist/. */
  readonly source: string;
  /** Path the site serves it at, e.g. `/engines/pdfium/embedpdf.0123456789abcdef.wasm`. */
  readonly url: string;
  readonly sha256: string;
  readonly bytes: number;
}

/** The served engines: what `virtual:anypdf/engines` exports. */
export interface ServedEngine {
  readonly version: string;
  readonly glue: string;
  readonly wasm: string;
  readonly licences: readonly string[];
}

interface EngineSpec {
  readonly engine: string;
  readonly files: Readonly<Record<string, EngineFileRole>>;
}

/**
 * The engines in the app shell. PDFium only: qpdf has no published build yet (a Docker build), so
 * it comes from the pack manager (P1-07) with its compiled module passed to the qpdf pool.
 */
export const SERVED_ENGINES: readonly EngineSpec[] = [
  {
    engine: 'pdfium',
    files: {
      'embedpdf.browser.js': 'glue',
      'embedpdf.wasm': 'wasm',
      'licenses/embedpdf-LICENSE': 'licence',
      'licenses/embedpdf-NOTICE.md': 'licence',
    },
  },
];

interface BuildInfo {
  readonly engine: string;
  readonly version: string;
  readonly outputs: readonly { file: string; size: number; sha256: string }[];
}

export class EngineBuildMissing extends Error {
  override readonly name = 'EngineBuildMissing';
}

/**
 * `embedpdf.browser.js` → `embedpdf.browser.<hash>.js`; files without a web extension (licence
 * texts) are served as `.txt` so they open in a browser.
 */
export function hashedName(file: string, sha256: string): string {
  const name = basename(file);
  const ext = extname(name);
  const servedExt = ext === '.js' || ext === '.wasm' ? ext : '.txt';
  const stem = ext === '' ? name : name.slice(0, -ext.length);
  return `${stem}.${sha256.slice(0, HASH_CHARS)}${servedExt}`;
}

/** Reads wasm/dist and checks every served file against the sha256 its build recorded. */
export function servedEngineFiles(distDir: string = WASM_DIST): ServedEngineFile[] {
  const out: ServedEngineFile[] = [];
  for (const spec of SERVED_ENGINES) {
    const infoPath = join(distDir, spec.engine, 'build-info.json');
    if (!existsSync(infoPath)) {
      throw new EngineBuildMissing(
        `${spec.engine} is not built (${infoPath} missing): run \`pnpm wasm:build ${spec.engine}\``,
      );
    }
    const info = JSON.parse(readFileSync(infoPath, 'utf8')) as BuildInfo;
    for (const [file, role] of Object.entries(spec.files)) {
      const source = join(distDir, spec.engine, file);
      const recorded = info.outputs.find((o) => o.file === file);
      if (recorded === undefined || !existsSync(source)) {
        throw new EngineBuildMissing(
          `${spec.engine}/${file} is missing: run \`pnpm wasm:build ${spec.engine}\``,
        );
      }
      const data = readFileSync(source);
      const sha256 = createHash('sha256').update(data).digest('hex');
      if (sha256 !== recorded.sha256) {
        throw new Error(
          `${spec.engine}/${file} does not match the sha256 its build recorded: rebuild it with \`pnpm wasm:build ${spec.engine}\``,
        );
      }
      out.push({
        engine: spec.engine,
        role,
        source,
        url: `${ENGINES_PATH}${spec.engine}/${hashedName(file, sha256)}`,
        sha256,
        bytes: data.length,
      });
    }
  }
  return out;
}

/** The engines by name, as `virtual:anypdf/engines` exports them. */
export function servedEngines(
  files: readonly ServedEngineFile[],
  distDir: string = WASM_DIST,
): Record<string, ServedEngine> {
  const engines: Record<string, ServedEngine> = {};
  for (const spec of SERVED_ENGINES) {
    const mine = files.filter((f) => f.engine === spec.engine);
    const pick = (role: EngineFileRole): string => {
      const file = mine.find((f) => f.role === role);
      if (file === undefined) throw new Error(`${spec.engine} has no ${role} file`);
      return file.url;
    };
    const info = JSON.parse(
      readFileSync(join(distDir, spec.engine, 'build-info.json'), 'utf8'),
    ) as BuildInfo;
    engines[spec.engine] = {
      version: info.version,
      glue: pick('glue'),
      wasm: pick('wasm'),
      licences: mine.filter((f) => f.role === 'licence').map((f) => f.url),
    };
  }
  return engines;
}

/** Source of `virtual:anypdf/engines`. */
export function enginesModule(engines: Record<string, ServedEngine>): string {
  return `export const engines = ${JSON.stringify(engines)};\n`;
}

/** The minimal Vite plugin shape (apps/web doesn't depend on vite directly). */
export interface EnginesVitePlugin {
  readonly name: string;
  resolveId(id: string): string | undefined;
  load(id: string): string | undefined;
}

/** Provides `virtual:anypdf/engines`. */
export function enginesVitePlugin(distDir: string = WASM_DIST): EnginesVitePlugin {
  let source: string | undefined;
  return {
    name: 'anypdf:engines',
    resolveId: (id) => (id === VIRTUAL_ID ? RESOLVED_ID : undefined),
    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      source ??= enginesModule(servedEngines(servedEngineFiles(distDir), distDir));
      return source;
    },
  };
}

const TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

/** The Astro integration: virtual module, files in dist/engines/, and the same files in dev. */
export function enginesIntegration(distDir: string = WASM_DIST): AstroIntegration {
  return {
    name: 'anypdf:engines',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        // Fail early, with the command to run, rather than in the middle of the build. `astro sync`
        // (in `pnpm typecheck`) only writes types and never loads the virtual module, so it runs
        // on a fresh checkout before `pnpm wasm:build pdfium`.
        if (command !== 'sync') servedEngineFiles(distDir);
        updateConfig({ vite: { plugins: [enginesVitePlugin(distDir)] } });
      },
      'astro:server:setup': ({ server }) => {
        const byUrl = new Map(servedEngineFiles(distDir).map((f) => [f.url, f]));
        server.middlewares.use((req, res, next) => {
          const file = byUrl.get((req.url ?? '').split('?')[0] ?? '');
          if (file === undefined) {
            next();
            return;
          }
          res.setHeader('content-type', TYPES[extname(file.url)] ?? 'application/octet-stream');
          res.end(readFileSync(file.source));
        });
      },
      'astro:build:done': ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const files = servedEngineFiles(distDir);
        for (const file of files) {
          const target = join(root, file.url);
          mkdirSync(dirname(target), { recursive: true });
          copyFileSync(file.source, target);
        }
        logger.info(`${String(files.length)} engine files written to ${ENGINES_PATH}`);
      },
    },
  };
}
