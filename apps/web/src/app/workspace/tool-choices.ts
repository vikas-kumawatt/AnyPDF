import type { FileRecord } from '@anypdf/storage';
import { catalogue } from '../../tools/manifests.ts';

/** A tool the workspace can send a file to: its name in the page language (from the page). */
export interface ToolChoice {
  readonly id: string;
  readonly name: string;
}

/**
 * The tools that can read `file` (`ToolCatalogue.toolsFor`: MIME type, then extension), in catalogue
 * order, with their localised names. A tool the page gave no name for is left out: it has no page
 * in this build.
 */
export function choicesFor(
  file: Pick<FileRecord, 'name' | 'type'>,
  tools: readonly ToolChoice[],
): ToolChoice[] {
  const names = new Map(tools.map((tool) => [tool.id, tool] as const));
  return catalogue
    .toolsFor(file)
    .map((manifest) => names.get(manifest.id))
    .filter((tool): tool is ToolChoice => tool !== undefined);
}
