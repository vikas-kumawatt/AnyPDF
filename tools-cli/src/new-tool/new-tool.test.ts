/**
 * `pnpm new:tool` (P1-24): ID and slug validation, PRD parsing, the registry edits and the files a
 * plan contains, against the real repository (read only; nothing is written except in a temporary
 * copy of the few files `writePlan`/`restore` touch). The full acceptance (generate, then typecheck,
 * lint and test the result) is `pnpm new:tool:check`, run in CI.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as prettier from 'prettier';
import { afterAll, describe, expect, it } from 'vitest';
import { parseArgs, REPO_ROOT } from './cli.ts';
import {
  ENGINES,
  PATHS,
  ToolRequestError,
  addJsonKey,
  addToRegistry,
  firstFreeId,
  identifierStem,
  parsePrdFeatures,
  planTool,
  readRepoState,
  suggestSlug,
  suggestSuffix,
  validateRequest,
} from './plan.ts';
import { formatPlan, restore, writePlan } from './write.ts';

const state = readRepoState(REPO_ROOT);
const free = firstFreeId(state, 'ORG');
if (free === undefined) throw new Error('no free ORG ID in PRD §5');
const freeId = free;
const slug = `test-${freeId.toLowerCase()}`;

const problems = (id: string, s: string, extra: Record<string, string> = {}) =>
  validateRequest({ id, slug: s, ...extra }, state);

describe('PRD §5', () => {
  it('reads tool rows with name and priority, and skips platform features', () => {
    const prd = parsePrdFeatures(
      [
        '## 4. Before',
        '| ORG-98 | Not in section 5 | x | PC | P0 |',
        '## 5. Feature catalog',
        '| ID | Feature | Details | Source | Priority |',
        '|---|---|---|---|---|',
        '| ORG-07 | Rotate by any angle | For straightening | PC | P1 |',
        '| EDT-03 | **Bold** name | | NEW | P2 |',
        '| PLAT-01 | Platform | | PC | P0 |',
        '## 6. Next',
        '| ORG-99 | After | x | PC | P0 |',
      ].join('\n'),
    );
    expect([...prd.values()]).toEqual([
      { id: 'ORG-07', name: 'Rotate by any angle', priority: 'P1' },
      { id: 'EDT-03', name: 'Bold name', priority: 'P2' },
    ]);
  });

  it('finds the real catalogue', () => {
    expect(state.prd.get('ORG-01')).toEqual({ id: 'ORG-01', name: 'Merge PDF', priority: 'P0' });
    expect(state.prd.size).toBeGreaterThan(100);
  });
});

describe('validation', () => {
  it('accepts a free PRD ID with a new slug', () => {
    expect(problems(freeId, slug)).toEqual([]);
  });

  it('refuses an ID that is not a PRD §5 tool ID', () => {
    for (const id of ['ORG-7', 'org-07', 'ORG-007', 'PLAT-01', 'XYZ-01', 'ORG07'])
      expect(problems(id, slug).join()).toMatch(/is not a PRD §5 tool ID/);
    expect(problems('ORG-99', slug)).toEqual([
      'ORG-99 is not in the PRD §5 feature catalogue (PRD.md); add it there first',
    ]);
  });

  it('refuses an ID that already exists, saying where', () => {
    const [problem] = problems('ORG-06', slug);
    expect(problem).toMatch(/^ORG-06 already exists: it has a manifest in apps\/web\/src\/tools/);
    expect(problem).toContain('strings in packages/i18n/locales/en/tools.json');
    expect(problem).toContain('a content entry');
    // A tool page without a manifest (OPT-01) exists too.
    expect(problems('OPT-01', slug).join()).toMatch(/OPT-01 already exists: it has a slug/);
  });

  it('refuses a slug that exists in any locale, is reserved, or is malformed', () => {
    expect(problems(freeId, 'rotate-pdf')).toContain(
      'slug "rotate-pdf" is already used by ORG-06 in packages/i18n/slugs/en.json',
    );
    expect(problems(freeId, 'pdf-drehen')).toEqual([
      'slug "pdf-drehen" is already used by ORG-06 in packages/i18n/slugs/de.json',
    ]);
    expect(problems(freeId, 'workspace')).toEqual([
      'slug "workspace" is a reserved first path segment (packages/i18n/src/slugs.ts)',
    ]);
    for (const bad of ['Split-PDF', 'split_pdf', 'split--pdf', '-split', 'split pdf', ''])
      expect(problems(freeId, bad).join()).toMatch(/lowercase ASCII words/);
  });

  it('refuses an engine the tools worker does not register, and bad names or suffixes', () => {
    expect(problems(freeId, slug, { engine: 'qpdf' })).toEqual([
      'engine "qpdf" is not one the tools worker registers yet; choose pdf-lib',
    ]);
    expect(problems(freeId, slug, { suffix: 'Bad Suffix', name: 'x'.repeat(41) })).toHaveLength(2);
  });

  it('knows only engines the tools worker registers, with the roles it gives them', () => {
    const worker = readFileSync(join(REPO_ROOT, PATHS.worker), 'utf8');
    for (const engine of Object.values(ENGINES)) {
      const roles = engine.roles.map((r) => `'${r}'`).join(', ');
      expect(worker).toContain(`id: '${engine.registryId}',\n    roles: [${roles}]`);
    }
  });
});

describe('naming helpers', () => {
  it('suggests slugs, suffixes and identifiers', () => {
    expect(suggestSlug('Rotate by any angle')).toBe('rotate-by-any-angle');
    expect(suggestSlug('Alternate & mix')).toBe('alternate-and-mix');
    expect(suggestSlug('Page boxes (prepress)')).toBe('page-boxes-prepress');
    expect(suggestSuffix('split-pdf')).toBe('split');
    expect(suggestSuffix('pdf-to-jpg')).toBe('to-jpg');
    expect(suggestSuffix('pdf')).toBe('done');
    expect(identifierStem('split-pdf')).toBe('splitPdf');
    expect(identifierStem('2-up')).toBe('tool2Up');
  });
});

describe('registry edits', () => {
  it('adds an import after the last relative import and an item to the list', () => {
    const source = [
      "import { A } from 'pkg';",
      "import { b } from './b/manifest.ts';",
      '',
      'export const all = new ToolCatalogue([b]);',
      '',
    ].join('\n');
    expect(
      addToRegistry(
        source,
        'x.ts',
        "import { c } from './c/manifest.ts';",
        /ToolCatalogue\(\[/,
        'c',
      ),
    ).toBe(
      [
        "import { A } from 'pkg';",
        "import { b } from './b/manifest.ts';",
        "import { c } from './c/manifest.ts';",
        '',
        'export const all = new ToolCatalogue([b, c]);',
        '',
      ].join('\n'),
    );
  });

  it('says so when the registry file changed shape', () => {
    expect(() => addToRegistry('export const x = 1;\n', 'x.ts', 'import', /\[/, 'c')).toThrow(
      /no longer has the shape pnpm new:tool expects/,
    );
  });

  it('adds a JSON key after the last tool ID, before the shared sections', () => {
    const json = '{\n  "ORG-01": {},\n  "page": {}\n}\n';
    expect(Object.keys(JSON.parse(addJsonKey(json, 'ORG-07', {})) as object)).toEqual([
      'ORG-01',
      'ORG-07',
      'page',
    ]);
  });
});

describe('the plan', () => {
  const plan = planTool(REPO_ROOT, { id: freeId, slug });

  it('creates the tool folder, content entry and e2e spec, and edits the registries', () => {
    expect(plan.create.map((f) => f.path)).toEqual([
      `apps/web/src/tools/${slug}/manifest.ts`,
      `apps/web/src/tools/${slug}/run.ts`,
      `apps/web/src/tools/${slug}/run.test.ts`,
      `apps/web/src/content/tools/en/${freeId}.yaml`,
      `e2e/tool-${slug}.spec.ts`,
    ]);
    expect(plan.edit.map((f) => f.path)).toEqual([
      PATHS.manifests,
      PATHS.modules,
      PATHS.strings,
      `${PATHS.slugs}/en.json`,
    ]);
    expect(plan.input).toMatchObject({
      category: 'organize',
      priority: state.prd.get(freeId)?.priority,
      name: state.prd.get(freeId)?.name,
      roles: ['loader', 'assembler'],
    });
  });

  it('marks every placeholder string, and the content entry as a draft', () => {
    const strings = JSON.parse(
      plan.edit.find((f) => f.path === PATHS.strings)?.content ?? '{}',
    ) as Record<string, { action: string }>;
    expect(strings[freeId]).toEqual({ action: `TODO(${freeId}) button label` });
    const yaml = plan.create.find((f) => f.path.endsWith('.yaml'))?.content ?? '';
    expect(yaml).toMatch(/^draft: true$/m);
    // Every text field but the PRD name is a marked placeholder.
    const texts = [...yaml.matchAll(/^\s*(?:- )?(?:\w+: )?"(.*)"$/gm)].map((m) => m[1] ?? '');
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts.filter((t) => t !== plan.input.name))
      expect(text).toMatch(new RegExp(`^TODO\\(${freeId}\\): `));
  });

  it('registers the new manifest and run module', () => {
    const [manifests, modules] = plan.edit;
    expect(manifests?.content).toContain(
      `import { ${plan.input.manifestName} } from './${slug}/manifest.ts';`,
    );
    expect(manifests?.content).toMatch(
      new RegExp(`new ToolCatalogue\\(\\[[^\\]]*, ${plan.input.manifestName}\\]`),
    );
    expect(modules?.content).toMatch(new RegExp(`= \\[[^\\]]*, ${plan.input.toolName}\\]`));
  });

  it('is formatted as the repository formats files', async () => {
    const formatted = await formatPlan(REPO_ROOT, plan);
    for (const file of [...formatted.create, ...formatted.edit]) {
      const config = (await prettier.resolveConfig(join(REPO_ROOT, file.path))) ?? {};
      expect(
        await prettier.check(file.content, { ...config, filepath: join(REPO_ROOT, file.path) }),
        file.path,
      ).toBe(true);
    }
  });

  it('refuses with every problem at once', () => {
    expect(() => planTool(REPO_ROOT, { id: 'ORG-01', slug: 'merge-pdf' })).toThrow(
      ToolRequestError,
    );
    try {
      planTool(REPO_ROOT, { id: 'ORG-01', slug: 'merge-pdf' });
    } catch (e) {
      expect((e as ToolRequestError).problems).toHaveLength(3);
    }
  });
});

describe('writing and restoring', () => {
  const copy = mkdtempSync(join(tmpdir(), 'anypdf-new-tool-'));
  afterAll(() => {
    rmSync(copy, { recursive: true, force: true });
  });

  it('writes the plan, refuses to overwrite, and restore puts everything back', () => {
    for (const path of [PATHS.manifests, PATHS.modules, PATHS.strings, `${PATHS.slugs}/en.json`])
      cpSync(join(REPO_ROOT, path), join(copy, path));
    cpSync(join(REPO_ROOT, PATHS.e2e, 'fixtures.ts'), join(copy, PATHS.e2e, 'fixtures.ts'));
    const plan = planTool(REPO_ROOT, { id: freeId, slug });
    const before = readFileSync(join(copy, PATHS.manifests), 'utf8');
    const snapshot = writePlan(copy, plan);
    for (const file of plan.create) expect(existsSync(join(copy, file.path))).toBe(true);
    expect(readFileSync(join(copy, PATHS.manifests), 'utf8')).not.toBe(before);
    expect(() => writePlan(copy, plan)).toThrow(/already exists/);
    restore(snapshot);
    for (const file of plan.create) expect(existsSync(join(copy, file.path))).toBe(false);
    expect(existsSync(join(copy, `apps/web/src/tools/${slug}`))).toBe(false);
    expect(existsSync(join(copy, 'apps/web/src/content/tools/en'))).toBe(false);
    expect(existsSync(join(copy, PATHS.e2e, 'fixtures.ts'))).toBe(true);
    expect(readFileSync(join(copy, PATHS.manifests), 'utf8')).toBe(before);
  });
});

describe('arguments', () => {
  it('takes flags, --key=value and positionals', () => {
    expect(parseArgs(['--id', 'ORG-07', '--slug=split-pdf', '--engine', 'pdf-lib'])).toEqual({
      values: { id: 'ORG-07', slug: 'split-pdf', engine: 'pdf-lib' },
      dryRun: false,
      help: false,
    });
    expect(parseArgs(['--', 'ORG-07', 'split-pdf', '--dry-run']).values).toEqual({
      id: 'ORG-07',
      slug: 'split-pdf',
    });
  });

  it('refuses unknown options, missing values and extra arguments', () => {
    expect(() => parseArgs(['--force'])).toThrow(/Unknown option --force/);
    expect(() => parseArgs(['--id'])).toThrow(/--id needs a value/);
    expect(() => parseArgs(['--id', '--slug', 'x'])).toThrow(/--id needs a value/);
    expect(() => parseArgs(['a', 'b', 'c'])).toThrow(/Unexpected argument c/);
  });
});
