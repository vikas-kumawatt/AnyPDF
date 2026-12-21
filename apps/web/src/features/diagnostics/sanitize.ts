/**
 * Allowlists for every string that can reach a diagnostics report (P1-23).
 *
 * The report must never carry a file name, a path or file content (architecture §9). Collectors
 * only read sources that hold our own identifiers (engine and pack ids, error codes, pool and
 * operation names), but each value is still checked against a strict shape before it is used: a
 * value that doesn't fit becomes {@link REDACTED}. The shapes are chosen so that no file name can
 * pass: identifiers allow no dot, space, slash or non-ASCII letter, and versions must start with a
 * digit and allow letters only after `-` or `+`.
 */

/** What a value that fails its allowlist turns into. */
export const REDACTED = 'redacted';

/** Lower-case kebab-case: `pdfium`, `dev-test`, `engine-crashed`. No dot, so no file extension. */
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** camelCase operation names (`render`, `getPageInfo`). No dot, no separator. */
const OP = /^[a-z][A-Za-z0-9]*$/;
/** `3.6.0`, `1.0.0-test.1`, `26.8.3.1`, `1.2.3+build.5`. Letters only after `-` or `+`. */
const VERSION = /^\d{1,6}(?:\.\d{1,6}){0,3}(?:[-+][0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/;
/** A git commit, abbreviated or full. */
const COMMIT = /^[0-9a-f]{7,40}$/;
const MAX_LENGTH = 40;

function check(value: unknown, shape: RegExp): string {
  return typeof value === 'string' && value.length <= MAX_LENGTH && shape.test(value)
    ? value
    : REDACTED;
}

/** An engine, pack, pool or error-code id. */
export function safeId(value: unknown): string {
  return check(value, ID);
}

/** A job operation name. */
export function safeOp(value: unknown): string {
  return check(value, OP);
}

export function safeVersion(value: unknown): string {
  return check(value, VERSION);
}

export function safeCommit(value: unknown): string {
  return typeof value === 'string' && value === 'unknown' ? value : check(value, COMMIT);
}

/** One of `allowed`, or {@link REDACTED}. */
export function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | typeof REDACTED {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : REDACTED;
}

/** A finite, non-negative number, or null. */
export function safeCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** An ISO 8601 UTC time, to the minute: `2026-12-21T10:42Z`. Diagnostics need no finer time. */
export function minuteStamp(ms: number): string {
  if (!Number.isFinite(ms)) return REDACTED;
  return `${new Date(Math.floor(ms / 60_000) * 60_000).toISOString().slice(0, 16)}Z`;
}
