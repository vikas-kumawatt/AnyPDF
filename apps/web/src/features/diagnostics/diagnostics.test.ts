import { EngineError } from '@anypdf/engine-api';
import type { JobRecord } from '@anypdf/jobs';
import { StorageError } from '@anypdf/storage';
import { PackError } from '@anypdf/storage/packs';
import { describe, expect, it } from 'vitest';
import {
  browserFamily,
  collectDiagnostics,
  featureSupport,
  summariseErrors,
  summariseJobs,
  type DiagnosticsEnv,
  type DiagnosticsSources,
} from './collect.ts';
import { DROPPED_LINE, formatDiagnostics } from './format.ts';
import { DiagnosticsLog, LOG_STORAGE_KEY, UNKNOWN_CODE, type LogStorage } from './log.ts';
import { REDACTED, minuteStamp, safeId, safeOp, safeVersion } from './sanitize.ts';

/**
 * P1-23 acceptance: "copy-diagnostics output contains no file names (checked in a test)".
 * Every collector's input is seeded with file names wherever a string can go, as if each source
 * were buggy or hostile, and the copied text must contain none of them in any form. All names are
 * invented; none is a real person's file.
 *
 * Two kinds of channel:
 * - User-controlled text (error messages, details and causes, unknown error codes, the user agent,
 *   service worker URLs and states, storage entries, the stored log): every name, including bare
 *   words like `zebrafinal`.
 * - Our own identifiers (pack, engine, pool and operation names, versions, the commit, the locale):
 *   every name that has the shape of a file name (an extension, a path, a space, a non-ASCII
 *   letter). A bare lower-case word has the same shape as `pdfium`, so these channels can't tell
 *   them apart; they only ever carry ids from our code, build and pack manifests.
 */
const SEEDED_NAMES = [
  'Quarterly Zebra Report 2026.pdf',
  'C:\\Users\\Pelican\\Documents\\zebraledger-taxes.pdf',
  '/home/pelican/medical/zebrascan_0001.pdf',
  '~/Downloads/zebra-invoice.pdf',
  'zebra-invoice',
  'zebrafinal',
  'Übersicht-Zebra.pdf',
  'résumé-zebra.pdf'.normalize('NFC'),
  'résumé-zebra.pdf'.normalize('NFD'),
  '報告書ゼブラ.pdf',
  'تقرير-زيبرا.pdf',
  'отчёт-зебра.docx',
  '🦓 zebra.pdf',
  'file:///tmp/zebra%20notes.pdf',
  '..\\..\\zebra.pdf',
  'zebra.pdf\u0000.exe',
  'zebra\nerror.engine.internal: 1x',
] as const;

const OWN_WORDS = new Set(['file', 'error', 'engine', 'internal']);

/** Every form in which a seeded name could leak: whole, encoded, base name, stem and path parts. */
function needles(name: string): string[] {
  const forms = new Set<string>([
    name,
    name.normalize('NFC'),
    name.normalize('NFD'),
    encodeURIComponent(name),
    JSON.stringify(name).slice(1, -1),
  ]);
  const base = name.split(/[\\/]/).pop() ?? name;
  forms.add(base);
  forms.add(base.replace(/\.[^.]*$/, ''));
  for (const part of name.split(/[\\/\s.:%]+/)) forms.add(part);
  // Numbers alone ("2026", "0001") are not names: the report has dates and counts. Nor are the
  // report's own words that a seed contains ("damaged-file", "error.engine…").
  return [...forms].filter((f) => f.length >= 4 && !/^\d+$/.test(f) && !OWN_WORDS.has(f));
}

function fakeStorage(): LogStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

const NOW = Date.UTC(2026, 11, 21, 10, 42, 37);

/** What an identifier channel gets: the name if it can be told from an id, else a real id. */
function asIdentifier(name: string, fallback: string): string {
  return safeId(name) === REDACTED && safeOp(name) === REDACTED ? name : fallback;
}

function seededSources(name: string): DiagnosticsSources {
  const id = asIdentifier(name, 'zz-id');
  const version = asIdentifier(name, '9.9.9');
  const storage = fakeStorage();
  // A stored log that someone (or a bug) filled with the name in every field.
  storage.setItem(
    LOG_STORAGE_KEY,
    JSON.stringify({
      errors: [
        { source: name, code: name, at: NOW },
        { source: 'engine', code: name, at: NOW },
      ],
      jobs: [{ pool: id, op: id, outcome: name, waitMs: name, runMs: 5, at: name }],
    }),
  );
  const log = new DiagnosticsLog({ storage, now: () => NOW });
  log.recordError('engine', name);
  log.recordError('pack', name);
  log.recordFailure(
    new EngineError('damaged-file', `Could not open ${name}`, {
      engineId: name,
      details: { file: name, path: name },
      cause: new Error(name),
    }),
  );
  log.recordFailure(new StorageError('quota-exceeded', `no room for ${name}`, { cause: name }));
  log.recordFailure(new PackError('integrity', `bad chunk ${name}`));
  log.recordFailure(new Error(name));
  log.recordFailure(name);
  const record: JobRecord = { pool: id, op: id, outcome: name, waitMs: 1, runMs: 2 };
  log.recordJob(record);
  log.recordJob({ pool: 'pdfium', op: 'render', outcome: 'damaged-file', waitMs: 1, runMs: 40 });

  const directory = { name, keys: () => [name][Symbol.iterator]() };
  const worker = (state: string) => ({ state, scriptURL: `/sw.js?file=${name}` });
  const env: DiagnosticsEnv = {
    navigator: {
      userAgent: `Mozilla/5.0 (${name}; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 ${name}`,
      userAgentData: { brands: [{ brand: name, version: name }], platform: name },
      hardwareConcurrency: 8,
      storage: {
        estimate: () =>
          Promise.resolve({ usage: 1234, quota: 10 * 1024 ** 3, name } as StorageEstimate),
        persisted: () => Promise.resolve(false),
        getDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      },
      serviceWorker: {
        controller: worker('activated') as unknown as ServiceWorker,
        getRegistration: () =>
          Promise.resolve({
            scope: name,
            active: worker(name),
            waiting: worker('installed'),
            installing: null,
          } as unknown as ServiceWorkerRegistration),
      },
      clipboard: { writeText: () => Promise.resolve() },
    },
    WebAssembly,
    Worker: function Worker() {},
    SharedArrayBuffer,
    crossOriginIsolated: true,
    trustedTypes: { createPolicy: () => name },
    FileSystemFileHandle: { prototype: { createWritable: name } },
    indexedDB: { name },
    caches: { name },
    matchMedia: () => ({ matches: true, media: name }),
  };
  return {
    build: { version, commit: name, engines: { pdfium: '3.6.0', [id]: version, qpdf: version } },
    locale: name,
    supportedLocales: ['en', 'ar', 'zh-Hans'],
    env,
    packs: {
      list: () =>
        Promise.resolve([
          { id, version, size: 99 },
          { id: 'dev-test', version: '1.0.0-test', size: 4096 },
        ]),
    },
    log,
    scheduler: {
      pools: [id, 'pdfium'],
      stats: () => ({ workers: 2, busy: 1, queued: 0, spawned: 3, terminated: 1 }),
      recentJobs: () => [record],
    },
    now: () => NOW,
  };
}

describe('copy diagnostics holds no file names (P1-23 acceptance)', () => {
  it.each(SEEDED_NAMES.map((n) => [JSON.stringify(n), n]))(
    'no trace of %s in the copied text',
    async (_label, name) => {
      const text = formatDiagnostics(await collectDiagnostics(seededSources(name)));
      const lower = text.toLowerCase();
      for (const needle of needles(name)) expect(lower).not.toContain(needle.toLowerCase());
      // Every seeded name contains "zebra" in some script; the Latin word must never appear.
      expect(lower).not.toContain('zebra');
      expect(text).not.toMatch(/[\\/]|\.(?:pdf|docx|exe)\b/i);
      expect(text).toMatch(/^[\x20-\x7e\n]*$/);
      expect(text).not.toContain(DROPPED_LINE);
      // The seeds did reach the collectors, and were refused there…
      expect(text).toContain(`app.locale: ${REDACTED}`);
      expect(text).toContain(`sw.active: ${REDACTED}`);
      // …while what is really ours still shows.
      expect(text).toContain('engine.pdfium: 3.6.0');
      expect(text).toContain('pack.dev-test: 1.0.0-test (4.0 KiB)');
      expect(text).toContain('error.engine.damaged-file: 2x');
      expect(text).toContain('error.storage.quota-exceeded: 1x');
      expect(text).toContain('error.pack.integrity: 1x');
      expect(text).toContain(`error.engine.${UNKNOWN_CODE}`);
      expect(text).toContain('browser: chrome 131 (blink)');
    },
  );

  it('the log never stores a message, detail or name', () => {
    const storage = fakeStorage();
    const log = new DiagnosticsLog({ storage, now: () => NOW });
    for (const name of SEEDED_NAMES) {
      const id = asIdentifier(name, 'zz-id');
      log.recordFailure(new EngineError('internal', name, { details: { name } }));
      log.recordError('storage', name);
      log.recordJob({ pool: id, op: id, outcome: name, waitMs: 0, runMs: 0 });
    }
    const stored = storage.getItem(LOG_STORAGE_KEY) ?? '';
    expect(stored.toLowerCase()).not.toContain('zebra');
    expect(stored).toMatch(/^[\x20-\x7e]*$/);
  });
});

describe('collectDiagnostics', () => {
  function plainSources(overrides: Partial<DiagnosticsSources> = {}): DiagnosticsSources {
    return {
      build: { version: '0.0.0', commit: '0123456789ab', engines: { pdfium: '3.6.0' } },
      locale: 'en',
      supportedLocales: ['en'],
      now: () => NOW,
      ...overrides,
    };
  }

  it('reports an empty environment without throwing', async () => {
    const text = formatDiagnostics(await collectDiagnostics(plainSources()));
    expect(text).toContain('AnyPDF diagnostics (schema 1)');
    expect(text).toContain('collected: 2026-12-21T10:42Z');
    expect(text).toContain('app.commit: 0123456789ab');
    expect(text).toContain('app.locale: en');
    expect(text).toContain('browser: other ? (other)');
    expect(text).toContain('feature.workers: no');
    expect(text).toContain('storage.opfs: unsupported');
    expect(text).toContain('storage.usage: unknown of unknown (unknown)');
    expect(text).toContain('packs: unsupported');
    expect(text).toContain('sw.supported: no');
    expect(text).toContain('jobs: none');
    expect(text).toContain('errors: none');
  });

  it('reports a source that hangs as unknown, and still finishes', async () => {
    const never = new Promise<never>(() => undefined);
    const report = await collectDiagnostics(
      plainSources({
        timeoutMs: 20,
        env: {
          navigator: {
            storage: { persisted: () => never, estimate: () => never, getDirectory: () => never },
            serviceWorker: { controller: null, getRegistration: () => never },
          },
          caches: {},
        },
        packs: { list: () => never },
      }),
    );
    expect(report.storage).toMatchObject({ opfs: 'unavailable', persistence: 'unknown' });
    expect(report.storage.usage).toBeNull();
    expect(report.packs.status).toBe('error');
    expect(report.serviceWorker).toMatchObject({
      supported: true,
      controlled: false,
      active: null,
    });
  });

  it('reports a rejected OPFS root as unavailable (WebKit ephemeral sessions)', async () => {
    const report = await collectDiagnostics(
      plainSources({
        env: {
          navigator: {
            storage: { getDirectory: () => Promise.reject(new DOMException('x', 'UnknownError')) },
          },
        },
      }),
    );
    expect(report.storage.opfs).toBe('unavailable');
  });

  it('lists live pool statistics and the logged jobs', async () => {
    const log = new DiagnosticsLog({ now: () => NOW });
    for (const runMs of [10, 30, 20]) {
      log.recordJob({ pool: 'pdfium', op: 'render', outcome: 'ok', waitMs: 0, runMs });
    }
    log.recordJob({ pool: 'pdfium', op: 'render', outcome: 'aborted', waitMs: 0, runMs: 5 });
    const text = formatDiagnostics(
      await collectDiagnostics(
        plainSources({
          log,
          scheduler: {
            pools: ['pdfium', 'qpdf'],
            stats: (pool) =>
              pool === 'pdfium'
                ? { workers: 3, busy: 1, queued: 2, spawned: 4, terminated: 1 }
                : { workers: 0, busy: 0, queued: 0, spawned: 0, terminated: 0 },
            recentJobs: () => [],
          },
        }),
      ),
    );
    expect(text).toContain('pool.pdfium: 3 workers, 1 busy, 2 queued, 4 started, 1 stopped');
    expect(text).toContain('pool.qpdf: 0 workers');
    expect(text).toContain(
      'job.pdfium.render: 4 run, 0 failed, 1 cancelled, median 15 ms, max 30 ms',
    );
    // A cancellation is not an error.
    expect(text).toContain('errors: none');
  });
});

describe('browserFamily', () => {
  const cases: [string, string | undefined, string, string, number | null, string][] = [
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      undefined,
      'chrome',
      'blink',
      131,
      'windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Windows',
      'edge',
      'blink',
      131,
      'windows',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      undefined,
      'firefox',
      'gecko',
      133,
      'linux',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
      undefined,
      'safari',
      'webkit',
      18,
      'macos',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
      undefined,
      'chrome',
      'webkit',
      131,
      'ios',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
      undefined,
      'samsung',
      'blink',
      27,
      'android',
    ],
    [
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      undefined,
      'chrome',
      'blink',
      131,
      'chromeos',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36',
      undefined,
      'chrome',
      'blink',
      158,
      'linux',
    ],
    ['', undefined, 'other', 'other', null, 'other'],
  ];
  it.each(cases)('%s', (ua, platform, name, engine, major, os) => {
    const env: DiagnosticsEnv = {
      navigator: {
        userAgent: ua,
        ...(platform === undefined ? {} : { userAgentData: { platform } }),
      },
    };
    expect(browserFamily(env)).toEqual({ name, engine, major, os });
  });
});

describe('featureSupport', () => {
  it('detects WebAssembly SIMD, shared memory and exceptions in Node', () => {
    const features = featureSupport({ WebAssembly, SharedArrayBuffer });
    expect(features.wasm).toBe(true);
    expect(features.wasmSimd).toBe(true);
    expect(features.wasmSharedMemory).toBe(true);
    expect(features.sharedArrayBuffer).toBe(true);
    expect(features.wasmExceptions).toBe(
      typeof (WebAssembly as { Tag?: unknown }).Tag === 'function',
    );
  });

  it('reports SIMD as missing when the engine rejects the module', () => {
    const features = featureSupport({ WebAssembly: { validate: () => false } });
    expect(features.wasmSimd).toBe(false);
    expect(features.wasmSharedMemory).toBe(false);
  });
});

describe('DiagnosticsLog', () => {
  it('keeps codes, counts and minute-rounded times across instances (pages of one tab)', () => {
    const storage = fakeStorage();
    let now = NOW;
    const first = new DiagnosticsLog({ storage, now: () => now });
    first.recordError('engine', 'out-of-memory');
    now += 3 * 60_000;
    const second = new DiagnosticsLog({ storage, now: () => now });
    second.recordError('engine', 'out-of-memory');
    expect(summariseErrors(second.snapshot().errors)).toEqual([
      {
        source: 'engine',
        code: 'out-of-memory',
        count: 2,
        first: '2026-12-21T10:42Z',
        last: '2026-12-21T10:45Z',
      },
    ]);
    second.clear();
    expect(storage.data.has(LOG_STORAGE_KEY)).toBe(false);
    expect(first.snapshot().errors).toEqual([]);
  });

  it('works without storage, and when storage throws', () => {
    const throwing: LogStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    for (const log of [new DiagnosticsLog(), new DiagnosticsLog({ storage: throwing })]) {
      log.recordError('app', 'uncaught');
      expect(log.snapshot().errors).toHaveLength(1);
      log.clear();
      expect(log.snapshot().errors).toEqual([]);
    }
  });

  it('starts again from damaged storage', () => {
    const storage = fakeStorage();
    storage.setItem(LOG_STORAGE_KEY, '{not json');
    const log = new DiagnosticsLog({ storage });
    expect(log.snapshot()).toEqual({ errors: [], jobs: [] });
  });

  it('bounds what it keeps', () => {
    const log = new DiagnosticsLog({ now: () => NOW });
    for (let i = 0; i < 500; i++) {
      log.recordError('engine', 'internal');
      log.recordJob({ pool: 'pdfium', op: 'render', outcome: 'ok', waitMs: 0, runMs: i });
    }
    expect(log.snapshot().errors).toHaveLength(200);
    expect(log.snapshot().jobs).toHaveLength(100);
  });
});

describe('summaries and allowlists', () => {
  it('summarises jobs by pool and operation', () => {
    expect(
      summariseJobs([
        { pool: 'qpdf', op: 'encrypt', outcome: 'engine-crashed', runMs: 7 },
        { pool: 'qpdf', op: 'encrypt', outcome: 'ok', runMs: 3 },
      ]),
    ).toEqual([
      {
        pool: 'qpdf',
        op: 'encrypt',
        count: 2,
        failed: 1,
        cancelled: 0,
        medianRunMs: 5,
        maxRunMs: 7,
      },
    ]);
  });

  it('accepts our identifiers and versions, and nothing shaped like a file name', () => {
    expect(['pdfium', 'dev-test', 'engine-crashed'].map(safeId)).toEqual([
      'pdfium',
      'dev-test',
      'engine-crashed',
    ]);
    expect(['3.6.0', '26.8.3.1', '1.0.0-test', '1.2.3+build.5'].map(safeVersion)).toEqual([
      '3.6.0',
      '26.8.3.1',
      '1.0.0-test',
      '1.2.3+build.5',
    ]);
    for (const value of ['a.pdf', 'My File', 'Pdfium', 'x/y', 'é', '', 'a'.repeat(41), 5]) {
      expect(safeId(value)).toBe(REDACTED);
    }
    for (const value of ['1.pdf', 'v1', '1 0', '1/2', '1.0.0-tést']) {
      expect(safeVersion(value)).toBe(REDACTED);
    }
    expect(minuteStamp(NOW)).toBe('2026-12-21T10:42Z');
  });
});
