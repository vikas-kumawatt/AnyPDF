import { storageManager } from './env';

export type PersistenceState = 'granted' | 'denied' | 'unsupported';

/** Whether the origin's storage is already exempt from eviction under storage pressure. */
export async function getPersistence(): Promise<PersistenceState> {
  const storage = storageManager();
  if (typeof storage?.persisted !== 'function') return 'unsupported';
  return (await storage.persisted()) ? 'granted' : 'denied';
}

/**
 * Asks the browser to keep the origin's data under storage pressure (ADR-0004 §3.4).
 * Chromium decides silently (installed apps are usually granted). Firefox asks the person, and the
 * promise waits for the answer: it never settles if they ignore the prompt (Playwright's Firefox 155,
 * memory.md 2026-12-18). Call it after install or from a user action, never on first page load, and
 * never await it on a path that blocks the UI.
 * When it is denied, the UI must say files may be removed by the browser.
 */
export async function requestPersistence(): Promise<PersistenceState> {
  const storage = storageManager();
  if (typeof storage?.persist !== 'function') return 'unsupported';
  try {
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/**
 * Requests persistence when the PWA is installed (architecture §7). P1-04 calls this once at
 * start-up. Returns a function that removes the listener.
 */
export function requestPersistenceOnInstall(
  onResult?: (state: PersistenceState) => void,
): () => void {
  if (typeof globalThis.addEventListener !== 'function') return () => undefined;
  const listener = (): void => {
    void requestPersistence().then((state) => onResult?.(state));
  };
  globalThis.addEventListener('appinstalled', listener, { once: true });
  return () => {
    globalThis.removeEventListener('appinstalled', listener);
  };
}
