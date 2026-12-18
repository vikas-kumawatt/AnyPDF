// Browser entry for e2e/storage.spec.ts: exposes the storage package to page code, plus the storage
// worker (OPFS writes for contexts without createWritable) created through the Trusted Types policy.
import { createModuleWorker } from '../../packages/jobs/src/trusted-types';
import * as storage from '../../packages/storage/src/index';
import blobWorkerUrl from '../../packages/storage/src/blob-worker.ts?worker&url';

const harness = {
  ...storage,
  blobWorker: () => createModuleWorker(blobWorkerUrl, 'storage'),
};

declare global {
  interface Window {
    anypdfStorage: typeof harness;
  }
}

window.anypdfStorage = harness;
