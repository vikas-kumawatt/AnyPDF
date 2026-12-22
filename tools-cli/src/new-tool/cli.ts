/**
 * `pnpm new:tool` (P1-24): scaffold a framework tool (Development.md §5, packages/tool-kit/README.md).
 *
 *   pnpm new:tool                                   asks for each value (in a terminal)
 *   pnpm new:tool ORG-07 rotate-by-any-angle        ID and slug as arguments
 *   pnpm new:tool --id ORG-07 --slug rotate-by-any-angle --engine pdf-lib
 *
 * Options: --engine (default pdf-lib), --name (English name; default the PRD's), --suffix (output
 * name suffix; default the slug without "pdf"), --dry-run (list the files, write nothing), --help.
 */
import process, { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
  ENGINES,
  ToolRequestError,
  planTool,
  readRepoState,
  suggestSlug,
  type ToolRequest,
} from './plan.ts';
import { formatPlan, writePlan } from './write.ts';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const VALUED = ['id', 'slug', 'engine', 'name', 'suffix'] as const;
type Valued = (typeof VALUED)[number];

export interface CliArgs {
  readonly values: Partial<Record<Valued, string>>;
  readonly dryRun: boolean;
  readonly help: boolean;
}

/** `--key value`, `--key=value` and up to two positionals (ID, slug). Throws on anything else. */
export function parseArgs(argv: readonly string[]): CliArgs {
  const values: Partial<Record<Valued, string>> = {};
  const positionals: string[] = [];
  let dryRun = false;
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--') continue;
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--help' || arg === '-h') help = true;
    else if (arg.startsWith('--')) {
      const [flag = '', inline] = arg.slice(2).split(/=(.*)/s, 2);
      const key = VALUED.find((k) => k === flag);
      if (key === undefined) throw new Error(`Unknown option --${flag}`);
      const value = inline ?? argv[++i];
      if (value === undefined || value.startsWith('--')) throw new Error(`--${key} needs a value`);
      values[key] = value;
    } else positionals.push(arg);
  }
  if (positionals.length > 2) throw new Error(`Unexpected argument ${positionals[2] ?? ''}`);
  const [id, slug] = positionals;
  if (id !== undefined) values.id ??= id;
  if (slug !== undefined) values.slug ??= slug;
  return { values, dryRun, help };
}

const USAGE = `Usage: pnpm new:tool [<ID> <slug>] [--id ORG-07] [--slug rotate-by-any-angle]
                    [--engine ${Object.keys(ENGINES).join('|')}] [--name "English name"]
                    [--suffix rotated] [--dry-run]
Without an ID or slug, asks for them (in a terminal).`;

async function ask(values: CliArgs['values'], root: string): Promise<ToolRequest> {
  const missing = values.id === undefined || values.slug === undefined;
  if (!missing) return { ...values, id: values.id ?? '', slug: values.slug ?? '' };
  if (!stdin.isTTY) throw new Error(`Give an ID and a slug.\n${USAGE}`);
  const prd = readRepoState(root).prd;
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const id = (values.id ?? (await rl.question('PRD §5 tool ID (such as ORG-07): '))).trim();
    const feature = prd.get(id);
    if (feature !== undefined) stdout.write(`  ${feature.name} (${feature.priority})\n`);
    const suggested = feature === undefined ? '' : suggestSlug(feature.name);
    const slug =
      values.slug ??
      ((await rl.question(`English URL slug${suggested ? ` [${suggested}]` : ''}: `)).trim() ||
        suggested);
    const engine =
      values.engine ??
      ((await rl.question(`Engine (${Object.keys(ENGINES).join(', ')}) [pdf-lib]: `)).trim() ||
        'pdf-lib');
    return { ...values, id, slug, engine };
  } finally {
    rl.close();
  }
}

export async function main(argv: readonly string[], root = REPO_ROOT): Promise<number> {
  const args = parseArgs(argv);
  if (args.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  const request = await ask(args.values, root);
  const plan = await formatPlan(root, planTool(root, request));
  if (!args.dryRun) writePlan(root, plan);
  const verb = args.dryRun ? 'would create' : 'created';
  stdout.write(
    [
      `${plan.input.name} (${plan.input.id}), /en/${plan.input.slug}/:`,
      ...plan.create.map((f) => `  ${verb}  ${f.path}`),
      ...plan.edit.map((f) => `  ${args.dryRun ? 'would edit' : 'edited'}   ${f.path}`),
      '',
      `Next: implement run.ts (TODO(${plan.input.id})), replace the TODO strings, write the page copy`,
      `and delete its draft line; then pnpm check. Development.md §5 lists the rest.`,
      '',
    ].join('\n'),
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      if (error instanceof ToolRequestError) {
        process.stderr.write(`pnpm new:tool: can't create this tool:\n${error.message}\n`);
      } else {
        process.stderr.write(
          `pnpm new:tool: ${error instanceof Error ? error.message : String(error)}\n`,
        );
      }
      process.exitCode = 1;
    },
  );
}
