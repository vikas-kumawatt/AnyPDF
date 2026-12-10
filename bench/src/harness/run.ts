/**
 * Benchmark harness: `pnpm bench`.
 *
 *   pnpm bench                                   # every built-in adapter, every task
 *   pnpm bench --adapter baseline-sniff          # one adapter (comma-separated list)
 *   pnpm bench --adapter ./path/to/engine.ts     # an engine module whose default export is an Adapter
 *   pnpm bench --task open,ocr --only scanned    # filter tasks, and ids/categories by substring
 *   pnpm bench --out /tmp/results --timeout 60000
 *
 * It checks the corpus against the manifest (presence and sha256; generated files that were not
 * built are skipped and listed), runs each adapter on the files its tasks select, scores the
 * output with bench/src/metrics, and writes bench/results/<date>.json and <date>.html.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { FILES_DIR, MANIFEST_PATH, TRUTH_DIR, readManifest } from '../corpus/build.ts';
import type { ManifestEntry, Truth } from '../corpus/types.ts';
import { BENCH_DIR, sha256 } from '../gen/util.ts';
import { percentile } from '../metrics/index.ts';
import { BUILT_IN } from './adapters/index.ts';
import { renderHtml } from './report.ts';
import { score, selects } from './tasks.ts';
import {
  TASKS,
  type Adapter,
  type ResultRow,
  type Results,
  type Summary,
  type TaskKind,
  type TaskOutput,
} from './types.ts';

export interface RunOptions {
  adapters: Adapter[];
  tasks: readonly TaskKind[];
  only?: string;
  timeoutMs: number;
  log?: (line: string) => void;
}

interface Loaded {
  entry: ManifestEntry;
  path: string;
  bytes?: Uint8Array;
  truth?: Truth;
}

/** Verifies the corpus and loads truth; file bytes are read lazily per task. */
export function checkCorpus(entries: readonly ManifestEntry[]): {
  loaded: Loaded[];
  check: Results['corpusCheck'];
} {
  const missing: string[] = [];
  const mismatched: string[] = [];
  const notBuilt: string[] = [];
  const loaded: Loaded[] = [];
  for (const entry of entries) {
    const path = join(FILES_DIR, entry.file);
    if (!existsSync(path)) {
      (entry.storage === 'generated' ? notBuilt : missing).push(entry.id);
      continue;
    }
    const bytes = new Uint8Array(readFileSync(path));
    if (sha256(bytes) !== entry.sha256) {
      mismatched.push(entry.id);
      continue;
    }
    const truth = entry.truth
      ? (JSON.parse(readFileSync(join(TRUTH_DIR, entry.truth), 'utf8')) as Truth)
      : undefined;
    // Keep big files off the heap until a task needs them.
    loaded.push({
      entry,
      path,
      ...(bytes.length < 8 * 1024 * 1024 ? { bytes } : {}),
      ...(truth ? { truth } : {}),
    });
  }
  return {
    loaded,
    check: { entries: entries.length, checked: loaded.length, missing, mismatched, notBuilt },
  };
}

async function withTimeout<T>(p: Promise<T> | T, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve(p),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`timeout after ${String(ms)} ms`));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runBench(o: RunOptions): Promise<Results> {
  const started = Date.now();
  const manifestText = readFileSync(MANIFEST_PATH, 'utf8');
  const manifest = readManifest();
  const entries = manifest.entries.filter(
    (e) => !o.only || e.id.includes(o.only) || e.category.includes(o.only),
  );
  const { loaded, check } = checkCorpus(entries);
  const rows: ResultRow[] = [];
  for (const adapter of o.adapters) {
    for (const task of o.tasks) {
      if (!adapter.tasks.includes(task)) continue;
      for (const f of loaded) {
        if (!selects(task, f.entry, f.truth)) continue;
        const bytes = f.bytes ?? new Uint8Array(readFileSync(f.path));
        const base = { adapter: adapter.name, task, id: f.entry.id, category: f.entry.category };
        const t0 = performance.now();
        let out: TaskOutput;
        try {
          out = await withTimeout(
            adapter.run(task, {
              entry: f.entry,
              path: f.path,
              bytes,
              ...(f.entry.expect?.userPassword ? { password: f.entry.expect.userPassword } : {}),
              ...(task === 'redaction' && f.truth?.secrets ? { secrets: f.truth.secrets } : {}),
              ...(adapter.usesTruth && f.truth ? { truth: f.truth } : {}),
            }),
            o.timeoutMs,
          );
        } catch (err) {
          rows.push({
            ...base,
            ms: performance.now() - t0,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
            metrics: {},
          });
          continue;
        }
        const ms = performance.now() - t0;
        if (out.kind === 'unsupported') {
          rows.push({ ...base, ms, status: 'unsupported', note: out.reason, metrics: {} });
          continue;
        }
        const s = score(task, f.entry, f.truth, out, bytes.length);
        rows.push({
          ...base,
          ms,
          status: 'ok',
          metrics: s.metrics,
          ...(s.score !== undefined ? { score: s.score } : {}),
          ...(s.pass !== undefined ? { pass: s.pass } : {}),
          ...(s.note ? { note: s.note } : {}),
        });
      }
      o.log?.(
        `${adapter.name} ${task}: ${String(rows.filter((r) => r.adapter === adapter.name && r.task === task).length)} files`,
      );
    }
    await adapter.close?.();
  }
  return {
    schema: 1,
    corpus: manifest.corpus,
    manifestSha256: sha256(new TextEncoder().encode(manifestText)),
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      ...gitCommit(),
    },
    adapters: o.adapters.map((a) => ({
      name: a.name,
      version: a.version,
      description: a.description,
      tasks: a.tasks,
    })),
    corpusCheck: check,
    summaries: summarise(rows),
    rows,
  };
}

function gitCommit(): { gitCommit?: string } {
  try {
    return {
      gitCommit: execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: BENCH_DIR,
        encoding: 'utf8',
      }).trim(),
    };
  } catch {
    return {};
  }
}

export function summarise(rows: readonly ResultRow[]): Summary[] {
  const groups = new Map<string, ResultRow[]>();
  for (const r of rows) {
    const k = `${r.adapter}\u0000${r.task}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].map((g) => {
    const first = g[0];
    if (!first) throw new Error('empty group');
    const ok = g.filter((r) => r.status === 'ok');
    const scored = ok.filter((r) => r.score !== undefined);
    const passed = ok.filter((r) => r.pass !== undefined);
    const means: Record<string, number> = {};
    const keys = new Set(ok.flatMap((r) => Object.keys(r.metrics)));
    for (const k of keys) {
      const v = ok.map((r) => r.metrics[k]).filter((x): x is number => x !== undefined);
      means[k] = v.reduce((a, b) => a + b, 0) / v.length;
    }
    const ms = g.filter((r) => r.status !== 'unsupported').map((r) => r.ms);
    return {
      adapter: first.adapter,
      task: first.task,
      files: g.length,
      ok: ok.length,
      errors: g.filter((r) => r.status === 'error').length,
      unsupported: g.filter((r) => r.status === 'unsupported').length,
      ...(passed.length ? { passRate: passed.filter((r) => r.pass).length / passed.length } : {}),
      ...(scored.length
        ? { meanScore: scored.reduce((a, r) => a + (r.score ?? 0), 0) / scored.length }
        : {}),
      means,
      msP50: percentile(ms, 50),
      msP95: percentile(ms, 95),
    };
  });
}

async function loadAdapter(spec: string): Promise<Adapter> {
  const builtIn = BUILT_IN[spec];
  if (builtIn) return builtIn;
  if (!spec.endsWith('.ts') && !spec.endsWith('.js') && !spec.endsWith('.mjs'))
    throw new Error(`unknown adapter "${spec}" (built-in: ${Object.keys(BUILT_IN).join(', ')})`);
  const mod = (await import(
    pathToFileURL(isAbsolute(spec) ? spec : resolve(process.cwd(), spec)).href
  )) as { default?: Adapter };
  if (!mod.default) throw new Error(`${spec} has no default export`);
  return mod.default;
}

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const adapters = await Promise.all(
    (arg(args, '--adapter') ?? Object.keys(BUILT_IN).join(',')).split(',').map(loadAdapter),
  );
  const taskArg = arg(args, '--task');
  const tasks = taskArg ? (taskArg.split(',') as TaskKind[]) : TASKS;
  for (const t of tasks)
    if (!(TASKS as readonly string[]).includes(t))
      throw new Error(`unknown task ${t} (tasks: ${TASKS.join(', ')})`);
  const only = arg(args, '--only');
  const outDir = resolve(arg(args, '--out') ?? join(BENCH_DIR, 'results'));
  const results = await runBench({
    adapters,
    tasks,
    ...(only ? { only } : {}),
    timeoutMs: Number(arg(args, '--timeout') ?? 120_000),
    log: (l) => {
      console.log(l);
    },
  });
  mkdirSync(outDir, { recursive: true });
  const stem = join(outDir, results.startedAt.slice(0, 10));
  writeFileSync(`${stem}.json`, JSON.stringify(results, null, 2) + '\n');
  writeFileSync(`${stem}.html`, renderHtml(results));
  const c = results.corpusCheck;
  console.log(
    `corpus: ${String(c.checked)}/${String(c.entries)} files verified; not built: ${String(c.notBuilt.length)}; missing: ${String(c.missing.length)}; sha256 mismatch: ${String(c.mismatched.length)}`,
  );
  for (const s of results.summaries) {
    console.log(
      `${s.adapter.padEnd(16)} ${s.task.padEnd(15)} files ${String(s.files).padStart(4)}  ok ${String(s.ok).padStart(4)}  ${s.meanScore !== undefined ? `score ${s.meanScore.toFixed(3)}` : ''}${s.passRate !== undefined ? `  pass ${(s.passRate * 100).toFixed(1)}%` : ''}`,
    );
  }
  console.log(`wrote ${stem}.json and ${stem}.html`);
  if (c.missing.length || c.mismatched.length) {
    console.error('corpus check failed: rebuild with `pnpm bench:corpus` or restore the files');
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
