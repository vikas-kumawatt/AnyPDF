/**
 * Worker entry for OPFS writes (see blob-writer.ts). Bundle with Vite and create it through the
 * Trusted Types policy:
 *
 * ```ts
 * import blobWorkerUrl from '@anypdf/storage/blob-worker?worker&url';
 * openStorage({ blobWorker: () => createModuleWorker(blobWorkerUrl, 'storage') });
 * ```
 */
import { exposeBlobWriter } from './blob-writer';

exposeBlobWriter();
