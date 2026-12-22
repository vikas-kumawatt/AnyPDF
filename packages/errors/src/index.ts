/**
 * @anypdf/errors: what every error means for the person (PRD R-C11, P1-20).
 *
 * - `describeError(error)` → `ErrorDescription`: message keys for what happened, why and what to
 *   do, the actions to offer (main fix first), whether to stay silent (cancellation) and whether it
 *   is a bug. Render it with `ErrorPanel` from `@anypdf/ui` (`error` prop).
 * - `repairAndReopen`: the `try-repair` flow for damaged files.
 * - `BrowserSupportError`, `RepairFailedError`, `UnsupportedFileError`: AnyPDF's own error classes.
 *
 * The copy lives in the `errors` i18n namespace: islands pass `islandMessages(locale, ['ui',
 * 'errors'])`. This API is meant to stay stable for the tool framework (P1-13) and viewer (P1-17).
 */
export {
  ACTION_LABELS,
  APP_ERROR_CLASSES,
  ERROR_ACTIONS,
  ERROR_CLASSES,
  PACK_ERROR_CODES,
  STORAGE_ERROR_CODES,
  type ErrorAction,
  type ErrorClass,
  type PackErrorCode,
  type StorageErrorCode,
} from './classes';
export {
  BrowserSupportError,
  RepairFailedError,
  UnsupportedFileError,
  classOf,
  describeClass,
  describeError,
  type DescribeContext,
  type ErrorDescription,
  type ErrorDiagnostics,
} from './describe';
export {
  offersRepair,
  repairAndReopen,
  type RepairFlowEngines,
  type RepairFlowOptions,
  type RepairedDocument,
} from './repair';
