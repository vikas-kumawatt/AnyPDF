import { expect } from 'vitest';
import { EngineError, type EngineErrorCode } from '../errors';

/** Asserts that `promise` rejects with an EngineError of the given code (and nothing else). */
export async function expectEngineError(
  promise: Promise<unknown>,
  code: EngineErrorCode | readonly EngineErrorCode[],
): Promise<EngineError> {
  const codes: readonly EngineErrorCode[] = typeof code === 'string' ? [code] : code;
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught, 'expected a rejection').toBeInstanceOf(EngineError);
  const error = caught as EngineError;
  expect(codes, `unexpected code "${error.code}": ${error.message}`).toContain(error.code);
  return error;
}

/** An AbortSignal that is already aborted. */
export function abortedSignal(): AbortSignal {
  const controller = new AbortController();
  controller.abort();
  return controller.signal;
}

/** Collapses whitespace so engines that differ only in spacing compare equal. */
export function normaliseText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Character error rate: Levenshtein distance / reference length, on code points. */
export function characterErrorRate(reference: string, hypothesis: string): number {
  const a = codePoints(reference);
  const b = codePoints(hypothesis);
  if (a.length === 0) return b.length === 0 ? 0 : 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution));
    }
    previous = current;
  }
  return (previous[b.length] ?? 0) / a.length;
}

/** True if any C0 control character other than tab and newline is present. */
export function hasForbiddenControls(text: string): boolean {
  // eslint-disable-next-line no-control-regex -- detecting control characters is the point
  return /[\u0000-\u0008\u000b-\u001f]/.test(text);
}

/** Splits text into Unicode code points (the unit of TextRun.chars), not graphemes or UTF-16 units. */
export function codePoints(text: string): string[] {
  return Array.from(text);
}
