import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertProductionCsp, cspHash } from './csp.ts';
import {
  DEV_CSP_RELAXATIONS,
  devCsp,
  devHeaders,
  devHeadersMiddleware,
  securityHeadersDev,
} from './dev-headers.ts';
import { headersFor, parseHeaders } from './headers.ts';

const HEADERS_PATH = join(import.meta.dirname, '../../public/_headers');
const file = readFileSync(HEADERS_PATH, 'utf8');
const production = (path: string) => headersFor(parseHeaders(file), path);
const directives = (csp: string) =>
  new Map(
    csp.split(';').map((p) => {
      const [name = '', ...sources] = p.trim().split(/\s+/);
      return [name, sources.join(' ')] as const;
    }),
  );

describe('dev security headers', () => {
  it('match production for every header but the CSP', () => {
    for (const path of ['/en/', '/en/workspace/', '/_astro/x.js', '/dev/ui/', '/sw.js']) {
      const dev = devHeaders(file, path, '<p>x</p>');
      const prod = production(path);
      expect([...dev.keys()].sort()).toEqual([...prod.keys()].sort());
      for (const [name, value] of prod) {
        if (name !== 'content-security-policy') expect(dev.get(name), name).toBe(value);
      }
    }
  });

  it('differ from the production CSP only by DEV_CSP_RELAXATIONS', () => {
    const prod = directives(production('/en/').get('content-security-policy') ?? '');
    const dev = directives(
      devHeaders(file, '/en/', '<script>a()</script>').get('content-security-policy') ?? '',
    );
    expect([...dev.keys()]).toEqual([...prod.keys()]);
    const changed = [...prod.keys()].filter((k) => dev.get(k) !== prod.get(k));
    expect(changed.sort()).toEqual(DEV_CSP_RELAXATIONS.map((r) => r.directive).sort());
    expect(dev.get('style-src')).toBe("'self' 'unsafe-inline'");
    expect(dev.get('script-src')).toBe(`${prod.get('script-src') ?? ''} ${cspHash('a()')}`);
    // Trusted Types, connect-src 'self' and the rest stay as in production.
    expect(dev.get('require-trusted-types-for')).toBe("'script'");
    expect(dev.get('connect-src')).toBe("'self'");
  });

  it('is refused by the production check, so it can never ship', () => {
    const csp = devCsp(production('/en/').get('content-security-policy') ?? '', []);
    expect(() => {
      assertProductionCsp(csp);
    }).toThrow(/unsafe-inline/);
  });

  it('only applies to the dev server, never to a build', () => {
    expect(securityHeadersDev(HEADERS_PATH).apply).toBe('serve');
  });

  it('astro.config.ts installs the plugin', () => {
    const config = readFileSync(join(import.meta.dirname, '../../astro.config.ts'), 'utf8');
    expect(config).toMatch(/securityHeadersDev\(/);
  });
});

describe('devHeadersMiddleware', () => {
  async function serve(handler: (req: IncomingMessage, res: ServerResponse) => void) {
    const middleware = devHeadersMiddleware(HEADERS_PATH);
    const server = createServer((req, res) => {
      middleware(req, res, () => {
        handler(req, res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    return {
      // eslint-disable-next-line no-restricted-globals -- Node test client for a local server
      get: (path: string) => fetch(url + path),
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  }

  it('hashes the inline scripts of a streamed HTML page into its CSP', async () => {
    const s = await serve((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.write('<!doctype html><script>one()</script>');
      res.end('<script>two()</script>');
    });
    const r = await s.get('/en/');
    const csp = r.headers.get('content-security-policy') ?? '';
    expect(csp).toContain(cspHash('one()'));
    expect(csp).toContain(cspHash('two()'));
    expect(r.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
    expect(await r.text()).toBe('<!doctype html><script>one()</script><script>two()</script>');
    await s.close();
  });

  it('passes other responses through with the headers set', async () => {
    const s = await serve((_req, res) => {
      res.setHeader('content-type', 'text/javascript');
      res.end('export {}');
    });
    const r = await s.get('/src/x.ts');
    expect(await r.text()).toBe('export {}');
    expect(r.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(r.headers.get('content-security-policy')).not.toContain('sha256-');
    await s.close();
  });
});
