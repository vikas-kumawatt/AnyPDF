// P0-03 spike: local static server for the browser measurements. Loopback only, test data only.
// Serves the spike page, the vendored PDFium build, pdf.js and the benchmark corpus with the
// production security headers from deploy/cloudflare/_headers, and accepts uploads of rendered
// pixels into .cache/ so Node can score them.
//
//   mode "prod"  : COOP/COEP + production CSP (incl. require-trusted-types-for 'script')
//   mode "nocoi" : production CSP, no COOP/COEP (crossOriginIsolated false: the fallback path)
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPIKE = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(SPIKE, '..', '..');

/** The production CSP, read from the deploy headers so the spike tests what ships. */
export const PROD_CSP = readFileSync(join(REPO, 'deploy/cloudflare/_headers'), 'utf8')
  .split('\n')
  .find((l) => l.trim().startsWith('Content-Security-Policy:'))
  .split('Content-Security-Policy:')[1]
  .trim();

const ROUTES = [
  ['/spike/src/', join(SPIKE, 'src')],
  ['/spike/', join(SPIKE, 'web')],
  ['/pdfium/', join(REPO, 'wasm/dist/pdfium')],
  ['/pdfjs/', join(SPIKE, 'node_modules/pdfjs-dist')],
  ['/pdfjs-fonts/', join(SPIKE, '.cache/pdfjs-standard-fonts')],
  ['/corpus/', join(REPO, 'bench/corpus/files')],
  ['/fonts/', join(REPO, 'bench/.cache/fonts')], // OFL Noto, fetched by pnpm bench:fonts
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.icc': 'application/octet-stream',
  '.ttf': 'font/ttf',
};

export function startServer({ port = 0, mode = 'prod' } = {}) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const headers = {
      'Cache-Control': 'no-cache',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': PROD_CSP,
      'X-Content-Type-Options': 'nosniff',
    };
    if (mode === 'prod') {
      headers['Cross-Origin-Opener-Policy'] = 'same-origin';
      headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
    }
    if (req.method === 'POST' && url.pathname.startsWith('/upload/')) {
      const out = join(
        SPIKE,
        '.cache',
        'uploads',
        normalize(url.pathname.slice(8)).replace(/^(\.\.[/\\])+/, ''),
      );
      mkdirSync(dirname(out), { recursive: true });
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        writeFileSync(out, Buffer.concat(chunks));
        res.writeHead(204, headers).end();
      });
      return;
    }
    // Register finding F2: never serve pdf.js's GPL Liberation fonts.
    if (/LiberationSans|LICENSE_LIBERATION/.test(url.pathname))
      return res.writeHead(404, headers).end();
    const route = ROUTES.find(([p]) => url.pathname.startsWith(p));
    if (!route) return res.writeHead(404, headers).end();
    const file = join(route[1], normalize(decodeURIComponent(url.pathname.slice(route[0].length))));
    if (!file.startsWith(route[1]) || !existsSync(file) || statSync(file).isDirectory())
      return res.writeHead(404, headers).end();
    headers['Content-Type'] = TYPES[extname(file)] ?? 'application/octet-stream';
    headers['Content-Length'] = statSync(file).size;
    res.writeHead(200, headers);
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () =>
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }),
    ),
  );
}
