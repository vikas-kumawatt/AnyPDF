/**
 * Page side of the service worker life cycle (P1-04, architecture §7, ADR-0009 §3): notice a new
 * version, let the user apply it, never reload while a job is running, and ask for persistent storage
 * once the app is installed. Registration itself is the inline script src/site/pwa-boot.js.
 */
import {
  getPersistence,
  requestPersistence,
  requestPersistenceOnInstall,
} from '@anypdf/storage/persist';
import { SW_MESSAGE } from './config.ts';

let running = 0;
const idle = new Set<() => void>();

/**
 * Marks a job as running until the returned function is called. A pending update reload waits for
 * every job to finish. Tool runs call it (P1-13, `ToolApp`); the viewer (P1-15) should too.
 */
export function beginJob(): () => void {
  running++;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    running--;
    if (running === 0) {
      for (const resolve of idle) resolve();
      idle.clear();
    }
  };
}

export function jobsRunning(): boolean {
  return running > 0;
}

/** Resolves once no job is running (at once if none is). */
export function whenNoJobs(): Promise<void> {
  return running === 0 ? Promise.resolve() : new Promise((resolve) => idle.add(resolve));
}

/** The parts of ServiceWorkerContainer this module uses (a fake in unit tests). */
export type Container = Pick<
  ServiceWorkerContainer,
  'controller' | 'ready' | 'addEventListener' | 'removeEventListener'
>;

export interface Update {
  /** Activates the new version (if it is still waiting), then reloads once no job is running. */
  apply(): Promise<void>;
}

/**
 * Calls `onUpdate` once when a new version is ready for this page: a worker installed and waiting
 * behind the one controlling the page, or a new worker that took over (another tab applied it).
 * Nothing happens on the first install, when no worker controlled the page. Returns a stop function.
 */
export function watchForUpdate(
  container: Container,
  onUpdate: (update: Update) => void,
  reload: () => void = () => {
    location.reload();
  },
): () => void {
  let stopped = false;
  let announced = false;
  let applying = false;
  let registration: ServiceWorkerRegistration | undefined;
  const hadController = container.controller !== null;

  const update: Update = {
    async apply() {
      await whenNoJobs();
      applying = true;
      const waiting = registration?.waiting;
      if (!waiting) {
        reload();
        return;
      }
      container.addEventListener('controllerchange', reload, { once: true });
      waiting.postMessage({ type: SW_MESSAGE.skipWaiting });
    },
  };
  const announce = (): void => {
    if (stopped || announced || applying) return;
    announced = true;
    onUpdate(update);
  };
  const onControllerChange = (): void => {
    if (hadController) announce();
  };
  container.addEventListener('controllerchange', onControllerChange);

  // `ready`, not `getRegistration()`: the boot script registers after `load` (src/site/pwa-boot.js),
  // and a `client:idle` island can run before that, when `getRegistration()` gives undefined and the
  // watcher would never look again (the Firefox update-notice flake, memory.md 2026-12-20). `ready` waits for
  // a registration with an active worker.
  void container.ready.then((reg) => {
    if (stopped) return;
    registration = reg;
    const check = (): void => {
      if (reg.waiting && container.controller) announce();
    };
    const follow = (worker: ServiceWorker | null): void => {
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') check();
      });
    };
    check();
    // A worker that was already installing when this ran fired `updatefound` before we listened
    // (the island hydrates when the page is idle): follow it too, or its notice never shows.
    follow(reg.installing);
    reg.addEventListener('updatefound', () => {
      follow(reg.installing);
    });
  });

  return () => {
    stopped = true;
    container.removeEventListener('controllerchange', onControllerChange);
  };
}

/**
 * Asks for persistent storage when the app is installed (packages/storage), and on start-up of the
 * installed app if it isn't granted yet: that covers an install made from a page without this module.
 * Returns a function that removes the install listener.
 */
export function startPersistence(): () => void {
  const stop = requestPersistenceOnInstall();
  if (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) {
    void getPersistence().then((state) => {
      if (state === 'denied') void requestPersistence();
    });
  }
  return stop;
}
