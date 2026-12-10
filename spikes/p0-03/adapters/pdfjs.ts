// P0-03 bench adapter: pdf.js (pdfjs-dist 6.5.438), open and extract-text, with eval and
// scripting off as ADR-0006 requires.
import type { Adapter, TaskOutput } from '../../../bench/src/harness/types.ts';
import { SPIKE_DIR, classify } from './common.ts';

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

async function load(bytes: Uint8Array, password?: string) {
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    password,
    isEvalSupported: false,
    enableXfa: false,
    useSystemFonts: false,
    cMapUrl: `${SPIKE_DIR}node_modules/pdfjs-dist/cmaps/`,
    standardFontDataUrl: `${SPIKE_DIR}.cache/pdfjs-standard-fonts/`,
    wasmUrl: `${SPIKE_DIR}node_modules/pdfjs-dist/wasm/`,
    verbosity: 0,
  });
  return { task, doc: await task.promise };
}

const adapter: Adapter = {
  name: 'pdfjs',
  version: 'pdfjs-dist 6.5.438',
  description: 'pdf.js legacy build in Node, getTextContent joined with hasEOL',
  tasks: ['open', 'extract-text'],
  async run(task, { bytes, password }): Promise<TaskOutput> {
    let doc, loading;
    try {
      ({ task: loading, doc } = await load(bytes, password));
    } catch (e) {
      const msg = `${(e as Error).name} ${(e as Error).message}`;
      return task === 'open'
        ? { kind: 'open', ok: false, errorClass: classify(bytes, msg) }
        : { kind: 'unsupported', reason: `open failed: ${msg}` };
    }
    try {
      if (task === 'open') return { kind: 'open', ok: true, pages: doc.numPages };
      const pages: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        let s = '';
        for (const it of tc.items) if ('str' in it) s += it.str + (it.hasEOL ? '\n' : '');
        pages.push(s);
        page.cleanup();
      }
      return { kind: 'text', pages };
    } finally {
      await loading.destroy();
    }
  },
};
export default adapter;
