/**
 * Maps exceptions thrown by @cantoo/pdf-lib to EngineError codes (P1-11).
 *
 * pdf-lib throws plain `Error`s for its security handler, so a few cases are recognised by
 * message. The messages were checked against @cantoo/pdf-lib 2.11.1 (`src/core/crypto.ts`,
 * `src/api/errors.ts`); a version bump must re-run `src/engine.test.ts`.
 */
import { EngineError, toEngineError, type EngineErrorCode } from '@anypdf/engine-api';
import { EncryptedPDFError, MissingPDFHeaderError } from '@cantoo/pdf-lib';

export const ENGINE_ID = 'pdflib';

export function engineError(code: EngineErrorCode, message: string, cause?: unknown): EngineError {
  return new EngineError(code, message, {
    engineId: ENGINE_ID,
    ...(cause === undefined ? {} : { cause }),
  });
}

/** Converts an exception raised while parsing or decrypting an input. */
export function loadError(error: unknown): EngineError {
  if (error instanceof EngineError) return error;
  if (error instanceof MissingPDFHeaderError) {
    return engineError('not-a-pdf', 'No PDF header found.', error);
  }
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof EncryptedPDFError || message === 'NEEDS PASSWORD') {
    return engineError('password-required', 'The document is encrypted.', error);
  }
  if (message === 'Password incorrect') {
    return engineError('wrong-password', 'The password is not the user or owner password.', error);
  }
  if (
    /unknown encryption method|unsupported encryption algorithm|invalid crypt filter|unknown crypto method/i.test(
      message,
    )
  ) {
    return engineError('unsupported-feature', 'Unsupported security handler.', error);
  }
  const generic = toEngineError(error, ENGINE_ID);
  if (generic.code === 'aborted' || generic.code === 'out-of-memory') return generic;
  // pdf-lib reports damage as parser errors, TypeErrors on missing objects, or stack overflow on
  // cyclic page trees (P1-11 probe of bench/corpus/files/damaged).
  return engineError('damaged-file', message, error);
}
