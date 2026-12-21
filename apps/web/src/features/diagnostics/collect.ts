/**
 * Collects the diagnostics report (P1-23, architecture §9): non-identifying facts about the app,
 * the browser and this device's AnyPDF storage, for a person to paste into a bug report.
 *
 * Every source is passed in (`DiagnosticsSources`), so the collectors run in Node tests with fakes
 * and in the browser with `appDiagnosticsSources()` (app.ts). Each collector:
 * - reads only what it reports: no directory listing, no cache keys, no database rows, no error
 *   messages, URLs or user agent strings in the output (the user agent is reduced to a family);
 * - checks every string against an allowlist (`sanitize.ts`) or a fixed set of values;
 * - fails on its own: a source that throws or hangs reports `null` / `error`, the rest still runs.
 * Nothing is sent anywhere: the result is shown on screen and copied only when the person asks.
 */
import type { JobRecord, PoolStats } from '@anypdf/jobs';
import type { PersistenceState, QuotaLevel } from '@anypdf/storage';
import { toSnapshot } from '@anypdf/storage';
import type { DiagnosticsLog } from './log.ts';
import {
  minuteStamp,
  oneOf,
  type REDACTED,
  safeCommit,
  safeCount,
  safeId,
  safeOp,
  safeVersion,
} from './sanitize.ts';

export const REPORT_SCHEMA = 1;

export const BROWSER_NAMES = [
  'chrome',
  'edge',
  'opera',
  'samsung',
  'firefox',
  'safari',
  'other',
] as const;
export const BROWSER_ENGINES = ['blink', 'gecko', 'webkit', 'other'] as const;
export const OS_FAMILIES = [
  'windows',
  'macos',
  'ios',
  'android',
  'chromeos',
  'linux',
  'other',
] as const;
export type BrowserName = (typeof BROWSER_NAMES)[number];
export type BrowserEngine = (typeof BROWSER_ENGINES)[number];
export type OsFamily = (typeof OS_FAMILIES)[number];

/** The features the report lists, in this order. */
export const FEATURES = [
  'workers',
  'wasm',
  'wasmSimd',
  'wasmSharedMemory',
  'wasmExceptions',
  'sharedArrayBuffer',
  'crossOriginIsolated',
  'trustedTypes',
  'opfs',
  'opfsWritable',
  'indexedDb',
  'cacheStorage',
  'serviceWorker',
  'clipboard',
] as const;
export type Feature = (typeof FEATURES)[number];

const SW_STATES = [
  'parsed',
  'installing',
  'installed',
  'activating',
  'activated',
  'redundant',
] as const;
type SwState = (typeof SW_STATES)[number];

export interface DiagnosticsReport {
  readonly schema: typeof REPORT_SCHEMA;
  /** UTC, to the minute. */
  readonly collectedAt: string;
  readonly app: {
    readonly version: string;
    readonly commit: string;
    readonly locale: string;
    readonly engines: readonly { readonly id: string; readonly version: string }[];
  };
  readonly browser: {
    readonly name: BrowserName;
    readonly engine: BrowserEngine;
    readonly major: number | null;
    readonly os: OsFamily;
    readonly cores: number | null;
    /** Running as the installed app (display-mode standalone). */
    readonly installed: boolean | null;
  };
  readonly features: Readonly<Record<Feature, boolean | null>>;
  readonly storage: {
    /** `unavailable`: the API exists but refused (WebKit's ephemeral sessions, some private modes). */
    readonly opfs: 'available' | 'unavailable' | 'unsupported';
    readonly persistence: PersistenceState | 'unknown';
    readonly usage: number | null;
    readonly quota: number | null;
    readonly level: QuotaLevel;
  };
  readonly packs: {
    readonly status: 'ok' | 'unsupported' | 'error';
    readonly installed: readonly {
      readonly id: string;
      readonly version: string;
      readonly bytes: number | null;
    }[];
  };
  readonly serviceWorker: {
    readonly supported: boolean;
    /** A service worker controls this page. */
    readonly controlled: boolean | null;
    readonly active: SwState | 'none' | typeof REDACTED | null;
    readonly waiting: boolean | null;
    readonly installing: boolean | null;
  };
  readonly jobs: {
    /** Live pool statistics, when this page has a job scheduler. */
    readonly pools: readonly ({ readonly name: string } & PoolStats)[];
    /** Recent jobs by pool and operation. */
    readonly recent: readonly JobSummary[];
  };
  /** Error codes by source, with counts and the first and last time seen (to the minute). */
  readonly errors: readonly ErrorSummary[];
}

export interface JobSummary {
  readonly pool: string;
  readonly op: string;
  readonly count: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly medianRunMs: number;
  readonly maxRunMs: number;
}

export interface ErrorSummary {
  readonly source: string;
  readonly code: string;
  readonly count: number;
  readonly first: string;
  readonly last: string;
}

/** The globals the collectors read. In the browser, `globalThis`. All optional: Node lacks most. */
export interface DiagnosticsEnv {
  readonly navigator?: {
    readonly userAgent?: string;
    readonly userAgentData?: {
      readonly brands?: readonly { brand: string; version: string }[];
      readonly platform?: string;
    };
    readonly hardwareConcurrency?: number;
    readonly storage?: Partial<Pick<StorageManager, 'estimate' | 'persisted' | 'getDirectory'>>;
    readonly serviceWorker?: Partial<
      Pick<ServiceWorkerContainer, 'controller' | 'getRegistration'>
    >;
    readonly clipboard?: Partial<Pick<Clipboard, 'writeText'>>;
  };
  readonly WebAssembly?: Partial<Pick<typeof WebAssembly, 'validate' | 'Memory'>> & {
    readonly Tag?: unknown;
  };
  readonly Worker?: unknown;
  readonly SharedArrayBuffer?: unknown;
  readonly crossOriginIsolated?: boolean;
  readonly trustedTypes?: { readonly createPolicy?: unknown };
  readonly FileSystemFileHandle?: { readonly prototype: object };
  readonly indexedDB?: unknown;
  readonly caches?: unknown;
  readonly matchMedia?: (query: string) => { readonly matches: boolean };
}

export interface DiagnosticsSources {
  readonly build: {
    readonly version: string;
    readonly commit: string;
    readonly engines: Readonly<Record<string, string>>;
  };
  /** The page's locale code, and the codes the site has (anything else is not reported). */
  readonly locale: string;
  readonly supportedLocales: readonly string[];
  readonly env?: DiagnosticsEnv;
  /** The pack manager's `list()` (`@anypdf/storage/packs`). */
  readonly packs?: { list(): Promise<readonly { id: string; version: string; size?: number }[]> };
  readonly log?: Pick<DiagnosticsLog, 'snapshot'>;
  /** This page's job scheduler, if it has one, and its pool names. */
  readonly scheduler?: {
    readonly pools: readonly string[];
    stats(pool: string): PoolStats;
    recentJobs(): readonly JobRecord[];
  };
  readonly now?: () => number;
  /** How long one source may take before it is reported as unknown. Default 2000 ms. */
  readonly timeoutMs?: number;
}

const TIMEOUT = Symbol('timeout');

async function within<T>(promise: Promise<T> | T, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<typeof TIMEOUT>((resolve) => {
        timer = setTimeout(() => {
          resolve(TIMEOUT);
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

// ------------------------------------------------------------------ browser and OS

function majorOf(version: string | undefined): number | null {
  const major = version === undefined ? NaN : Number.parseInt(version, 10);
  return Number.isInteger(major) && major > 0 && major < 10_000 ? major : null;
}

/**
 * Browser and OS family from the user agent (and User-Agent Client Hints where they exist). Only
 * the family names and the major version leave this function, never the string itself.
 */
export function browserFamily(
  env: DiagnosticsEnv | undefined,
): Pick<DiagnosticsReport['browser'], 'name' | 'engine' | 'major' | 'os'> {
  const ua = typeof env?.navigator?.userAgent === 'string' ? env.navigator.userAgent : '';
  const match = (re: RegExp): string | undefined => re.exec(ua)?.[1];
  let name: BrowserName = 'other';
  let engine: BrowserEngine = 'other';
  let major: number | null = null;
  const pick = (n: BrowserName, e: BrowserEngine, version: string | undefined): void => {
    name = n;
    engine = e;
    major = majorOf(version);
  };
  const ios = /\b(?:iPhone|iPad|iPod)\b/.test(ua);
  if (ios && /\bCriOS\//.test(ua)) pick('chrome', 'webkit', match(/\bCriOS\/(\d+)/));
  else if (ios && /\bFxiOS\//.test(ua)) pick('firefox', 'webkit', match(/\bFxiOS\/(\d+)/));
  else if (ios && /\bEdgiOS\//.test(ua)) pick('edge', 'webkit', match(/\bEdgiOS\/(\d+)/));
  else if (/\bFirefox\//.test(ua)) pick('firefox', 'gecko', match(/\bFirefox\/(\d+)/));
  else if (/\bEdg\//.test(ua)) pick('edge', 'blink', match(/\bEdg\/(\d+)/));
  else if (/\bOPR\//.test(ua)) pick('opera', 'blink', match(/\bOPR\/(\d+)/));
  else if (/\bSamsungBrowser\//.test(ua))
    pick('samsung', 'blink', match(/\bSamsungBrowser\/(\d+)/));
  else if (/\b(?:Headless)?Chrom(?:e|ium)\//.test(ua))
    pick('chrome', 'blink', match(/\b(?:Headless)?Chrom(?:e|ium)\/(\d+)/));
  else if (/\bSafari\//.test(ua) && /\bVersion\//.test(ua))
    pick('safari', 'webkit', match(/\bVersion\/(\d+)/));
  else if (/\bAppleWebKit\//.test(ua)) pick('other', 'webkit', undefined);

  const platform = env?.navigator?.userAgentData?.platform;
  const os: OsFamily =
    platform === 'Windows'
      ? 'windows'
      : platform === 'macOS'
        ? 'macos'
        : platform === 'Android'
          ? 'android'
          : platform === 'Chrome OS' || platform === 'ChromeOS'
            ? 'chromeos'
            : platform === 'Linux'
              ? 'linux'
              : ios
                ? 'ios'
                : /\bAndroid\b/.test(ua)
                  ? 'android'
                  : /\bCrOS\b/.test(ua)
                    ? 'chromeos'
                    : /\bWindows\b/.test(ua)
                      ? 'windows'
                      : /\bMac OS X\b|\bMacintosh\b/.test(ua)
                        ? 'macos'
                        : /\bLinux\b/.test(ua)
                          ? 'linux'
                          : 'other';
  return { name, engine, major, os };
}

// ------------------------------------------------------------------ features

/**
 * The smallest module that uses a SIMD instruction: one function returning `v128.const 0`.
 * Written for AnyPDF from the WebAssembly binary format; `validate` is false without SIMD.
 */
// prettier-ignore
const SIMD_MODULE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // magic, version 1
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b, // type section: () -> v128
  0x03, 0x02, 0x01, 0x00, // function section: one function of type 0
  0x0a, 0x16, 0x01, 0x14, 0x00, 0xfd, 0x0c, // code section: no locals, v128.const
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x0b, // end
]);

export function featureSupport(env: DiagnosticsEnv | undefined): Record<Feature, boolean | null> {
  const wasm = env?.WebAssembly;
  const nav = env?.navigator;
  return {
    workers: typeof env?.Worker === 'function',
    wasm: typeof wasm === 'object',
    wasmSimd: attempt(
      () => (typeof wasm?.validate === 'function' ? wasm.validate(SIMD_MODULE) : false),
      null,
    ),
    wasmSharedMemory: attempt(() => {
      if (typeof wasm?.Memory !== 'function' || typeof env?.SharedArrayBuffer !== 'function') {
        return false;
      }
      const memory = new wasm.Memory({ initial: 1, maximum: 1, shared: true });
      return memory.buffer instanceof (env.SharedArrayBuffer as typeof SharedArrayBuffer);
    }, false),
    wasmExceptions: typeof wasm?.Tag === 'function',
    sharedArrayBuffer: typeof env?.SharedArrayBuffer === 'function',
    crossOriginIsolated: env?.crossOriginIsolated === true,
    trustedTypes: typeof env?.trustedTypes?.createPolicy === 'function',
    opfs: typeof nav?.storage?.getDirectory === 'function',
    opfsWritable: attempt(
      () =>
        env?.FileSystemFileHandle !== undefined &&
        'createWritable' in env.FileSystemFileHandle.prototype,
      null,
    ),
    indexedDb: env?.indexedDB !== undefined && env.indexedDB !== null,
    cacheStorage: env?.caches !== undefined && env.caches !== null,
    serviceWorker: nav?.serviceWorker !== undefined,
    clipboard: typeof nav?.clipboard?.writeText === 'function',
  };
}

// ------------------------------------------------------------------ storage

async function storageFacts(
  env: DiagnosticsEnv | undefined,
  ms: number,
): Promise<DiagnosticsReport['storage']> {
  const storage = env?.navigator?.storage;

  let opfs: DiagnosticsReport['storage']['opfs'] = 'unsupported';
  if (typeof storage?.getDirectory === 'function') {
    // Only whether the root opens: its entries (random ids, ADR-0004) are never listed.
    const root = await within(
      storage.getDirectory().then(
        () => true,
        () => false,
      ),
      ms,
    );
    opfs = root === true ? 'available' : 'unavailable';
  }

  let persistence: DiagnosticsReport['storage']['persistence'] = 'unsupported';
  if (typeof storage?.persisted === 'function') {
    // persisted() never prompts (requestPersistence() would, in Firefox: memory.md 2026-12-18).
    const persisted = await within(
      storage.persisted().then(
        (p): PersistenceState => (p ? 'granted' : 'denied'),
        () => 'unknown' as const,
      ),
      ms,
    );
    persistence = persisted === TIMEOUT ? 'unknown' : persisted;
  }

  let estimate: StorageEstimate | undefined;
  if (typeof storage?.estimate === 'function') {
    const result = await within(
      storage.estimate().then(
        (e) => e,
        () => undefined,
      ),
      ms,
    );
    estimate = result === TIMEOUT ? undefined : result;
  }
  const snapshot = toSnapshot(estimate);
  return {
    opfs,
    persistence,
    usage: estimate === undefined ? null : safeCount(snapshot.usage),
    quota: snapshot.level === 'unknown' ? null : safeCount(snapshot.quota),
    level: snapshot.level,
  };
}

// ------------------------------------------------------------------ packs

async function packFacts(
  sources: DiagnosticsSources,
  ms: number,
): Promise<DiagnosticsReport['packs']> {
  if (sources.packs === undefined || sources.env?.caches === undefined) {
    return { status: 'unsupported', installed: [] };
  }
  try {
    const list = await within(sources.packs.list(), ms);
    if (list === TIMEOUT) return { status: 'error', installed: [] };
    return {
      status: 'ok',
      installed: list
        .map((p) => ({
          id: safeId(p.id),
          version: safeVersion(p.version),
          bytes: safeCount(p.size),
        }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    };
  } catch {
    return { status: 'error', installed: [] };
  }
}

// ------------------------------------------------------------------ service worker

async function serviceWorkerFacts(
  env: DiagnosticsEnv | undefined,
  ms: number,
): Promise<DiagnosticsReport['serviceWorker']> {
  const container = env?.navigator?.serviceWorker;
  if (container === undefined) {
    return { supported: false, controlled: null, active: null, waiting: null, installing: null };
  }
  const controlled = attempt(() => (container.controller ?? null) !== null, null);
  if (typeof container.getRegistration !== 'function') {
    return { supported: true, controlled, active: null, waiting: null, installing: null };
  }
  const registration = await within(
    container.getRegistration().then(
      (r) => r ?? null,
      () => undefined,
    ),
    ms,
  );
  if (registration === TIMEOUT || registration === undefined) {
    return { supported: true, controlled, active: null, waiting: null, installing: null };
  }
  // Only states: never a script URL or scope.
  return {
    supported: true,
    controlled,
    active: registration?.active == null ? 'none' : oneOf(registration.active.state, SW_STATES),
    waiting: registration === null ? false : registration.waiting !== null,
    installing: registration === null ? false : registration.installing !== null,
  };
}

// ------------------------------------------------------------------ jobs and errors

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(
    sorted.length % 2 === 1
      ? (sorted[mid] ?? 0)
      : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2,
  );
}

export function summariseJobs(
  records: readonly Pick<JobRecord, 'pool' | 'op' | 'outcome' | 'runMs'>[],
): JobSummary[] {
  const groups = new Map<
    string,
    { pool: string; op: string; outcomes: string[]; runs: number[] }
  >();
  for (const r of records) {
    const pool = safeId(r.pool);
    const op = safeOp(r.op);
    const key = `${pool}.${op}`;
    const group = groups.get(key) ?? { pool, op, outcomes: [], runs: [] };
    group.outcomes.push(r.outcome);
    group.runs.push(safeCount(r.runMs) ?? 0);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({
      pool: g.pool,
      op: g.op,
      count: g.outcomes.length,
      failed: g.outcomes.filter((o) => o !== 'ok' && o !== 'aborted').length,
      cancelled: g.outcomes.filter((o) => o === 'aborted').length,
      medianRunMs: median(g.runs),
      maxRunMs: Math.round(Math.max(0, ...g.runs)),
    }))
    .sort((a, b) => (a.pool + a.op < b.pool + b.op ? -1 : 1));
}

export function summariseErrors(
  errors: readonly { source: string; code: string; at: number }[],
): ErrorSummary[] {
  const groups = new Map<string, { source: string; code: string; times: number[] }>();
  for (const e of errors) {
    const source = safeId(e.source);
    const code = safeId(e.code);
    const key = `${source}/${code}`;
    const group = groups.get(key) ?? { source, code, times: [] };
    group.times.push(e.at);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({
      source: g.source,
      code: g.code,
      count: g.times.length,
      first: minuteStamp(Math.min(...g.times)),
      last: minuteStamp(Math.max(...g.times)),
    }))
    .sort((a, b) => b.count - a.count || (a.source + a.code < b.source + b.code ? -1 : 1));
}

function jobFacts(sources: DiagnosticsSources): DiagnosticsReport['jobs'] {
  const scheduler = sources.scheduler;
  const pools = scheduler
    ? scheduler.pools.flatMap((name) =>
        attempt(() => {
          const s = scheduler.stats(name);
          return [
            {
              name: safeId(name),
              workers: safeCount(s.workers) ?? 0,
              busy: safeCount(s.busy) ?? 0,
              queued: safeCount(s.queued) ?? 0,
              spawned: safeCount(s.spawned) ?? 0,
              terminated: safeCount(s.terminated) ?? 0,
            },
          ];
        }, []),
      )
    : [];
  // The log holds the jobs of every page in this tab; without one, this page's scheduler history.
  const records =
    sources.log !== undefined
      ? attempt(() => sources.log?.snapshot().jobs ?? [], [])
      : attempt(() => scheduler?.recentJobs() ?? [], []);
  return { pools, recent: summariseJobs(records) };
}

// ------------------------------------------------------------------ the report

export async function collectDiagnostics(sources: DiagnosticsSources): Promise<DiagnosticsReport> {
  const env = sources.env;
  const ms = sources.timeoutMs ?? 2000;
  const now = (sources.now ?? Date.now)();
  const [storage, packs, serviceWorker] = await Promise.all([
    storageFacts(env, ms).catch((): DiagnosticsReport['storage'] => ({
      opfs: 'unsupported',
      persistence: 'unknown',
      usage: null,
      quota: null,
      level: 'unknown',
    })),
    packFacts(sources, ms),
    serviceWorkerFacts(env, ms).catch((): DiagnosticsReport['serviceWorker'] => ({
      supported: true,
      controlled: null,
      active: null,
      waiting: null,
      installing: null,
    })),
  ]);
  const cores = safeCount(env?.navigator?.hardwareConcurrency);
  return {
    schema: REPORT_SCHEMA,
    collectedAt: minuteStamp(now),
    app: {
      version: safeVersion(sources.build.version),
      commit: safeCommit(sources.build.commit),
      locale: oneOf(sources.locale, sources.supportedLocales),
      engines: Object.entries(sources.build.engines)
        .map(([id, version]) => ({ id: safeId(id), version: safeVersion(version) }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
    },
    browser: {
      ...browserFamily(env),
      cores: cores === null ? null : Math.round(cores),
      installed: attempt(
        () =>
          typeof env?.matchMedia === 'function'
            ? env.matchMedia('(display-mode: standalone)').matches
            : null,
        null,
      ),
    },
    features: featureSupport(env),
    storage,
    packs,
    serviceWorker,
    jobs: jobFacts(sources),
    errors: summariseErrors(attempt(() => sources.log?.snapshot().errors ?? [], [])),
  };
}
