/**
 * Formatting and writing a `pnpm new:tool` plan (P1-24), and undoing it (the acceptance check).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as prettier from 'prettier';
import type { PlannedFile, ToolPlan } from './plan.ts';

/** The plan with every file as Prettier, with the repository's config, would write it. */
export async function formatPlan(root: string, plan: ToolPlan): Promise<ToolPlan> {
  const format = async (file: PlannedFile): Promise<PlannedFile> => {
    const filepath = join(root, file.path);
    const config = (await prettier.resolveConfig(filepath)) ?? {};
    return { ...file, content: await prettier.format(file.content, { ...config, filepath }) };
  };
  return {
    ...plan,
    create: await Promise.all(plan.create.map(format)),
    edit: await Promise.all(plan.edit.map(format)),
  };
}

/** What was on disk before a plan was written, to put back. */
export interface Snapshot {
  readonly root: string;
  /** Edited files and their previous content. */
  readonly edited: readonly PlannedFile[];
  /** Created files. */
  readonly created: readonly string[];
  /** Folders created for them, deepest first. */
  readonly folders: readonly string[];
}

/** Writes the plan. Refuses to overwrite a file it means to create. */
export function writePlan(root: string, plan: ToolPlan): Snapshot {
  for (const file of plan.create)
    if (existsSync(join(root, file.path))) throw new Error(`${file.path} already exists`);
  const edited = plan.edit.map((f) => ({
    path: f.path,
    content: readFileSync(join(root, f.path), 'utf8'),
  }));
  const folders: string[] = [];
  for (const file of plan.create) {
    let dir = dirname(join(root, file.path));
    const missing: string[] = [];
    while (!existsSync(dir)) {
      missing.push(dir);
      dir = dirname(dir);
    }
    folders.push(...missing);
    mkdirSync(dirname(join(root, file.path)), { recursive: true });
    writeFileSync(join(root, file.path), file.content);
  }
  for (const file of plan.edit) writeFileSync(join(root, file.path), file.content);
  return {
    root,
    edited,
    created: plan.create.map((f) => f.path),
    folders: [...new Set(folders)].sort((a, b) => b.length - a.length),
  };
}

/** Puts every file back as it was before `writePlan`. */
export function restore(snapshot: Snapshot): void {
  for (const path of snapshot.created) rmSync(join(snapshot.root, path), { force: true });
  for (const dir of snapshot.folders) rmSync(dir, { recursive: true, force: true });
  for (const file of snapshot.edited) writeFileSync(join(snapshot.root, file.path), file.content);
}
