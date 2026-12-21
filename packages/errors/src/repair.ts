/**
 * The "Repair a copy" flow (`try-repair`), for files the loader (PDFium) rejects with
 * `damaged-file`. Engine-agnostic: the caller passes the two calls, directly or through the job
 * scheduler, so the tool framework (P1-13) and the viewer (P1-17) share one contract.
 *
 * 1. `open(source)` rejects with `damaged-file`; `describeError` offers `try-repair` first.
 *    Offer it only when a structure engine with `capabilities.repair` can be loaded (else pass
 *    `supportedActions` without it to `ErrorPanel`).
 * 2. The person presses "Repair a copy". It is never automatic: it rewrites the file, and the qpdf
 *    engine may need a pack download first (`engine-unavailable` → consent dialog).
 * 3. `repairAndReopen(source, { open, repair })`: repair the bytes, then open the repaired copy.
 *    The original is never changed; the repaired copy replaces it in the working set only.
 * 4. Success: show `errors.repair.done` (an info status, not an error) and keep `copy.bytes` as the
 *    file's new contents. Failure: describe the error as usual; a copy that still can't be opened
 *    is `repair/failed`.
 */
import type { OpenOptions, PdfSource, RepairResult, StructureOptions } from '@anypdf/engine-api';
import type { ErrorDescription } from './describe';
import { RepairFailedError } from './describe';

export interface RepairFlowEngines<H> {
  /** `Loader.open` of the product loader (PDFium, ADR-0002). */
  readonly open: (source: PdfSource, options?: OpenOptions) => Promise<H>;
  /** `StructureOps.repair` (qpdf, P1-12). */
  readonly repair: (source: PdfSource, options?: StructureOptions) => Promise<RepairResult>;
}

export interface RepairFlowOptions {
  readonly signal?: AbortSignal;
  /** The document's password, if the person already gave one. Passed to both calls. */
  readonly password?: string;
  /**
   * Called with the repaired copy before it is opened. Keep `copy.bytes` from here if the reopen
   * may need a password: a `password-required` from the reopen is passed through unchanged, and the
   * password prompt then opens these bytes, not the original.
   */
  readonly onRepaired?: (copy: RepairResult) => void;
}

export interface RepairedDocument<H> {
  /** The handle `open` returned for the repaired copy. */
  readonly handle: H;
  /** The repaired bytes and what the repair engine reported (`issues` are for logs only). */
  readonly copy: RepairResult;
}

/** True if the description offers "Repair a copy". */
export function offersRepair(description: ErrorDescription): boolean {
  return description.actions.includes('try-repair');
}

/**
 * Repairs `source` and opens the repaired copy.
 *
 * Rejects with {@link RepairFailedError} (`repair/failed`) when the repair engine can't rebuild
 * the file (`damaged-file`) or the loader still can't open the result (`damaged-file`,
 * `not-a-pdf`). Every other error is passed through unchanged, so `describeError` maps it as
 * usual: `not-a-pdf` from the repair engine, `aborted`, `out-of-memory`, `engine-unavailable`
 * (qpdf not installed), `password-required` and `wrong-password`.
 */
export async function repairAndReopen<H>(
  source: PdfSource,
  engines: RepairFlowEngines<H>,
  options: RepairFlowOptions = {},
): Promise<RepairedDocument<H>> {
  const opts = {
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.password === undefined ? {} : { password: options.password }),
  };
  let copy: RepairResult;
  try {
    copy = await engines.repair(source, opts);
  } catch (error) {
    if (engineCode(error) === 'damaged-file')
      throw new RepairFailedError('The repair engine could not rebuild the file.', {
        cause: error,
      });
    throw error;
  }
  options.onRepaired?.(copy);
  try {
    const handle = await engines.open(copy.bytes, opts);
    return { handle, copy };
  } catch (error) {
    const code = engineCode(error);
    if (code === 'damaged-file' || code === 'not-a-pdf')
      throw new RepairFailedError('The repaired copy still could not be opened.', {
        cause: error,
      });
    throw error;
  }
}

/** The code of an EngineError or of its structured-clone copy from a worker. */
function engineCode(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return undefined;
  if (!('name' in error) || error.name !== 'EngineError' || !('code' in error)) return undefined;
  return error.code;
}
