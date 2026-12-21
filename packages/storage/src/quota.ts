import { storageManager } from './env';

/**
 * Storage quota for Settings → Storage (PLAT-09, ADR-0004 §3.5).
 *
 * TODO(P1-18): the Settings storage panel renders this. It formats bytes with `Intl.NumberFormat`
 * (unit `byte`/`megabyte`/`gigabyte`) and takes the level's message from i18n; this package has
 * no user-visible strings and no visual values. Until then the e2e harness reads it directly.
 */

export type QuotaLevel = 'ok' | 'low' | 'critical' | 'unknown';

export interface StorageEstimateSnapshot {
  /** Bytes used by this origin (all of OPFS, IndexedDB and Cache Storage). */
  usage: number;
  /** Bytes the browser lets this origin use. 0 when unknown. */
  quota: number;
  /** `quota - usage`, never negative. */
  available: number;
  /** `usage / quota` in [0, 1]; 0 when the quota is unknown. */
  fraction: number;
  level: QuotaLevel;
}

export interface QuotaThresholds {
  /** Low when less than this many bytes are free. Default 1 GiB: a 2 GB input won't fit twice. */
  lowBytes: number;
  /** Critical when less than this many bytes are free. Default 200 MiB. */
  criticalBytes: number;
  /** Low when at least this fraction is used, even with plenty of bytes free. Default 0.8. */
  lowFraction: number;
  /** Critical when at least this fraction is used. Default 0.95. */
  criticalFraction: number;
}

/** Defaults are a first guess (Inferred), to tune once real users report storage pressure. */
export const DEFAULT_QUOTA_THRESHOLDS: QuotaThresholds = {
  lowBytes: 1024 ** 3,
  criticalBytes: 200 * 1024 ** 2,
  lowFraction: 0.8,
  criticalFraction: 0.95,
};

export function toSnapshot(
  estimate: StorageEstimate | undefined,
  thresholds: QuotaThresholds = DEFAULT_QUOTA_THRESHOLDS,
): StorageEstimateSnapshot {
  const usage = estimate?.usage ?? 0;
  const quota = estimate?.quota ?? 0;
  if (!(quota > 0)) return { usage, quota: 0, available: 0, fraction: 0, level: 'unknown' };
  const available = Math.max(0, quota - usage);
  const fraction = Math.min(1, usage / quota);
  const level: QuotaLevel =
    available < thresholds.criticalBytes || fraction >= thresholds.criticalFraction
      ? 'critical'
      : available < thresholds.lowBytes || fraction >= thresholds.lowFraction
        ? 'low'
        : 'ok';
  return { usage, quota, available, fraction, level };
}

/** Current estimate. Browsers round and pad these figures, so treat them as approximate. */
export async function getStorageEstimate(
  thresholds?: QuotaThresholds,
): Promise<StorageEstimateSnapshot> {
  const storage = storageManager();
  if (typeof storage?.estimate !== 'function') return toSnapshot(undefined, thresholds);
  try {
    return toSnapshot(await storage.estimate(), thresholds);
  } catch {
    return toSnapshot(undefined, thresholds);
  }
}

/**
 * Whether `bytes` more are likely to fit, keeping the critical margin free. When the quota is
 * unknown it answers true and lets the write fail with `quota-exceeded` instead.
 */
export function hasRoomFor(
  snapshot: StorageEstimateSnapshot,
  bytes: number,
  thresholds: QuotaThresholds = DEFAULT_QUOTA_THRESHOLDS,
): boolean {
  if (snapshot.level === 'unknown') return true;
  return snapshot.available - bytes >= thresholds.criticalBytes;
}

export interface StorageEstimateStore {
  /**
   * Shape of React's `useSyncExternalStore(subscribe, getSnapshot)`. Function properties, not
   * methods, because they are passed around unbound.
   */
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => StorageEstimateSnapshot;
  /** Re-reads the estimate now, e.g. after a write or a clean-up. */
  readonly refresh: () => Promise<StorageEstimateSnapshot>;
}

/**
 * A subscribable estimate for the quota display. No React dependency: a component uses
 * `useSyncExternalStore(store.subscribe, store.getSnapshot)`. Re-reads while anyone is subscribed.
 */
export function createStorageEstimateStore(
  options: { intervalMs?: number; thresholds?: QuotaThresholds } = {},
): StorageEstimateStore {
  const intervalMs = options.intervalMs ?? 30_000;
  let snapshot = toSnapshot(undefined, options.thresholds);
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | undefined;

  const refresh = async (): Promise<StorageEstimateSnapshot> => {
    const next = await getStorageEstimate(options.thresholds);
    const changed =
      next.usage !== snapshot.usage ||
      next.quota !== snapshot.quota ||
      next.level !== snapshot.level;
    if (changed) {
      snapshot = next;
      for (const listener of listeners) listener();
    }
    return snapshot;
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        void refresh();
        timer = setInterval(() => void refresh(), intervalMs);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timer !== undefined) {
          clearInterval(timer);
          timer = undefined;
        }
      };
    },
    getSnapshot: () => snapshot,
    refresh,
  };
}
