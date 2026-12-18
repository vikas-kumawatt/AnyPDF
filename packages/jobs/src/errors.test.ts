import { ENGINE_ERROR_CODES, EngineError } from '@anypdf/engine-api';
import { describe, expect, it } from 'vitest';
import { abortedError, classifyError, isCancellation } from './errors';

describe('classifyError', () => {
  it('classifies every engine error code', () => {
    for (const code of ENGINE_ERROR_CODES) {
      const failure = classifyError(new EngineError(code, 'x'));
      expect(failure.code).toBe(code);
      expect(failure.kind).toBeTypeOf('string');
      expect(failure.fix).toBeTypeOf('string');
    }
  });

  it.each([
    ['password-required', 'password', 'enter-password', false, false],
    ['wrong-password', 'password', 'retry-password', false, false],
    ['damaged-file', 'input', 'try-repair', false, false],
    ['not-a-pdf', 'input', 'choose-another-file', false, false],
    ['limit-exceeded', 'resources', 'reduce-size', false, false],
    ['out-of-memory', 'resources', 'free-memory', true, true],
    ['engine-crashed', 'crash', 'retry', true, true],
    ['engine-unavailable', 'environment', 'install-pack', true, false],
    ['aborted', 'cancelled', 'none', false, false],
    ['internal', 'bug', 'report', false, false],
  ] as const)('%s → %s / %s', (code, kind, fix, retryable, restartWorker) => {
    expect(classifyError(new EngineError(code, 'x'))).toMatchObject({
      kind,
      fix,
      retryable,
      restartWorker,
    });
  });

  it('maps raw errors through the engine-api safety net', () => {
    expect(classifyError(new Error('boom')).code).toBe('internal');
    expect(classifyError(new DOMException('stop', 'AbortError')).kind).toBe('cancelled');
    expect(classifyError(new RangeError('Array buffer allocation failed')).code).toBe(
      'out-of-memory',
    );
  });

  it('recognises cancellation', () => {
    expect(isCancellation(abortedError('user'))).toBe(true);
    expect(abortedError('user').cause).toBe('user');
    expect(isCancellation(new EngineError('internal', 'x'))).toBe(false);
  });
});
