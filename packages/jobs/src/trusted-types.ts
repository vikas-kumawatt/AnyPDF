/**
 * Workers under Trusted Types (ADR-0001, architecture §8). The CSP has
 * `require-trusted-types-for 'script'`, so `new Worker(url)` throws unless the URL is a
 * `TrustedScriptURL`. This module owns the one policy that makes them: it accepts only same-origin
 * http(s) URLs, never `blob:`, `data:` or another origin, so a string an attacker controls can't
 * become worker code. Where Trusted Types don't exist (Firefox before support, Safari, Node), the
 * URL is checked the same way and passed as a string.
 */

/** Name of the policy. Listed in the CSP if a `trusted-types` directive is ever added. */
export const WORKER_POLICY_NAME = 'anypdf-worker';

/** The parts of the Trusted Types API used here (not in TypeScript's DOM lib). */
interface TrustedScriptUrlPolicy {
  createScriptURL(input: string): unknown;
}
interface TrustedTypePolicyFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL: (input: string) => string },
  ): TrustedScriptUrlPolicy;
}

let policy: TrustedScriptUrlPolicy | null | undefined;

function baseUrl(): string {
  const location = (globalThis as { location?: { href: string } }).location;
  if (location === undefined) throw new TypeError('Workers need a page or worker location');
  return location.href;
}

/**
 * Resolves `url` against the current location and checks it is same-origin http(s). Returns the
 * absolute URL. Throws a TypeError otherwise.
 */
export function checkWorkerUrl(url: string | URL): string {
  const base = new URL(baseUrl());
  const resolved = new URL(url, base);
  if (
    (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') ||
    resolved.origin !== base.origin
  ) {
    throw new TypeError('Worker scripts must be same-origin http(s) URLs');
  }
  return resolved.href;
}

function workerPolicy(): TrustedScriptUrlPolicy | null {
  if (policy !== undefined) return policy;
  const factory = (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes;
  policy =
    factory === undefined
      ? null
      : factory.createPolicy(WORKER_POLICY_NAME, { createScriptURL: checkWorkerUrl });
  return policy;
}

/**
 * A URL `new Worker()` accepts under Trusted Types: a `TrustedScriptURL` where the API exists,
 * otherwise the checked string. Typed as `string` because that is what the DOM typings accept.
 */
export function trustedWorkerUrl(url: string | URL): string {
  const p = workerPolicy();
  return p === null ? checkWorkerUrl(url) : (p.createScriptURL(String(url)) as string);
}

/**
 * Creates a module worker through the policy. Use it for every worker in the app; with Vite, get
 * the URL with `import url from './x.worker.ts?worker&url'` (a plain `new Worker(new URL(…))` is
 * rewritten by Vite and bypasses the policy).
 */
export function createModuleWorker(url: string | URL, name?: string): Worker {
  return new Worker(trustedWorkerUrl(url), {
    type: 'module',
    ...(name === undefined ? {} : { name }),
  });
}

/** Test hook: forget the cached policy (a test may install a fake `trustedTypes`). */
export function resetWorkerPolicyForTests(): void {
  policy = undefined;
}
