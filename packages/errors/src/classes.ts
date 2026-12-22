/**
 * Every error class AnyPDF can show, and what each one maps to (PRD R-C11, design.md §6).
 *
 * An error class is `<source>/<code>`: the engine codes of `@anypdf/engine-api`, the storage and
 * pack codes of `@anypdf/storage`, and a few of AnyPDF's own (offline pack download, unsupported
 * browser, failed repair, anything unrecognised). `RULES` is a `Record` over all of them, so a new
 * code that isn't mapped is a type error, and `errors.test.ts` fails if any class lacks copy.
 */
import { ENGINE_ERROR_CODES, type EngineErrorCode } from '@anypdf/engine-api';
import type { MessageKey } from '@anypdf/i18n';

/**
 * `StorageErrorCode` from `@anypdf/storage` (`src/errors.ts`). Listed here so this package needs no
 * runtime import of storage (it pulls Dexie); `errors.test.ts` checks the lists are equal.
 */
export const STORAGE_ERROR_CODES = [
  'unsupported',
  'not-found',
  'quota-exceeded',
  'busy',
  'unknown',
] as const;
export type StorageErrorCode = (typeof STORAGE_ERROR_CODES)[number];

/** `PackErrorCode` from `@anypdf/storage/packs` (`src/packs/errors.ts`), checked the same way. */
export const PACK_ERROR_CODES = [
  'invalid-manifest',
  'network',
  'cross-origin',
  'integrity',
  'aborted',
  'quota-exceeded',
  'not-installed',
  'unsupported',
] as const;
export type PackErrorCode = (typeof PACK_ERROR_CODES)[number];

/** AnyPDF's own classes, raised by this package or chosen by `describeError`. */
export const APP_ERROR_CLASSES = [
  /** A pack `network` failure while the browser reports it is offline. */
  'pack/offline',
  /** A feature AnyPDF needs is missing ({@link BrowserSupportError}). */
  'browser/unsupported',
  /** "Repair a copy" ran and the file still couldn't be opened ({@link RepairFailedError}). */
  'repair/failed',
  /** A file was dropped, pasted, shared or opened that AnyPDF can't take ({@link UnsupportedFileError}). */
  'intake/unsupported-type',
  /** Anything that isn't one of the typed errors above. Treated as a bug. */
  'unknown',
] as const;

export type ErrorClass =
  | `engine/${EngineErrorCode}`
  | `storage/${StorageErrorCode}`
  | `pack/${PackErrorCode}`
  | (typeof APP_ERROR_CLASSES)[number];

/** Every error class, in a stable order. */
export const ERROR_CLASSES: readonly ErrorClass[] = [
  ...ENGINE_ERROR_CODES.map((c) => `engine/${c}` as const),
  ...STORAGE_ERROR_CODES.map((c) => `storage/${c}` as const),
  ...PACK_ERROR_CODES.map((c) => `pack/${c}` as const),
  ...APP_ERROR_CLASSES,
];

/**
 * What the UI may offer next to an error. The first action of a class is its main suggested fix.
 * The consumer (tool framework, viewer, pack dialog) decides how to carry each one out, and leaves
 * out any it can't offer (`ErrorPanel`'s `supportedActions`).
 */
export const ERROR_ACTIONS = [
  /** Run the same job again. */
  'retry',
  /** Run `StructureOps.repair` on a copy and reopen it: `repairAndReopen` (README, "Repair flow"). */
  'try-repair',
  /** Ask for the document's password and open it again with it. */
  'enter-password',
  /** The password was wrong: ask again. */
  'retry-password',
  /** Go back to the file picker. */
  'choose-another-file',
  /** Show the tool's settings (lower DPI or scale, fewer pages). */
  'change-options',
  /** Show stored files and how much space they use, so the person can remove some. */
  'free-space',
  /** Open the pack consent dialog (PackConsentDialog). Never downloads without that consent. */
  'install-pack',
  /** Reload the page. */
  'reload',
  /** Offer to copy a report with `diagnostics` only: never a file name or file contents. */
  'report',
] as const;
export type ErrorAction = (typeof ERROR_ACTIONS)[number];

/** Copy ids: one per message set in `errors.copy.*` of the English catalogue. Classes may share one. */
export type CopyId =
  | 'notAPdf'
  | 'damaged'
  | 'passwordRequired'
  | 'wrongPassword'
  | 'unsupportedFeature'
  | 'outOfMemory'
  | 'limitExceeded'
  | 'cancelled'
  | 'bug'
  | 'engineUnavailable'
  | 'engineCrashed'
  | 'storageUnsupported'
  | 'notFound'
  | 'quota'
  | 'busy'
  | 'storageUnknown'
  | 'packManifest'
  | 'packNetwork'
  | 'packOffline'
  | 'packCrossOrigin'
  | 'packIntegrity'
  | 'packNotInstalled'
  | 'packUnsupported'
  | 'browserUnsupported'
  | 'repairFailed'
  | 'unsupportedType';

export interface ErrorRule {
  readonly copy: CopyId;
  /** Actions to offer, main suggested fix first. Empty only for silent classes. */
  readonly actions: readonly ErrorAction[];
  /** A cancellation: the UI shows nothing (the person asked for it). */
  readonly silent?: true;
  /** A fault in AnyPDF rather than in the file, the device or the network. */
  readonly bug?: true;
}

const BUG: ErrorRule = { copy: 'bug', actions: ['report', 'reload'], bug: true };
const QUOTA: ErrorRule = { copy: 'quota', actions: ['free-space', 'retry'] };
const CANCELLED: ErrorRule = { copy: 'cancelled', actions: [], silent: true };

export const RULES: Readonly<Record<ErrorClass, ErrorRule>> = {
  // Engine codes. The first action matches `classifyError(...).fix` in @anypdf/jobs (tested).
  'engine/not-a-pdf': { copy: 'notAPdf', actions: ['choose-another-file'] },
  'engine/damaged-file': { copy: 'damaged', actions: ['try-repair', 'choose-another-file'] },
  // "Choose another file" too: the person may not have the password (P1-21).
  'engine/password-required': {
    copy: 'passwordRequired',
    actions: ['enter-password', 'choose-another-file'],
  },
  'engine/wrong-password': {
    copy: 'wrongPassword',
    actions: ['retry-password', 'choose-another-file'],
  },
  'engine/unsupported-feature': { copy: 'unsupportedFeature', actions: ['choose-another-file'] },
  'engine/out-of-memory': { copy: 'outOfMemory', actions: ['retry', 'change-options'] },
  'engine/limit-exceeded': { copy: 'limitExceeded', actions: ['change-options'] },
  'engine/aborted': CANCELLED,
  'engine/invalid-argument': BUG,
  'engine/invalid-handle': BUG,
  'engine/engine-unavailable': { copy: 'engineUnavailable', actions: ['install-pack', 'retry'] },
  'engine/engine-crashed': { copy: 'engineCrashed', actions: ['retry', 'try-repair'] },
  'engine/internal': BUG,
  // Storage (OPFS, IndexedDB).
  'storage/unsupported': { copy: 'storageUnsupported', actions: [] },
  'storage/not-found': { copy: 'notFound', actions: ['choose-another-file'] },
  'storage/quota-exceeded': QUOTA,
  'storage/busy': { copy: 'busy', actions: ['retry'] },
  'storage/unknown': { copy: 'storageUnknown', actions: ['retry', 'reload'] },
  // Packs (download, check, install).
  'pack/invalid-manifest': { copy: 'packManifest', actions: ['retry', 'report'], bug: true },
  'pack/network': { copy: 'packNetwork', actions: ['retry'] },
  'pack/cross-origin': { copy: 'packCrossOrigin', actions: ['report'], bug: true },
  'pack/integrity': { copy: 'packIntegrity', actions: ['retry'] },
  'pack/aborted': CANCELLED,
  'pack/quota-exceeded': QUOTA,
  'pack/not-installed': { copy: 'packNotInstalled', actions: ['install-pack'] },
  'pack/unsupported': { copy: 'packUnsupported', actions: [] },
  // AnyPDF's own.
  'pack/offline': { copy: 'packOffline', actions: ['retry'] },
  'browser/unsupported': { copy: 'browserUnsupported', actions: [] },
  'repair/failed': { copy: 'repairFailed', actions: ['choose-another-file'] },
  'intake/unsupported-type': { copy: 'unsupportedType', actions: ['choose-another-file'] },
  unknown: BUG,
};

/** The three messages of a copy id: what happened (title), why, what you can do (fix). */
export function copyKeys(copy: CopyId): {
  readonly title: MessageKey;
  readonly why: MessageKey;
  readonly fix: MessageKey;
} {
  return {
    title: `errors.copy.${copy}.title`,
    why: `errors.copy.${copy}.why`,
    fix: `errors.copy.${copy}.fix`,
  };
}

/** The button label of each action. */
export const ACTION_LABELS: Readonly<Record<ErrorAction, MessageKey>> = {
  retry: 'errors.action.retry',
  'try-repair': 'errors.action.tryRepair',
  'enter-password': 'errors.action.enterPassword',
  'retry-password': 'errors.action.retryPassword',
  'choose-another-file': 'errors.action.chooseAnotherFile',
  'change-options': 'errors.action.changeOptions',
  'free-space': 'errors.action.freeSpace',
  'install-pack': 'errors.action.installPack',
  reload: 'errors.action.reload',
  report: 'errors.action.report',
};
