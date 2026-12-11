// P8-01 spike: loopback static server with COOP/COEP (LibreOffice WASM needs threads, so the page
// must be cross-origin isolated). Serves the built LibreOffice output, the spike page, the bench
// fonts and corpus, and accepts uploaded PDFs into .cache/wasm/. Test data only.
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPIKE = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(SPIKE, '..', '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
};

export function startServer({ loDir, port = 0 }) {
  const routes = [
    ['/lo/', loDir],
    ['/spike/', join(SPIKE, 'web')],
    ['/corpus/', join(REPO, 'bench/corpus/files')],
    ['/fonts/', join(REPO, 'bench/.cache/fonts')],
  ];
  const outDir = join(SPIKE, '.cache', 'wasm');
  mkdirSync(outDir, { recursive: true });
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const headers = {
      'Cache-Control': 'no-store',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    };
    const path = decodeURIComponent(url.pathname);
    if (req.method === 'POST' && path.startsWith('/upload/')) {
      const name = path.slice('/upload/'.length).replace(/[^\w.-]/g, '_');
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        writeFileSync(join(outDir, name), Buffer.concat(chunks));
        res.writeHead(204, headers).end();
      });
      return;
    }
    const route = routes.find(([p]) => path.startsWith(p));
    if (!route) return res.writeHead(404, headers).end();
    const file = normalize(join(route[1], path.slice(route[0].length)));
    if (!file.startsWith(route[1]) || !existsSync(file) || !statSync(file).isFile()) {
      return res.writeHead(404, headers).end();
    }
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
