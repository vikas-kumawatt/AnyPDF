import { readFileSync } from 'node:fs';
import { ServerResponse, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http';
import { cspHash, findInline } from './csp.ts';
import { headersFor, parseHeaders } from './headers.ts';

/**
 * Security headers for the Astro dev server (P1-05). `astro dev` sends the same headers as
 * production: the rules in public/_headers, read through the same parser the preview server uses
 * (scripts/lib/headers.ts). The CSP gets exactly the dev-only relaxations in DEV_CSP_RELAXATIONS, and
 * nothing else.
 *
 * These relaxations can't reach a build: the plugin below has `apply: 'serve'`, so Vite never runs it
 * for `astro build`; the build's CSP comes from public/_headers through scripts/postbuild.ts, which
 * refuses any CSP that contains a relaxation (assertProductionCsp in csp.ts). Both are unit-tested
 * (dev-headers.test.ts, csp.test.ts), and e2e/dev-headers.spec.ts loads pages from `astro dev`.
 */

export interface DevRelaxation {
  directive: string;
  /** What the directive becomes in dev, or what is added to it. */
  change: string;
  why: string;
}

/** Every way the dev CSP differs from production. Keep docs/deploy/cloudflare-pages.md in step. */
export const DEV_CSP_RELAXATIONS: readonly DevRelaxation[] = [
  {
    directive: 'style-src',
    change: "'self' 'unsafe-inline' (no hashes)",
    why: 'Vite serves CSS in dev as <style> elements and replaces their text on every hot update, so no build-time hash can match. The build links external CSS only (build.inlineStylesheets: never).',
  },
  {
    directive: 'script-src',
    change: "adds a 'sha256-…' hash per inline script, computed for each HTML response",
    why: 'The same thing scripts/postbuild.ts does for the build, but per response, because dev pages are rendered on request. It is not a relaxation of what may run: no inline script runs unless it is in the page that was served.',
  },
];

/** Production's CSP turned into the dev CSP for one HTML response (see DEV_CSP_RELAXATIONS). */
export function devCsp(productionCsp: string, inlineScripts: readonly string[]): string {
  const hashes = [...new Set(inlineScripts.map(cspHash))].sort();
  return productionCsp
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .map((part) => {
      const [name = ''] = part.split(/\s+/);
      if (name === 'style-src') return "style-src 'self' 'unsafe-inline'";
      if (name === 'script-src' && hashes.length > 0) return `${part} ${hashes.join(' ')}`;
      return part;
    })
    .join('; ');
}

/** The response headers `astro dev` sends for a path; `html` is the page body for HTML responses. */
export function devHeaders(headersFile: string, path: string, html?: string): Map<string, string> {
  const headers = headersFor(parseHeaders(headersFile), path);
  const csp = headers.get('content-security-policy');
  if (csp !== undefined) {
    headers.set('content-security-policy', devCsp(csp, html ? findInline(html).scripts : []));
  }
  return headers;
}

type Next = (err?: unknown) => void;

/**
 * Connect middleware: sets the headers on every response. HTML responses are buffered so their inline
 * scripts can be hashed into the CSP before the headers go out.
 */
export function devHeadersMiddleware(headersPath: string) {
  return (req: IncomingMessage, res: ServerResponse, next: Next): void => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    // Read on every request, so an edit to public/_headers applies without a restart.
    const file = readFileSync(headersPath, 'utf8');
    for (const [name, value] of devHeaders(file, path)) res.setHeader(name, value);

    const write = res.write.bind(res) as (chunk: unknown, ...rest: unknown[]) => boolean;
    const end = res.end.bind(res) as (...args: unknown[]) => ServerResponse;
    const writeHead = (status: number): void => {
      ServerResponse.prototype.writeHead.call(res, status);
    };
    const chunks: Buffer[] = [];
    let mode: 'undecided' | 'html' | 'pass' = 'undecided';

    const decide = () => {
      if (mode !== 'undecided') return;
      const type = res.getHeader('content-type');
      mode = typeof type === 'string' && type.includes('text/html') ? 'html' : 'pass';
    };
    const toBuffer = (chunk: unknown, encoding?: unknown): Buffer | undefined => {
      if (chunk === undefined || chunk === null || typeof chunk === 'function') return undefined;
      if (typeof chunk === 'string')
        return Buffer.from(
          chunk,
          Buffer.isEncoding(String(encoding)) ? (encoding as BufferEncoding) : 'utf8',
        );
      return Buffer.from(chunk as Uint8Array);
    };

    // Hold the status line until the body is known; headers given to writeHead are set one by one.
    res.writeHead = (status: number, ...rest: unknown[]) => {
      res.statusCode = status;
      const last = rest[rest.length - 1];
      if (typeof rest[0] === 'string') res.statusMessage = rest[0];
      if (last && typeof last === 'object') {
        const entries = Array.isArray(last)
          ? (last as string[][]).map(([k, v]) => [k, v] as const)
          : Object.entries(last as OutgoingHttpHeaders);
        for (const [k, v] of entries) if (k && v !== undefined) res.setHeader(k, v);
      }
      return res;
    };

    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      decide();
      if (mode === 'pass') {
        if (!res.headersSent) writeHead(res.statusCode);
        return write(chunk, ...rest);
      }
      const buf = toBuffer(chunk, rest[0]);
      if (buf) chunks.push(buf);
      const cb = rest.find((r) => typeof r === 'function') as (() => void) | undefined;
      cb?.();
      return true;
    }) as typeof res.write;

    res.end = ((...args: unknown[]) => {
      decide();
      if (mode === 'pass') {
        if (!res.headersSent) writeHead(res.statusCode);
        return end(...args);
      }
      const buf = toBuffer(args[0], args[1]);
      if (buf) chunks.push(buf);
      const body = Buffer.concat(chunks);
      for (const [name, value] of devHeaders(file, path, body.toString('utf8')))
        res.setHeader(name, value);
      if (req.method !== 'HEAD' && res.statusCode !== 204 && res.statusCode !== 304)
        res.setHeader('content-length', body.length);
      writeHead(res.statusCode);
      const cb = args.find((a) => typeof a === 'function');
      return cb ? end(body, cb) : end(body);
    }) as typeof res.end;

    next();
  };
}

/**
 * The Vite plugin astro.config.ts adds. `apply: 'serve'` keeps it out of `astro build`, and with it
 * the dev CSP. `enforce: 'pre'` puts the middleware ahead of Astro's renderer.
 */
export function securityHeadersDev(headersPath: string) {
  return {
    name: 'anypdf:security-headers-dev',
    apply: 'serve' as const,
    enforce: 'pre' as const,
    configureServer(server: {
      middlewares: { use: (fn: ReturnType<typeof devHeadersMiddleware>) => void };
    }) {
      server.middlewares.use(devHeadersMiddleware(headersPath));
    },
  };
}
