/**
 * Page side of scripts/measure-handoff.ts (not product code): creates the worker through a Trusted
 * Types policy, as the app must (memory.md, P1-06), and times each render from request to pixels
 * received on the main thread, plus wrapping them in an ImageData.
 */
type Mode = 'raster' | 'rows' | 'slice' | 'adapter';
interface Reply {
  id?: number;
  ready?: boolean;
  doc?: number;
  width?: number;
  height?: number;
  workerMs?: number;
  pixels?: Uint8ClampedArray;
  error?: string;
}

const violations: string[] = [];
document.addEventListener('securitypolicyviolation', (e) =>
  violations.push(`${e.violatedDirective} ${e.blockedURI}`),
);

/** The part of the Trusted Types API used here (not in TypeScript's DOM lib yet). */
interface TrustedTypesFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL: (url: string) => string },
  ): { createScriptURL(url: string): string };
}
const { trustedTypes } = globalThis as unknown as { trustedTypes: TrustedTypesFactory };
const policy = trustedTypes.createPolicy('anypdf-measure', {
  createScriptURL: (url: string) => {
    if (new URL(url, location.href).origin !== location.origin) throw new TypeError('cross-origin');
    return url;
  },
});
const worker = new Worker(policy.createScriptURL('/worker.js'), {
  type: 'module',
});
worker.addEventListener('error', (e) => {
  console.error(`worker error: ${e.message}`);
});
const ready = new Promise<void>((resolve) => {
  worker.addEventListener('message', function onReady(e: MessageEvent<Reply>) {
    if (e.data.ready === true) {
      worker.removeEventListener('message', onReady);
      resolve();
    }
  });
});
let nextId = 1;
function call(message: Record<string, unknown>, transfer: Transferable[] = []): Promise<Reply> {
  const id = nextId++;
  return new Promise((resolve) => {
    const onMessage = (e: MessageEvent<Reply>): void => {
      if (e.data.id !== id) return;
      worker.removeEventListener('message', onMessage);
      if (e.data.error !== undefined) throw new Error(e.data.error);
      resolve(e.data);
    };
    worker.addEventListener('message', onMessage);
    worker.postMessage({ id, ...message }, transfer);
  });
}

async function measure(files: ArrayBuffer[], dpis: number[], modes: Mode[], rounds: number) {
  await ready;
  const docs: number[] = [];
  for (const bytes of files) docs.push((await call({ op: 'open', bytes }, [bytes])).doc ?? 0);
  const results: Record<string, { e2e: number[]; worker: number[]; megapixels: number }> = {};
  for (const dpi of dpis) {
    for (const doc of docs) await call({ op: 'render', mode: 'raster', doc, scale: dpi / 72 }); // warm-up
    for (let round = 0; round < rounds; round++) {
      for (const mode of modes) {
        const key = `${mode}@${String(dpi)}`;
        const r = (results[key] ??= { e2e: [], worker: [], megapixels: 0 });
        for (const doc of docs) {
          const t0 = performance.now();
          const reply = await call({ op: 'render', mode, doc, scale: dpi / 72 });
          if (reply.pixels)
            new ImageData(
              reply.pixels as Uint8ClampedArray<ArrayBuffer>,
              reply.width ?? 1,
              reply.height ?? 1,
            );
          r.e2e.push(performance.now() - t0);
          r.worker.push(reply.workerMs ?? 0);
          r.megapixels += ((reply.width ?? 0) * (reply.height ?? 0)) / 1e6;
        }
      }
    }
  }
  return { results, violations };
}

Object.assign(window, { measure });
