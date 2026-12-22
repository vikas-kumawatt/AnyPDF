/**
 * The tool manifest (architecture §6.1): everything the app needs to know about a tool to show it,
 * build its options form, check its inputs, name its outputs and offer it as a next step. A manifest
 * is plain data plus a zod schema, so it is safe to import on the main thread and at build time
 * (Astro pages). The code that does the work lives in the tool's `run.ts` and only runs in the tools
 * worker (`defineToolRun`, `@anypdf/tool-kit/worker`); that keeps engines out of page bundles.
 */
import type { RoleKey } from '@anypdf/engine-api';
import type { OptionsSchema } from './options';

/** PRD §5 sections. The home page (P1-14) groups tools by these. */
export type ToolCategory =
  | 'organize'
  | 'edit'
  | 'convert-to-pdf'
  | 'convert-from-pdf'
  | 'optimize'
  | 'security'
  | 'view'
  | 'ai'
  | 'automation';

/**
 * Document features a tool keeps or loses (PRD R-C6). The result panel lists what the tool keeps and
 * warns about what it can't; tests assert each flag the manifest claims (Development.md §5 step 3).
 */
export type PreserveFlag =
  | 'outline'
  | 'links'
  | 'forms'
  | 'metadata'
  | 'xmp-metadata'
  | 'page-labels'
  | 'attachments'
  | 'tags'
  | 'layers'
  | 'encryption'
  | 'javascript';

export const PRESERVE_FLAGS = [
  'outline',
  'links',
  'forms',
  'metadata',
  'xmp-metadata',
  'page-labels',
  'attachments',
  'tags',
  'layers',
  'encryption',
  'javascript',
] as const satisfies readonly PreserveFlag[];

export interface ToolInputSpec {
  /** MIME types the tool reads (`application/pdf`). Files are matched by type, then by extension. */
  readonly accept: readonly string[];
  /** File extensions with the dot (`.pdf`), for the file chooser and files without a type. */
  readonly extensions: readonly string[];
  /** Fewest files a run needs (Merge: 2). */
  readonly min: number;
  /** Most files one run takes. Omit for no limit. */
  readonly max?: number;
}

export interface ToolOutputSpec {
  /** MIME types the tool writes. "Continue with…" offers tools that accept one of them. */
  readonly types: readonly string[];
  /**
   * The `{suffix}` of the default output name (R-C10): `merged` gives `report-merged.pdf`. A fixed
   * machine word, not translated, so names stay the same whatever the UI language.
   */
  readonly suffix: string;
  /**
   * `one`: a single output from all inputs (Merge). `per-input`: one output for each input, named
   * after it (Rotate). `many`: any number from the run (Split); they get `{n}` numbers.
   */
  readonly cardinality: 'one' | 'per-input' | 'many';
}

export interface ToolManifest<S extends OptionsSchema = OptionsSchema> {
  /** PRD §5 tool ID (`ORG-01`). Its slug per locale is in `packages/i18n/slugs/`, its strings under `tools.<id>`. */
  readonly id: string;
  readonly category: ToolCategory;
  readonly priority: 'P0' | 'P1' | 'P2';
  readonly inputs: ToolInputSpec;
  readonly outputs: ToolOutputSpec;
  /**
   * Options as a zod object (zod/mini). Every field needs a default, so the form always starts from
   * valid values. Field labels come from `tools.<id>.options.<field>.label` (see `describeOptions`).
   */
  readonly options: S;
  /** Engine roles the tool's `run` asks for (preloaded by the worker when the page opens). */
  readonly capabilities: readonly RoleKey[];
  /**
   * Batch mode (P1-22, `Batch`) may run this tool over N files with one set of options, one file per
   * run. Only for tools that take a single file (`inputs.min <= 1`); many-to-one tools such as Merge
   * already take N files in one run.
   */
  readonly batchable: boolean;
  /** Usable as a workflow step (AUTO-02). */
  readonly workflowable: boolean;
  /** Features the output keeps. Shown in the result panel and asserted in the tool's tests. */
  readonly preserves: readonly PreserveFlag[];
  /** Features the output loses (R-C6: a tool that can't keep something must say so). Shown as warnings. */
  readonly drops: readonly PreserveFlag[];
}

/** Identity function that checks a manifest's shape and keeps its schema type. */
export function defineTool<S extends OptionsSchema>(manifest: ToolManifest<S>): ToolManifest<S> {
  if (!/^[A-Z]+-\d{2,}$/.test(manifest.id)) {
    throw new Error(`Tool id "${manifest.id}" is not a PRD tool ID like ORG-01`);
  }
  if (manifest.inputs.min < 0 || (manifest.inputs.max ?? Infinity) < manifest.inputs.min) {
    throw new Error(`Tool ${manifest.id}: inputs.min/max are inconsistent`);
  }
  if (!/^[a-z0-9-]+$/.test(manifest.outputs.suffix)) {
    throw new Error(
      `Tool ${manifest.id}: outputs.suffix must be lower-case ASCII (a file name part)`,
    );
  }
  if (manifest.batchable && manifest.inputs.min > 1) {
    throw new Error(
      `Tool ${manifest.id}: a batchable tool must accept a single file (inputs.min <= 1)`,
    );
  }
  const both = manifest.preserves.filter((flag) => manifest.drops.includes(flag));
  if (both.length > 0) {
    throw new Error(`Tool ${manifest.id}: ${both.join(', ')} both preserved and dropped`);
  }
  return manifest;
}

/** True if the tool can read a file of this MIME type and name. */
export function acceptsFile(spec: ToolInputSpec, file: { type: string; name: string }): boolean {
  if (file.type !== '' && spec.accept.includes(file.type)) return true;
  const name = file.name.toLowerCase();
  return spec.extensions.some((ext) => name.endsWith(ext.toLowerCase()));
}

/** The `accept` attribute for a file chooser: types and extensions. */
export function acceptAttribute(spec: ToolInputSpec): string {
  return [...spec.accept, ...spec.extensions].join(',');
}
