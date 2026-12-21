/**
 * The tools built on the framework (P1-13), for the main thread and the build: manifests only, no
 * engines. Each tool's `run.ts` is listed in `tools.worker.ts`. A tool page without a manifest here
 * shows the "not available yet" state. `pnpm new:tool` (P1-24) adds both lines.
 */
import { ToolCatalogue } from '@anypdf/tool-kit';
import { mergeManifest } from './merge-pdf/manifest.ts';
import { rotateManifest } from './rotate-pdf/manifest.ts';

export const catalogue = new ToolCatalogue([mergeManifest, rotateManifest]);
