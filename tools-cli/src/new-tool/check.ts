/**
 * `pnpm new:tool:check` (P1-24 acceptance, run in CI): generates a tool into the working tree, runs
 * the repository's checks on what was generated, and always takes it out again.
 *
 * The tool is the first ORG feature of PRD §5 that has nothing in the repository yet, with the slug
 * `scaffold-check-<id>`. Checks, in order: Prettier, ESLint on every generated and edited file (the
 * P1-28 token rules, the i18n rules, the e2e origin-guard import rule), the token grep guard,
 * `i18n:check`, the full typecheck (Astro validates the content entry, `tsc` the e2e spec), the
 * generated unit test with `tools.test.ts` (registration and strings), and Playwright loading the
 * generated spec. With `--build`, also `pnpm build` (SEO and content checks included) and a check
 * that the draft tool got no page and no link.
 *
 * Needs `pnpm install` and, for Playwright to load the specs, `pnpm wasm:build pdfium`. Edited files
 * are restored to what they were before, so local changes to them survive; files it creates must
 * not exist yet.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { REPO_ROOT } from './cli.ts';
import { firstFreeId, planTool, readRepoState } from './plan.ts';
import { formatPlan, restore, writePlan, type Snapshot } from './write.ts';

function run(label: string, command: string, args: readonly string[]): void {
  process.stdout.write(`\n▶ ${label}: ${command} ${args.join(' ')}\n`);
  const result = spawnSync(command, args, { cwd: REPO_ROOT, stdio: 'inherit' });
  if (result.status !== 0)
    throw new Error(`${label} failed (exit ${String(result.status ?? result.signal)})`);
}

/** Every built HTML file under `dir`. */
function* htmlFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* htmlFiles(path);
    else if (name.endsWith('.html')) yield path;
  }
}

/** The draft tool must have no page and no link in any locale. */
function checkNotPublished(slug: string): void {
  const dist = join(REPO_ROOT, 'apps/web/dist');
  const page = join(dist, 'en', slug, 'index.html');
  if (existsSync(page)) throw new Error(`the draft tool was published: ${page}`);
  for (const file of htmlFiles(dist))
    if (readFileSync(file, 'utf8').includes(`/${slug}/`))
      throw new Error(`${file} links to the draft tool /${slug}/`);
  process.stdout.write(`✓ no page and no link for the draft tool /${slug}/\n`);
}

export async function check(build: boolean): Promise<void> {
  const state = readRepoState(REPO_ROOT);
  const id = firstFreeId(state, 'ORG');
  if (id === undefined) throw new Error('no free ORG tool ID in PRD §5 to generate');
  const slug = `scaffold-check-${id.toLowerCase()}`;
  let snapshot: Snapshot | undefined;
  const undo = () => {
    if (snapshot === undefined) return;
    restore(snapshot);
    snapshot = undefined;
    process.stdout.write('\nGenerated files removed, edited files restored.\n');
  };
  const interrupted = () => {
    undo();
    process.exit(130);
  };
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  try {
    const plan = await formatPlan(
      REPO_ROOT,
      planTool(REPO_ROOT, { id, slug, engine: 'pdf-lib' }, state),
    );
    snapshot = writePlan(REPO_ROOT, plan);
    const files = [...plan.create, ...plan.edit].map((f) => f.path);
    process.stdout.write(`Generated ${id} (${slug}):\n${files.map((f) => `  ${f}`).join('\n')}\n`);
    const code = files.filter((f) => /\.(?:ts|tsx|astro)$/.test(f));
    run('Format', 'pnpm', ['exec', 'prettier', '--check', ...files]);
    run('Lint', 'pnpm', ['exec', 'eslint', '--max-warnings=0', ...code]);
    run('Token guard', 'pnpm', ['run', 'lint:tokens']);
    run('i18n check', 'pnpm', ['run', 'i18n:check']);
    run('Typecheck', 'pnpm', ['run', 'typecheck']);
    run('Unit tests', 'pnpm', [
      'exec',
      'vitest',
      'run',
      '--project',
      'web',
      `apps/web/src/tools/${slug}/`,
      'apps/web/src/tools/tools.test.ts',
    ]);
    run('E2E spec loads', 'pnpm', [
      'exec',
      'playwright',
      'test',
      '--list',
      `e2e/tool-${slug}.spec.ts`,
    ]);
    if (build) {
      run('Build', 'pnpm', ['run', 'build']);
      checkNotPublished(slug);
    }
    process.stdout.write(`\n✓ pnpm new:tool output for ${id} passes the repository's checks.\n`);
  } finally {
    undo();
    process.off('SIGINT', interrupted);
    process.off('SIGTERM', interrupted);
  }
}

if (process.argv[1]?.endsWith('check.ts') === true) {
  const build = process.argv.includes('--build');
  check(build).catch((error: unknown) => {
    process.stderr.write(
      `\n✗ pnpm new:tool:check: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
}
