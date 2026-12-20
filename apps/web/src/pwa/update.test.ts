import { describe, expect, it, vi } from 'vitest';
import { SW_MESSAGE } from './config.ts';
import { beginJob, jobsRunning, watchForUpdate, type Container, type Update } from './update.ts';

class FakeWorker extends EventTarget {
  state = 'installing';
  readonly postMessage = vi.fn();
  install(): void {
    this.state = 'installed';
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
}

function setup(options: { controlled: boolean; waiting?: boolean }) {
  const target = new EventTarget();
  const registration = new FakeRegistration();
  if (options.waiting) registration.waiting = new FakeWorker();
  const container = {
    controller: options.controlled ? ({} as ServiceWorker) : null,
    ready: Promise.resolve(registration as unknown as ServiceWorkerRegistration),
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  } as unknown as Container;
  const reload = vi.fn();
  const updates: Update[] = [];
  const stop = watchForUpdate(container, (u) => updates.push(u), reload);
  const controllerChange = () => target.dispatchEvent(new Event('controllerchange'));
  return { registration, reload, updates, stop, controllerChange };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('watchForUpdate', () => {
  it('stays quiet on the first install (no worker controlled the page)', async () => {
    const s = setup({ controlled: false, waiting: true });
    await tick();
    expect(s.updates).toHaveLength(0);
  });

  it('announces a waiting worker once, and applying it activates it, then reloads', async () => {
    const s = setup({ controlled: true, waiting: true });
    await tick();
    expect(s.updates).toHaveLength(1);
    await s.updates[0]?.apply();
    expect(s.registration.waiting?.postMessage).toHaveBeenCalledWith({
      type: SW_MESSAGE.skipWaiting,
    });
    expect(s.reload).not.toHaveBeenCalled();
    s.controllerChange();
    expect(s.reload).toHaveBeenCalledTimes(1);
    expect(s.updates).toHaveLength(1);
  });

  it('announces a worker that finishes installing while the page is open', async () => {
    const s = setup({ controlled: true });
    await tick();
    expect(s.updates).toHaveLength(0);
    const worker = new FakeWorker();
    s.registration.installing = worker;
    s.registration.dispatchEvent(new Event('updatefound'));
    s.registration.waiting = worker;
    worker.install();
    expect(s.updates).toHaveLength(1);
  });

  it('announces a worker that was already installing before it started watching', async () => {
    // `updatefound` fired before the island hydrated: only `installing` shows the new worker.
    const target = new EventTarget();
    const registration = new FakeRegistration();
    const worker = new FakeWorker();
    registration.installing = worker;
    const container = {
      controller: {} as ServiceWorker,
      ready: Promise.resolve(registration as unknown as ServiceWorkerRegistration),
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    } as unknown as Container;
    const updates: Update[] = [];
    watchForUpdate(container, (u) => updates.push(u), vi.fn());
    await tick();
    expect(updates).toHaveLength(0);
    registration.waiting = worker;
    worker.install();
    expect(updates).toHaveLength(1);
  });

  it('waits for the registration when it starts watching before the page registered', async () => {
    // The boot script registers after `load`; an idle island can start before that.
    const target = new EventTarget();
    const registration = new FakeRegistration();
    let register: (r: ServiceWorkerRegistration) => void = () => undefined;
    const container = {
      controller: {} as ServiceWorker,
      ready: new Promise<ServiceWorkerRegistration>((resolve) => {
        register = resolve;
      }),
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    } as unknown as Container;
    const updates: Update[] = [];
    watchForUpdate(container, (u) => updates.push(u), vi.fn());
    await tick();
    register(registration as unknown as ServiceWorkerRegistration);
    await tick();
    const worker = new FakeWorker();
    registration.installing = worker;
    registration.dispatchEvent(new Event('updatefound'));
    registration.waiting = worker;
    worker.install();
    expect(updates).toHaveLength(1);
  });

  it('announces a new worker another tab activated, and then only reloads', async () => {
    const s = setup({ controlled: true });
    await tick();
    s.controllerChange();
    expect(s.updates).toHaveLength(1);
    await s.updates[0]?.apply();
    expect(s.reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads while a job is running', async () => {
    const s = setup({ controlled: true });
    await tick();
    s.controllerChange();
    const end = beginJob();
    expect(jobsRunning()).toBe(true);
    const applied = s.updates[0]?.apply();
    await tick();
    expect(s.reload).not.toHaveBeenCalled();
    end();
    end();
    await applied;
    expect(jobsRunning()).toBe(false);
    expect(s.reload).toHaveBeenCalledTimes(1);
  });

  it('stops listening when stopped', async () => {
    const s = setup({ controlled: true });
    s.stop();
    await tick();
    s.controllerChange();
    expect(s.updates).toHaveLength(0);
  });
});
