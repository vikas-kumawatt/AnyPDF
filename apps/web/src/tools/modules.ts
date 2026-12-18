/** Every framework tool's run module, for the tools worker and the tests (`pnpm new:tool`, P1-24, adds a line). */
import type { ToolModule } from '@anypdf/tool-kit/worker';
import { mergeTool } from './merge-pdf/run.ts';
import { rotateTool } from './rotate-pdf/run.ts';

export const TOOL_MODULES: readonly ToolModule[] = [mergeTool, rotateTool];
