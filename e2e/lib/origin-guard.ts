import type { BrowserContext, Page, Request, WebSocket } from '@playwright/test';

/**
 * The zero cross-origin requests guard (P1-05, PRD §6.3, Development.md §7 "Security"). AnyPDF never
 * sends anything off the machine, so during an e2e test every request the browser makes must go to
 * the app's own origin. `e2e/fixtures.ts` attaches a guard to every test's browser context and fails
 * the test if anything else was requested.
 *
 * What it sees (Playwright 1.63):
 * - every request a page makes, and requests from its dedicated and shared workers, through the
 *   context's `request` event; popups and pages opened later are in the same context;
 * - requests made by service workers, in Chromium (`request.serviceWorker()`); Firefox and WebKit
 *   don't report them to Playwright;
 * - WebSocket connections, two ways: each page's `websocket` event (which also sees sockets opened
 *   by workers), and a hook on the `WebSocket` constructor in every page and frame that reports the
 *   URL through a binding before the constructor returns. Firefox delivers the `websocket` event
 *   only after the page has seen the socket fail, so a test that ends right then could finish before
 *   the event arrives (seen in Firefox 155, Playwright 1.63); the hook has no such race. It also
 *   records a page's attempt that the CSP blocks (Firefox throws from the constructor then): an
 *   attempt to leave the origin is a bug even when it fails.
 * Requests that the CSP blocks never start, so they fire no event: the CSP is the first line, this
 * guard the second. Requests answered by `page.route()` are still recorded: a test that serves a
 * fake origin through a route must list it in `allowedOrigins`.
 */

/** URL schemes that never touch the network. */
const LOCAL_SCHEMES = new Set(['data:', 'about:', 'javascript:']);

/** The origin a URL would contact, or null if it contacts none. `blob:` URLs carry their creator's origin. */
export function originOf(url: string): string | null {
  const parsed = new URL(url);
  if (LOCAL_SCHEMES.has(parsed.protocol)) return null;
  if (parsed.protocol === 'blob:') return originOf(parsed.pathname);
  if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
    // A WebSocket to the page's own host and port is same-origin traffic (CSP 'self' matches it).
    parsed.protocol = parsed.protocol === 'ws:' ? 'http:' : 'https:';
  }
  // Opaque origins ("null") are reported as the full URL so the message says where it went.
  return parsed.origin === 'null' ? url : parsed.origin;
}

/** True if a request to `url` stays on one of `allowed` (origins such as http://127.0.0.1:4321). */
export function isAllowed(url: string, allowed: readonly string[]): boolean {
  const origin = originOf(url);
  return origin === null || allowed.includes(origin);
}

export interface Violation {
  url: string;
  /** Who made it: a resource type (document, fetch, image…), "websocket", or "service worker …". */
  kind: string;
}

/** The binding the WebSocket hook calls. A name no app code uses. */
const WEBSOCKET_BINDING = '__anypdfOriginGuardWebSocket';

/**
 * Runs in every page and frame before its scripts: wraps `WebSocket` so each construction reports
 * its URL, resolved against the page, then constructs the real socket unchanged. The wrapper is a
 * Proxy, so `instanceof`, the prototype and the static constants stay the native ones.
 */
function hookWebSocket(binding: string): void {
  const Native = globalThis.WebSocket;
  if (typeof Native !== 'function') return;
  const report = (url: unknown) => {
    try {
      const fn = (globalThis as unknown as Record<string, ((url: string) => unknown) | undefined>)[
        binding
      ];
      if (typeof fn === 'function') {
        const resolved = new URL(String(url), location.href).href;
        void Promise.resolve(fn(resolved)).catch(() => undefined);
      }
    } catch {
      // An unparsable URL makes the constructor throw anyway: nothing leaves.
    }
  };
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    writable: true,
    value: new Proxy(Native, {
      construct(target, args, newTarget) {
        report(args[0]);
        return Reflect.construct(target, args, newTarget) as object;
      },
    }),
  });
}

/** Records every off-origin request in one browser context. Create it with `OriginGuard.attach`. */
export class OriginGuard {
  readonly violations: Violation[] = [];
  private readonly allowed: readonly string[];

  /** Attaches a guard to a context before any page in it loads. */
  static async attach(
    context: BrowserContext,
    allowedOrigins: readonly string[],
  ): Promise<OriginGuard> {
    const guard = new OriginGuard(context, allowedOrigins);
    await context.exposeBinding(WEBSOCKET_BINDING, (_source, url: unknown) => {
      guard.check(String(url), 'websocket');
    });
    await context.addInitScript(hookWebSocket, WEBSOCKET_BINDING);
    return guard;
  }

  private constructor(context: BrowserContext, allowedOrigins: readonly string[]) {
    if (allowedOrigins.length === 0) throw new Error('origin guard: no allowed origin given');
    this.allowed = allowedOrigins.map((o) => new URL(o).origin);
    context.on('request', (r) => {
      this.check(r.url(), kindOf(r));
    });
    for (const page of context.pages()) this.watchPage(page);
    context.on('page', (page) => {
      this.watchPage(page);
    });
  }

  private watchPage(page: Page): void {
    page.on('websocket', (ws: WebSocket) => {
      this.check(ws.url(), 'websocket');
    });
  }

  private check(url: string, kind: string): void {
    if (isAllowed(url, this.allowed)) return;
    // The hook and the `websocket` event both report a page's socket: record it once.
    if (this.violations.some((v) => v.url === url && v.kind === kind)) return;
    this.violations.push({ url, kind });
  }

  /** A readable report for a failed test. */
  report(): string {
    const lines = this.violations.map((v) => `  ${v.kind}: ${v.url}`);
    return `Requests left the app's origin (allowed: ${this.allowed.join(', ')}):\n${lines.join('\n')}`;
  }
}

function kindOf(r: Request): string {
  const worker = r.serviceWorker();
  return worker ? `service worker ${worker.url()} (${r.resourceType()})` : r.resourceType();
}
