import { ENGINE_ERROR_CODES, EngineError } from '@anypdf/engine-api';
import { ERROR_CLASSES, classOf } from '@anypdf/errors';
import { StorageError } from '@anypdf/storage';
import { PackError, type PackErrorCode } from '@anypdf/storage/packs';
import { describe, expect, it } from 'vitest';
import { KNOWN_CODES, errorCodeOf } from './log.ts';

/**
 * The diagnostics log (P1-23) records `{ source, code }`; `@anypdf/errors` (P1-20) names the same
 * errors `<source>/<code>`. Keep the two in step, so a logged code reads as the class the person saw.
 */
describe('diagnostics codes and error classes', () => {
  // Classes that exist only in the UI: derived from another code, or not raised by a package.
  const UI_ONLY = new Set([
    'pack/offline',
    'browser/unsupported',
    'repair/failed',
    'intake/unsupported-type',
    'unknown',
  ]);

  it('has a logged code for every class from the engines, storage and packs', () => {
    for (const errorClass of ERROR_CLASSES) {
      if (UI_ONLY.has(errorClass)) continue;
      const [source, code] = errorClass.split('/') as [keyof typeof KNOWN_CODES, string];
      expect(KNOWN_CODES[source], errorClass).toContain(code);
    }
  });

  it('has an error class for every logged engine, storage and pack code', () => {
    for (const source of ['engine', 'storage', 'pack'] as const)
      for (const code of KNOWN_CODES[source])
        expect(ERROR_CLASSES as readonly string[]).toContain(`${source}/${code}`);
  });

  it('logs the same source and code as the class describeError uses', () => {
    const errors = [
      ...ENGINE_ERROR_CODES.map((c) => new EngineError(c, 'x')),
      ...KNOWN_CODES.storage.map((c) => new StorageError(c as StorageError['code'], 'x')),
      ...KNOWN_CODES.pack.map((c) => new PackError(c as PackErrorCode, 'x')),
    ];
    for (const error of errors) {
      const { source, code } = errorCodeOf(error);
      expect(`${source}/${code}`).toBe(classOf(error, { online: true }));
    }
  });
});
