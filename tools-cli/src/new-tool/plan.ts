/**
 * `pnpm new:tool` (P1-24): what a new framework tool needs, worked out from the repository as it is
 * and the PRD, without writing anything. `cli.ts` asks for the inputs and writes the plan; `check.ts`
 * (CI) writes one into the working tree, runs the repo's checks on it and takes it out again.
 *
 * The files follow the P1-13 samples (`apps/web/src/tools/merge-pdf`, `rotate-pdf`): a manifest
 * (`defineTool`), a run module (`defineToolRun`), a unit test, the two registration lines
 * (`manifests.ts`, `modules.ts`), the English strings under `tools.<ID>`, the English slug, a content
 * entry marked `draft: true` (so the build publishes no page with placeholder copy, P1-31) and an e2e
 * spec that skips itself while the entry is a draft. Placeholders say `TODO(<ID>)`.
 *
 * If the samples' shape changes (P1-21, P1-22), change the templates in `templates.ts`; the
 * acceptance check fails until they match the repository's rules again.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RESERVED_SEGMENTS, SLUG_PATTERN } from '../../../packages/i18n/src/slugs.ts';
import {
  contentTemplate,
  e2eTemplate,
  manifestTemplate,
  runTemplate,
  testTemplate,
  type ToolTemplateInput,
} from './templates.ts';

/** PRD §5 sections that are tools, by ID prefix, with their manifest category (`ToolCategory`). */
export const CATEGORY_BY_PREFIX = {
  ORG: 'organize',
  EDT: 'edit',
  CTP: 'convert-to-pdf',
  CFP: 'convert-from-pdf',
  OPT: 'optimize',
  SEC: 'security',
  VIEW: 'view',
  AI: 'ai',
  AUTO: 'automation',
} as const;
export type Prefix = keyof typeof CATEGORY_BY_PREFIX;
export type Category = (typeof CATEGORY_BY_PREFIX)[Prefix];

/** A PRD §5 tool ID: a tool section's prefix and two digits (`ORG-07`). PLAT-* are not tools. */
export const TOOL_ID_PATTERN = /^(ORG|EDT|CTP|CFP|OPT|SEC|VIEW|AI|AUTO)-\d{2}$/;

/**
 * Engines a generated tool can start from: those the tools worker registers
 * (`apps/web/src/tools/tools.worker.ts`; a unit test keeps the two in step). `preserves`/`drops`
 * describe what the stub run (a copy through the assembler) keeps, as in the Rotate sample.
 */
export const ENGINES = {
  'pdf-lib': {
    registryId: 'pdflib',
    roles: ['loader', 'assembler'],
    preserves: ['outline', 'links', 'forms', 'metadata'],
    drops: ['page-labels', 'tags', 'layers', 'attachments', 'xmp-metadata', 'javascript'],
  },
} as const;
export type EngineName = keyof typeof ENGINES;

export interface PrdFeature {
  readonly id: string;
  readonly name: string;
  readonly priority: 'P0' | 'P1' | 'P2';
}

/** The tool rows of PRD §5 (`| ORG-07 | Rotate by any angle | … | P1 |`), by ID. */
export function parsePrdFeatures(prd: string): Map<string, PrdFeature> {
  const start = prd.indexOf('\n## 5.');
  const end = prd.indexOf('\n## 6.', start);
  const section = prd.slice(start, end === -1 ? undefined : end);
  const out = new Map<string, PrdFeature>();
  for (const line of section.split('\n')) {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    const [id, name] = cells;
    const priority = cells.at(-1);
    if (id === undefined || name === undefined || !TOOL_ID_PATTERN.test(id)) continue;
    if (priority !== 'P0' && priority !== 'P1' && priority !== 'P2') continue;
    out.set(id, { id, name: name.replace(/\*\*/g, ''), priority });
  }
  return out;
}

/** A slug suggestion from the PRD name: `Rotate by any angle` → `rotate-by-any-angle`. */
export function suggestSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The default `{suffix}` of output names: the slug without `pdf` (`split-pdf` → `split`). */
export function suggestSuffix(slug: string): string {
  const words = slug.split('-').filter((w) => w !== 'pdf');
  return (words.length > 0 ? words : ['done']).join('-');
}

/** A JS identifier stem from the slug: `split-pdf` → `splitPdf`. */
export function identifierStem(slug: string): string {
  const stem = slug.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  return /^[0-9]/.test(stem) ? `tool${stem}` : stem;
}

export interface ToolRequest {
  readonly id: string;
  readonly slug: string;
  readonly engine?: string;
  /** The tool's English name; defaults to the PRD's. */
  readonly name?: string;
  readonly suffix?: string;
}

export interface PlannedFile {
  /** Relative to the repository root, with `/`. */
  readonly path: string;
  readonly content: string;
}

export interface ToolPlan {
  readonly input: ToolTemplateInput;
  /** New files. */
  readonly create: readonly PlannedFile[];
  /** Existing files with their new content. */
  readonly edit: readonly PlannedFile[];
}

/** Why a request can't be generated; `problems` lists every reason at once. */
export class ToolRequestError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.map((p) => `- ${p}`).join('\n'));
    this.name = 'ToolRequestError';
    this.problems = problems;
  }
}

/** Paths the generator reads and writes, relative to the repository root. */
export const PATHS = {
  prd: 'PRD.md',
  tools: 'apps/web/src/tools',
  manifests: 'apps/web/src/tools/manifests.ts',
  modules: 'apps/web/src/tools/modules.ts',
  worker: 'apps/web/src/tools/tools.worker.ts',
  strings: 'packages/i18n/locales/en/tools.json',
  slugs: 'packages/i18n/slugs',
  content: 'apps/web/src/content/tools',
  e2e: 'e2e',
} as const;

const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8');

/** Tool IDs and slugs already in use anywhere the generator writes. */
export interface RepoState {
  readonly prd: Map<string, PrdFeature>;
  /** Tool IDs with a manifest (`id: 'ORG-01'` in a tool folder's manifest.ts). */
  readonly manifestIds: ReadonlySet<string>;
  /** Tool IDs with strings in the English catalogue. */
  readonly stringIds: ReadonlySet<string>;
  /** Tool ID → slug, per slug file (`en`, `es`, …). */
  readonly slugFiles: ReadonlyMap<string, Readonly<Record<string, string>>>;
  /** Tool IDs with a content entry in any locale. */
  readonly contentIds: ReadonlySet<string>;
  /** Published English tool entries (not drafts) with their category, in file order. */
  readonly publishedTools: readonly { id: string; category: string }[];
  /** Folders under apps/web/src/tools. */
  readonly toolFolders: ReadonlySet<string>;
}

export function readRepoState(root: string): RepoState {
  const toolsDir = join(root, PATHS.tools);
  const toolFolders = new Set(
    readdirSync(toolsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name),
  );
  const manifestIds = new Set<string>();
  for (const folder of toolFolders) {
    const file = join(toolsDir, folder, 'manifest.ts');
    if (!existsSync(file)) continue;
    for (const m of readFileSync(file, 'utf8').matchAll(/\bid:\s*'([A-Z]+-\d+)'/g))
      if (m[1] !== undefined) manifestIds.add(m[1]);
  }
  const strings = JSON.parse(read(root, PATHS.strings)) as Record<string, unknown>;
  const slugFiles = new Map<string, Record<string, string>>();
  for (const file of readdirSync(join(root, PATHS.slugs)).filter((f) => f.endsWith('.json')))
    slugFiles.set(
      file.replace(/\.json$/, ''),
      JSON.parse(read(root, `${PATHS.slugs}/${file}`)) as Record<string, string>,
    );
  const contentIds = new Set<string>();
  const publishedTools: { id: string; category: string }[] = [];
  const contentDir = join(root, PATHS.content);
  for (const locale of readdirSync(contentDir, { withFileTypes: true })) {
    if (!locale.isDirectory()) continue;
    for (const file of readdirSync(join(contentDir, locale.name)).sort()) {
      const id = file.replace(/\.ya?ml$/, '');
      contentIds.add(id);
      if (locale.name !== 'en') continue;
      const yaml = readFileSync(join(contentDir, locale.name, file), 'utf8');
      const category = /^category:\s*(\S+)/m.exec(yaml)?.[1];
      if (category !== undefined && !/^draft:\s*true\s*$/m.test(yaml))
        publishedTools.push({ id, category });
    }
  }
  return {
    prd: parsePrdFeatures(read(root, PATHS.prd)),
    manifestIds,
    stringIds: new Set(Object.keys(strings).filter((k) => /^[A-Z]+-\d+$/.test(k))),
    slugFiles,
    contentIds,
    publishedTools,
    toolFolders,
  };
}

/** Every reason the request can't be generated in this repository; empty when it can. */
export function validateRequest(request: ToolRequest, state: RepoState): string[] {
  const problems: string[] = [];
  const { id, slug } = request;
  const engine = request.engine ?? 'pdf-lib';
  if (!TOOL_ID_PATTERN.test(id)) {
    problems.push(
      `"${id}" is not a PRD §5 tool ID: a tool section prefix (${Object.keys(CATEGORY_BY_PREFIX).join(', ')}), a hyphen and two digits, such as ORG-07`,
    );
  } else if (!state.prd.has(id)) {
    problems.push(`${id} is not in the PRD §5 feature catalogue (PRD.md); add it there first`);
  }
  const taken: string[] = [];
  if (state.manifestIds.has(id)) taken.push('a manifest in apps/web/src/tools');
  if (state.stringIds.has(id)) taken.push(`strings in ${PATHS.strings}`);
  for (const [code, file] of state.slugFiles)
    if (id in file) taken.push(`a slug in ${PATHS.slugs}/${code}.json`);
  if (state.contentIds.has(id)) taken.push(`a content entry in ${PATHS.content}`);
  if (taken.length > 0) problems.push(`${id} already exists: it has ${taken.join(', ')}`);

  if (!SLUG_PATTERN.test(slug)) {
    problems.push(`slug "${slug}" must be lowercase ASCII words joined by single hyphens`);
  } else {
    if (RESERVED_SEGMENTS.includes(slug))
      problems.push(`slug "${slug}" is a reserved first path segment (packages/i18n/src/slugs.ts)`);
    for (const [code, file] of state.slugFiles)
      for (const [other, s] of Object.entries(file))
        if (s === slug)
          problems.push(
            `slug "${slug}" is already used by ${other} in ${PATHS.slugs}/${code}.json`,
          );
    if (state.toolFolders.has(slug))
      problems.push(`slug "${slug}" already has a folder: ${PATHS.tools}/${slug}`);
  }
  if (!(engine in ENGINES))
    problems.push(
      `engine "${engine}" is not one the tools worker registers yet; choose ${Object.keys(ENGINES).join(', ')}`,
    );
  if (request.suffix !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.suffix))
    problems.push(`suffix "${request.suffix}" must be lowercase ASCII words joined by hyphens`);
  if (request.name !== undefined && (request.name.trim() === '' || request.name.length > 40))
    problems.push('name must be 1 to 40 characters (the content schema caps it at 40)');
  return problems;
}

/** Inserts an import after the last relative import and an item at the end of the array `marker` opens. */
export function addToRegistry(
  source: string,
  file: string,
  importLine: string,
  marker: RegExp,
  item: string,
): string {
  const imports = [...source.matchAll(/^import .+ from '\.\/.+';$/gm)];
  const last = imports.at(-1);
  const open = marker.exec(source);
  if (last === undefined || open === null) {
    throw new Error(
      `${file} no longer has the shape pnpm new:tool expects (relative imports and ${String(marker)}); update tools-cli/src/new-tool/plan.ts`,
    );
  }
  const close = source.indexOf(']', open.index + open[0].length);
  if (close === -1) throw new Error(`${file}: no closing ] after ${String(marker)}`);
  const inside = source.slice(open.index + open[0].length, close).trimEnd();
  const items = inside.trim() === '' ? item : `${inside.replace(/,$/, '')}, ${item}`;
  const withItem = `${source.slice(0, open.index + open[0].length)}${items}${source.slice(close)}`;
  const at = last.index + last[0].length;
  return `${withItem.slice(0, at)}\n${importLine}${withItem.slice(at)}`;
}

/** Adds `key` to a JSON object after the last key matching `after` (or at the end). */
export function addJsonKey(
  json: string,
  key: string,
  value: unknown,
  after: RegExp = /^[A-Z]+-\d+$/,
): string {
  const object = JSON.parse(json) as Record<string, unknown>;
  const keys = Object.keys(object);
  const lastMatch = keys.reduce((found, k, i) => (after.test(k) ? i : found), -1);
  const position = lastMatch === -1 ? keys.length : lastMatch + 1;
  const entries = Object.entries(object);
  entries.splice(position, 0, [key, value]);
  return `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
}

/** Everything the new tool needs, or `ToolRequestError` with every problem. Writes nothing. */
export function planTool(
  root: string,
  request: ToolRequest,
  state = readRepoState(root),
): ToolPlan {
  const problems = validateRequest(request, state);
  if (problems.length > 0) throw new ToolRequestError(problems);
  const feature = state.prd.get(request.id);
  if (feature === undefined) throw new ToolRequestError([`${request.id} is not in PRD §5`]);
  const prefix = request.id.split('-')[0] as Prefix;
  const category = CATEGORY_BY_PREFIX[prefix];
  const engineName = (request.engine ?? 'pdf-lib') as EngineName;
  const related =
    state.publishedTools.find((t) => t.category === category)?.id ?? state.publishedTools[0]?.id;
  if (related === undefined) throw new ToolRequestError(['no published tool page to relate to']);
  const stem = identifierStem(request.slug);
  const input: ToolTemplateInput = {
    id: request.id,
    slug: request.slug,
    name: request.name?.trim() ?? feature.name,
    prdName: feature.name,
    priority: feature.priority,
    category,
    engine: engineName,
    roles: ENGINES[engineName].roles,
    preserves: ENGINES[engineName].preserves,
    drops: ENGINES[engineName].drops,
    suffix: request.suffix ?? suggestSuffix(request.slug),
    manifestName: `${stem}Manifest`,
    toolName: `${stem}Tool`,
    related,
  };
  const folder = `${PATHS.tools}/${request.slug}`;
  return {
    input,
    create: [
      { path: `${folder}/manifest.ts`, content: manifestTemplate(input) },
      { path: `${folder}/run.ts`, content: runTemplate(input) },
      { path: `${folder}/run.test.ts`, content: testTemplate(input) },
      { path: `${PATHS.content}/en/${request.id}.yaml`, content: contentTemplate(input) },
      { path: `${PATHS.e2e}/tool-${request.slug}.spec.ts`, content: e2eTemplate(input) },
    ],
    edit: [
      {
        path: PATHS.manifests,
        content: addToRegistry(
          read(root, PATHS.manifests),
          PATHS.manifests,
          `import { ${input.manifestName} } from './${request.slug}/manifest.ts';`,
          /new ToolCatalogue\(\[/,
          input.manifestName,
        ),
      },
      {
        path: PATHS.modules,
        content: addToRegistry(
          read(root, PATHS.modules),
          PATHS.modules,
          `import { ${input.toolName} } from './${request.slug}/run.ts';`,
          /TOOL_MODULES: readonly ToolModule\[\] = \[/,
          input.toolName,
        ),
      },
      {
        path: PATHS.strings,
        content: addJsonKey(read(root, PATHS.strings), request.id, {
          action: `TODO(${request.id}) button label`,
        }),
      },
      {
        path: `${PATHS.slugs}/en.json`,
        content: addJsonKey(read(root, `${PATHS.slugs}/en.json`), request.id, request.slug),
      },
    ],
  };
}

/** The first PRD tool ID with nothing in the repository yet, in `prefix`'s section. */
export function firstFreeId(state: RepoState, prefix: Prefix = 'ORG'): string | undefined {
  for (const id of state.prd.keys()) {
    if (!id.startsWith(`${prefix}-`)) continue;
    const used =
      state.manifestIds.has(id) ||
      state.stringIds.has(id) ||
      state.contentIds.has(id) ||
      [...state.slugFiles.values()].some((f) => id in f);
    if (!used) return id;
  }
  return undefined;
}
