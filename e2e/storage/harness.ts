// Browser entry for e2e/storage.spec.ts: exposes the storage package to page code.
import * as storage from '../../packages/storage/src/index';

declare global {
  interface Window {
    anypdfStorage: typeof storage;
  }
}

window.anypdfStorage = storage;
