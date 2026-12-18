/**
 * The app's storage (P1-06) with the storage worker wired in (P1-08): where the main thread can't
 * write OPFS (Safari before 26 has no `createWritable`), writes go to a worker that uses a sync
 * access handle, instead of falling back to memory. The worker is created through the Trusted Types
 * policy, and only when needed. Nothing imports this module yet (the workspace, P1-13/P1-14, will).
 */
import { createModuleWorker } from '@anypdf/jobs';
import { openStorage, type AppStorage } from '@anypdf/storage';
import blobWorkerUrl from '@anypdf/storage/blob-worker?worker&url';

export function openAppStorage(): Promise<AppStorage> {
  return openStorage({ blobWorker: () => createModuleWorker(blobWorkerUrl, 'storage') });
}
