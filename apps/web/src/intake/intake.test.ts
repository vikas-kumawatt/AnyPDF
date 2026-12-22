import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILE_HANDLER_ACCEPT, SHARE_TARGET_ACTION } from '../pwa/config.ts';
import { consumeLaunches } from './collect.ts';
import { EARLY_DROPS, INTAKE_READY } from './early-drop-keys.ts';
import { SNIFF_BYTES, extensionOf, kindOf, looksLikePdf, sortFiles } from './kinds.ts';
import { SHARE_CACHE, SHARE_TTL_MS, isBatchId, keepShared, takeShared } from './share.ts';
import { forgetKept, keptFile, storeFiles } from './store.ts';

const pdf = (name = 'synthetic.pdf', type = 'application/pdf', body = '%PDF-1.7\n%%EOF') =>
  new File([body], name, { type });

describe('kinds: what AnyPDF takes', () => {
  it('takes every type and extension the manifest offers the OS', () => {
    for (const [type, exts] of Object.entries(FILE_HANDLER_ACCEPT)) {
      expect(kindOf({ name: 'x.bin', type }), type).toBeDefined();
      for (const ext of exts) expect(kindOf({ name: `x${ext}`, type: '' }), ext).toBeDefined();
    }
  });

  it('sorts PDFs, images and office documents', () => {
    expect(kindOf({ name: 'a.pdf', type: 'application/pdf' })).toBe('pdf');
    expect(kindOf({ name: 'A.PDF', type: '' })).toBe('pdf');
    expect(kindOf({ name: 'a.pdf', type: 'application/octet-stream' })).toBe('pdf');
    expect(kindOf({ name: 'scan.jpeg', type: 'image/jpeg' })).toBe('image');
    expect(kindOf({ name: 'deck.pptx', type: '' })).toBe('office');
    expect(kindOf({ name: 'notes.txt', type: 'text/plain' })).toBeUndefined();
    expect(kindOf({ name: 'setup.exe', type: 'application/x-msdownload' })).toBeUndefined();
  });

  it('reads extensions case-insensitively, ignoring dotfiles', () => {
    expect(extensionOf('report.final.PDF')).toBe('.pdf');
    expect(extensionOf('.pdf')).toBe('');
    expect(extensionOf('noext')).toBe('');
  });

  it('sniffs only unlabelled files, and only their first bytes', async () => {
    const lead = ' '.repeat(100);
    expect(await looksLikePdf(new File([`${lead}%PDF-2.0`], 'x'))).toBe(true);
    expect(await looksLikePdf(new File(['hello'], 'x'))).toBe(false);
    // A header past the sniffed range is not looked for: the file isn't read whole.
    expect(await looksLikePdf(new File([`${' '.repeat(SNIFF_BYTES)}%PDF-`], 'x'))).toBe(false);

    let read = -1;
    const probe = {
      name: 'shared',
      type: '',
      slice(start?: number, end?: number) {
        read = (end ?? 0) - (start ?? 0);
        return new Blob(['%PDF-1.4']);
      },
    };
    const sorted = await sortFiles([probe, { name: 'a.txt', type: 'text/plain' }]);
    expect(read).toBe(SNIFF_BYTES);
    expect(sorted.accepted.map((a) => a.kind)).toEqual(['pdf']);
    expect(sorted.rejected.map((f) => f.name)).toEqual(['a.txt']);
  });

  it('keeps the order files came in', async () => {
    const files = [pdf('b.pdf'), new File([''], 'x.zip'), pdf('a.pdf'), new File([''], 'c.png')];
    const sorted = await sortFiles(files);
    expect(sorted.accepted.map((a) => a.file.name)).toEqual(['b.pdf', 'a.pdf', 'c.png']);
    expect(sorted.rejected.map((f) => f.name)).toEqual(['x.zip']);
  });
});

describe('launchQueue ("Open with")', () => {
  it('is skipped where the browser has none', () => {
    expect(consumeLaunches({} as Window, () => undefined)).toBe(false);
  });

  it('hands over the files of each launch, skipping folders and unreadable handles', async () => {
    let consumer: ((p: unknown) => void) | undefined;
    const win = {
      launchQueue: {
        setConsumer: (c: (p: unknown) => void) => {
          consumer = c;
        },
      },
    } as unknown as Window;
    const got: string[][] = [];
    expect(consumeLaunches(win, (files) => got.push(files.map((f) => f.name)))).toBe(true);
    consumer?.({
      files: [
        { kind: 'file', getFile: () => Promise.resolve(pdf('one.pdf')) },
        { kind: 'directory' },
        { kind: 'file', getFile: () => Promise.reject(new Error('gone')) },
      ],
    });
    consumer?.({ files: [] });
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toEqual([['one.pdf']]);
  });
});

/** Just enough Cache Storage for the share batches (Node has Request and Response). */
function fakeCaches(): CacheStorage & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>();
  const key = (r: RequestInfo | URL) => (r instanceof Request ? r.url : String(r));
  const cache = {
    keys: () => Promise.resolve([...entries.keys()].map((u) => new Request(u))),
    match: (r: RequestInfo | URL) => Promise.resolve(entries.get(key(r))?.clone()),
    put: async (r: RequestInfo | URL, res: Response) => {
      // Read the body as the browser does when it stores it.
      const body = await res.blob();
      entries.set(key(r), new Response(body, { headers: res.headers }));
    },
    delete: (r: RequestInfo | URL) => Promise.resolve(entries.delete(key(r))),
  };
  let opened = false;
  return {
    entries,
    open: (name: string) => {
      expect(name).toBe(SHARE_CACHE);
      opened = true;
      return Promise.resolve(cache as unknown as Cache);
    },
    has: () => Promise.resolve(opened),
  } as unknown as CacheStorage & { entries: Map<string, Response> };
}

const ORIGIN = 'https://anypdf.invalid';
const BATCH = '0b7a3c1e-1d3c-4c8e-9a8b-2f6e1d0c9b7a';
const OTHER = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';

describe('share target batches', () => {
  it('keeps the files under the share action and gives them back in order, then removes them', async () => {
    const caches = fakeCaches();
    const files = [pdf('ünïcode name.pdf'), new File(['img'], 'photo.png', { type: 'image/png' })];
    expect(await keepShared(caches, ORIGIN, files, BATCH, 1000)).toBe(BATCH);
    for (const url of caches.entries.keys()) {
      expect(new URL(url).pathname.startsWith(`${SHARE_TARGET_ACTION}files/${BATCH}/`)).toBe(true);
    }

    const taken = await takeShared(caches, BATCH);
    expect(taken.map((f) => [f.name, f.type, f.size])).toEqual([
      ['ünïcode name.pdf', 'application/pdf', files[0]?.size],
      ['photo.png', 'image/png', 3],
    ]);
    expect(await taken[0]?.text()).toBe('%PDF-1.7\n%%EOF');
    expect(caches.entries.size).toBe(0);
    expect(await takeShared(caches, BATCH)).toEqual([]);
  });

  it('takes only its own batch, and ignores ids that are not batch ids', async () => {
    const caches = fakeCaches();
    await keepShared(caches, ORIGIN, [pdf('a.pdf')], BATCH, 1000);
    await keepShared(caches, ORIGIN, [pdf('b.pdf')], OTHER, 1001);
    expect((await takeShared(caches, OTHER)).map((f) => f.name)).toEqual(['b.pdf']);
    expect(caches.entries.size).toBe(1);
    expect(await takeShared(caches, '../../etc')).toEqual([]);
    expect(isBatchId(null)).toBe(false);
    expect(isBatchId(BATCH)).toBe(true);
  });

  it('removes batches nobody took once they are old, and keeps nothing for an empty share', async () => {
    const caches = fakeCaches();
    await keepShared(caches, ORIGIN, [pdf('old.pdf')], OTHER, 0);
    expect(await keepShared(caches, ORIGIN, [], BATCH, SHARE_TTL_MS + 1)).toBeUndefined();
    expect(caches.entries.size).toBe(0);
  });

  it('takes nothing when the share cache was never made (no share, or cleared)', async () => {
    const caches = { has: () => Promise.resolve(false) } as unknown as CacheStorage;
    expect(await takeShared(caches, BATCH)).toEqual([]);
  });
});

describe('storing files that came in', () => {
  it('stores each file and keeps its File for this page', async () => {
    forgetKept();
    let n = 0;
    const put = (input: { name: string; type?: string; data: unknown }) => {
      n++;
      expect(input.data).toBeInstanceOf(File);
      return Promise.resolve({ id: `id-${String(n)}`, name: input.name });
    };
    const files = [pdf('a.pdf'), pdf('b.pdf')];
    const stored = await storeFiles({ files: { put } } as never, files);
    expect(stored.map((s) => s.record.id)).toEqual(['id-1', 'id-2']);
    expect(keptFile('id-2')).toBe(files[1]);
    expect(keptFile('nope')).toBeUndefined();
  });

  it('stops at the first failure and keeps what was stored before it', async () => {
    forgetKept();
    const put = (input: { name: string }) =>
      input.name === 'b.pdf'
        ? Promise.reject(new DOMException('full', 'QuotaExceededError'))
        : Promise.resolve({ id: 'id-a' });
    await expect(
      storeFiles({ files: { put } } as never, [pdf('a.pdf'), pdf('b.pdf')]),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(keptFile('id-a')).toBeDefined();
  });
});

describe('early drop guard', () => {
  it('uses the same window keys as usePageIntake', () => {
    const guard = readFileSync(join(import.meta.dirname, 'early-drop.js'), 'utf8');
    expect(guard).toContain(`window.${EARLY_DROPS}`);
    expect(guard).toContain(`window.${INTAKE_READY}`);
  });
});

describe('app shell messages', () => {
  it('carry every errors message the intake ErrorPanel shows, and no other', async () => {
    const { ACTION_LABELS, UnsupportedFileError, describeError } = await import('@anypdf/errors');
    const { createTranslator } = await import('@anypdf/i18n');
    const { appShellMessages } = await import('../site/intake-messages.ts');
    const i18n = appShellMessages('en');
    const tr = createTranslator('en', i18n.messages);
    const d = describeError(new UnsupportedFileError(1));
    const keys = [d.title, d.why, d.fix, ...d.actions.map((a) => ACTION_LABELS[a])];
    for (const key of keys) expect(tr.t(key), key).not.toBe(key);
    expect(Object.keys(i18n.messages.errors ?? {}).sort()).toEqual(['action', 'copy']);
    expect(JSON.stringify(i18n.messages.errors).length).toBeLessThan(600);
  });
});
