/**
 * The tools worker (P1-13): every framework tool's `run()` and the ZIP builder, over an engine
 * registry. pdf-lib is pure JavaScript, so it is bundled into this worker and loaded on first use.
 * PDFium (render, text) stays in its own pool (`createAppScheduler`); a tool that needs it in its run
 * will get a PDFium descriptor here with the same `/engines/` URLs (`virtual:anypdf/engines`).
 *
 * Created through the Trusted Types policy like the other workers:
 * `createModuleWorker(toolsWorkerUrl, 'tools')` with `import toolsWorkerUrl from './tools.worker.ts?worker&url'`.
 */
import { EngineRegistry } from '@anypdf/engine-api';
import { exposeJobWorker } from '@anypdf/jobs/worker';
import { createToolHandlers } from '@anypdf/tool-kit/worker';
import { TOOL_MODULES } from './modules.ts';

exposeJobWorker(() => {
  const engines = new EngineRegistry();
  engines.register({
    id: 'pdflib',
    roles: ['loader', 'assembler'],
    load: async () => (await import('@anypdf/engine-pdflib')).createPdfLibEngine(),
  });
  return createToolHandlers(TOOL_MODULES, engines);
});
