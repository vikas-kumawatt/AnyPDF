/**
 * The set of tools built on the framework, and what follows from their manifests: which tools can
 * take another tool's output ("Continue with…") and which belong to a category (the home page,
 * P1-14, and the footer site map, P1-31, read `byCategory`).
 */
import type { ToolCategory, ToolManifest } from './manifest';

export class ToolCatalogue {
  readonly #tools: ReadonlyMap<string, ToolManifest>;

  constructor(manifests: readonly ToolManifest[]) {
    const map = new Map<string, ToolManifest>();
    for (const manifest of manifests) {
      if (map.has(manifest.id)) throw new Error(`Tool ${manifest.id} listed twice`);
      map.set(manifest.id, manifest);
    }
    this.#tools = map;
  }

  get(id: string): ToolManifest | undefined {
    return this.#tools.get(id);
  }

  ids(): string[] {
    return [...this.#tools.keys()];
  }

  byCategory(category: ToolCategory): ToolManifest[] {
    return [...this.#tools.values()].filter((t) => t.category === category);
  }

  /**
   * Tools that read at least one of the types `toolId` writes, except `toolId` itself, in catalogue
   * order. The chosen tool gets the outputs as its inputs (`handoff.ts`).
   */
  continueTargets(toolId: string): ToolManifest[] {
    const source = this.#tools.get(toolId);
    if (source === undefined) return [];
    return [...this.#tools.values()].filter(
      (t) => t.id !== toolId && t.inputs.accept.some((type) => source.outputs.types.includes(type)),
    );
  }
}
