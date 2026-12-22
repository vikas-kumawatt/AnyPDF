/**
 * The tools worker (P1-13): every framework tool's `run()` and the ZIP builder, over an engine
 * registry. pdf-lib is pure JavaScript, so it is bundled into this worker and loaded on first use.
 * PDFium (render, text) stays in its own pool (`createAppScheduler`); a tool that needs it in its run
 * will get a PDFium descriptor here with the same `/engines/` URLs (`virtual:anypdf/engines`).
 *
 * Batch outputs and batch ZIPs (P1-22) are written to the OPFS working folder `tmp/` with the
 * worker's sync access handle, so they don't stay in memory; where OPFS is missing they stay in
 * memory as before.
 *
 * Created through the Trusted Types policy like the other workers:
 * `createModuleWorker(toolsWorkerUrl, 'tools')` with `import toolsWorkerUrl from './tools.worker.ts?worker&url'`.
 */
import { EngineRegistry } from '@anypdf/engine-api';
import { exposeJobWorker } from '@anypdf/jobs/worker';
import { OpfsBlobStore } from '@anypdf/storage/blob-store';
import { OPFS_TEMP_DIR } from '@anypdf/storage/constants';
import { createToolHandlers } from '@anypdf/tool-kit/worker';
import { TOOL_MODULES } from './modules.ts';

exposeJobWorker(() => {
  const engines = new EngineRegistry();
  engines.register({
    id: 'pdflib',
    roles: ['loader', 'assembler'],
    load: async () => (await import('@anypdf/engine-pdflib')).createPdfLibEngine(),
  });
  return createToolHandlers(TOOL_MODULES, engines, {
    spill: () => OpfsBlobStore.open({ dir: OPFS_TEMP_DIR }),
  });
});
