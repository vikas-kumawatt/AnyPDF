import { ENGINE_ERROR_CODES, EngineError } from '@anypdf/engine-api';
import { classifyError, type SuggestedFix } from '@anypdf/jobs';
import { StorageError, openStorage, type StorageErrorCode as StorageCode } from '@anypdf/storage';
import { PackError, type PackErrorCode as PackCode } from '@anypdf/storage/packs';
import { describe, expect, it } from 'vitest';
import english from '../../i18n/locales/en/errors.json' with { type: 'json' };
import {
  ACTION_LABELS,
  APP_ERROR_CLASSES,
  ERROR_ACTIONS,
  ERROR_CLASSES,
  PACK_ERROR_CODES,
  RULES,
  STORAGE_ERROR_CODES,
  type ErrorAction,
  type PackErrorCode,
  type StorageErrorCode,
} from './classes';
import {
  BrowserSupportError,
  RepairFailedError,
  UnsupportedFileError,
  classOf,
  describeClass,
  describeError,
} from './describe';

// The local code lists must equal the storage package's types, both ways.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const codesMatch: [Equal<StorageErrorCode, StorageCode>, Equal<PackErrorCode, PackCode>] = [
  true,
  true,
];

type Tree = { readonly [key: string]: string | Tree };
function flatten(tree: Tree, prefix: string): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === 'string'
      ? [[`${prefix}.${k}`, v] as [string, string]]
      : flatten(v, `${prefix}.${k}`),
  );
}
const messages = new Map(flatten(english, 'errors'));

function message(key: string): string {
  const text = messages.get(key);
  if (text === undefined) throw new Error(`No English message for ${key}`);
  return text;
}

describe('every error class has copy and a suggested fix (P1-20 acceptance)', () => {
  it('lists each class once, and every class has a rule', () => {
    expect(codesMatch).toEqual([true, true]);
    expect(new Set(ERROR_CLASSES).size).toBe(ERROR_CLASSES.length);
    expect([...ERROR_CLASSES].sort()).toEqual(Object.keys(RULES).sort());
    expect(ERROR_CLASSES).toHaveLength(
      ENGINE_ERROR_CODES.length +
        STORAGE_ERROR_CODES.length +
        PACK_ERROR_CODES.length +
        APP_ERROR_CLASSES.length,
    );
  });

  it.each(ERROR_CLASSES)('%s: title, why and fix exist in English and are plain text', (cls) => {
    const d = describeClass(cls);
    for (const key of [d.title, d.why, d.fix]) {
      const text = message(key);
      expect(text.trim().length, key).toBeGreaterThan(0);
      // No ICU arguments at all: nothing from the file (name, contents) can reach the copy.
      expect(text, key).not.toMatch(/[{}]/);
      // design.md §2.5: ErrorPanel adds "Error:" itself.
      expect(text, key).not.toMatch(/^error\b/i);
      // Never blame the person.
      expect(text, key).not.toMatch(
        /\b(invalid|illegal|your fault|you (did|made|broke|entered)|wrong file)\b/i,
      );
    }
    expect(message(d.title)).not.toMatch(/\.$/);
    expect(message(d.fix)).toMatch(/\.$/);
  });

  it.each(ERROR_CLASSES)('%s: offers a fix unless silent or nothing can be done', (cls) => {
    const d = describeClass(cls);
    if (d.silent) {
      expect(d.actions).toEqual([]);
      return;
    }
    // Classes with no action still say what to do in `fix` (checked above); list them on purpose.
    if (d.actions.length === 0)
      expect(['storage/unsupported', 'pack/unsupported', 'browser/unsupported']).toContain(cls);
    if (d.bug) expect(d.actions).toContain('report');
    expect(new Set(d.actions).size).toBe(d.actions.length);
  });

  it('has a label for every action, and every copy set in the catalogue is used', () => {
    for (const action of ERROR_ACTIONS)
      expect(message(ACTION_LABELS[action]).length).toBeGreaterThan(0);
    const used = new Set(ERROR_CLASSES.map((c) => RULES[c].copy));
    const inCatalogue = Object.keys(english.copy);
    expect([...used].sort()).toEqual([...inCatalogue].sort());
  });

  it('agrees with the job classifier on the main fix of every engine code', () => {
    const FIX_TO_ACTION: Record<SuggestedFix, ErrorAction | undefined> = {
      none: undefined,
      'enter-password': 'enter-password',
      'retry-password': 'retry-password',
      'try-repair': 'try-repair',
      'choose-another-file': 'choose-another-file',
      'reduce-size': 'change-options',
      'free-memory': 'retry',
      'install-pack': 'install-pack',
      retry: 'retry',
      report: 'report',
    };
    for (const code of ENGINE_ERROR_CODES) {
      const failure = classifyError(new EngineError(code, 'test'));
      const d = describeError(failure.error);
      expect(d.errorClass).toBe(`engine/${code}`);
      expect(d.actions[0], code).toBe(FIX_TO_ACTION[failure.fix]);
      expect(d.silent, code).toBe(failure.kind === 'cancelled');
      expect(d.bug, code).toBe(failure.kind === 'bug');
    }
  });
});

describe('describeError', () => {
  it('maps engine errors and their structured-clone copies from workers', () => {
    const error = new EngineError('damaged-file', 'xref broken', { engineId: 'pdfium' });
    expect(describeError(error).errorClass).toBe('engine/damaged-file');
    const copy = structuredClone(error.toJSON());
    expect(describeError(copy)).toEqual(describeError(error));
    expect(describeError(error).diagnostics).toEqual({
      errorClass: 'engine/damaged-file',
      engineId: 'pdfium',
    });
  });

  it('maps every storage and pack code', () => {
    for (const code of STORAGE_ERROR_CODES)
      expect(classOf(new StorageError(code, 'x'))).toBe(`storage/${code}`);
    for (const code of PACK_ERROR_CODES)
      expect(classOf(new PackError(code, 'x'), { online: true })).toBe(`pack/${code}`);
  });

  it('says "offline" for a pack network failure while offline', () => {
    expect(classOf(new PackError('network', 'x'), { online: false })).toBe('pack/offline');
    expect(classOf(new PackError('integrity', 'x'), { online: false })).toBe('pack/integrity');
  });

  it('maps its own classes, DOM aborts and quota errors', () => {
    expect(classOf(new BrowserSupportError('WebAssembly'))).toBe('browser/unsupported');
    expect(classOf(new RepairFailedError('x'))).toBe('repair/failed');
    expect(classOf(new UnsupportedFileError(2))).toBe('intake/unsupported-type');
    expect(classOf({ name: 'UnsupportedFileError', count: 1 })).toBe('intake/unsupported-type');
    expect(describeError(new UnsupportedFileError(1)).actions).toEqual(['choose-another-file']);
    expect(classOf(new DOMException('stop', 'AbortError'))).toBe('engine/aborted');
    expect(describeError(new DOMException('stop', 'AbortError')).silent).toBe(true);
    expect(classOf(new DOMException('full', 'QuotaExceededError'))).toBe('storage/quota-exceeded');
  });

  it('maps what openStorage() raises unwrapped: IndexedDB (Dexie) failures', async () => {
    // OPFS falls back to memory (P1-06), IndexedDB doesn't: with none (as in Node), Dexie rejects.
    expect(typeof indexedDB).toBe('undefined');
    const error: unknown = await openStorage().catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'MissingAPIError' });
    expect(classOf(error)).toBe('browser/unsupported');
    // Dexie's other open failures, as their structured-clone copies.
    expect(classOf({ name: 'OpenFailedError' })).toBe('storage/unknown');
    expect(classOf({ name: 'DatabaseClosedError' })).toBe('storage/unknown');
    expect(describeError({ name: 'DatabaseClosedError' }).bug).toBe(false);
  });

  it('treats anything else as a bug, and unknown codes too', () => {
    for (const value of [
      new Error('boom'),
      'boom',
      undefined,
      null,
      42,
      { name: 'EngineError', code: 'nope' },
    ]) {
      const d = describeError(value);
      expect(d.errorClass).toBe('unknown');
      expect(d.bug).toBe(true);
    }
  });

  it('never carries the error message, details or an odd engine id', () => {
    const secret = 'Quarterly results – confidential.pdf';
    const error = new EngineError('internal', `failed on ${secret}`, {
      engineId: secret,
      details: { file: secret },
    });
    expect(JSON.stringify(describeError(error))).not.toContain('Quarterly');
    expect(describeError(error).diagnostics).toEqual({ errorClass: 'engine/internal' });
  });
});
