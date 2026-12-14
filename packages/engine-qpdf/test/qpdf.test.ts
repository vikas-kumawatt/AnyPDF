// qpdf-specific behaviour on the real WASM build and the synthetic benchmark corpus (P0-07).
// Expected outcomes are what qpdf 12.4.3 does today (P0-03 §4, checked again for P1-12).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isEngineError, type EngineAdapter, type EngineErrorCode } from '@anypdf/engine-api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createQpdfEngine } from '../src';
import { runQpdf } from '../src/runtime';
import { QPDF_AVAILABLE, loadQpdfRuntime } from './runtime';

const CORPUS = new URL('../../../bench/corpus/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', CORPUS), 'utf8')) as {
  entries: { id: string; file: string; sha256: string; expect?: Record<string, unknown> }[];
};

/** A corpus file by manifest id, checked against its recorded sha256. */
function corpus(id: string): Uint8Array {
  const entry = manifest.entries.find((e) => e.id === id);
  if (entry === undefined) throw new Error(`corpus entry missing: ${id}`);
  const bytes = new Uint8Array(readFileSync(new URL(`files/${entry.file}`, CORPUS)));
  expect(createHash('sha256').update(bytes).digest('hex'), `${entry.file} changed`).toBe(
    entry.sha256,
  );
  return bytes;
}

/** What qpdf reports about a file's encryption (the `encrypt` key of its JSON). */
async function encryption(bytes: Uint8Array, password = ''): Promise<Record<string, unknown>> {
  const r = await runQpdf(await loadQpdfRuntime(), {
    args: [
      '--json=2',
      '--json-key=encrypt',
      ...(password ? [`--password=${password}`] : []),
      '/f.pdf',
    ],
    files: { '/f.pdf': bytes },
  });
  expect(r.exitCode).toBe(0);
  return (JSON.parse(r.stdout) as { encrypt: Record<string, unknown> }).encrypt;
}

describe.runIf(QPDF_AVAILABLE)('qpdf adapter on the WASM build', () => {
  let engine: EngineAdapter;
  const role = <K extends 'loader' | 'structure'>(key: K) => {
    const implementation = engine.roles[key];
    if (implementation === undefined) throw new Error(`missing role ${key}`);
    return implementation;
  };
  const structure = () => role('structure');
  const loader = () => role('loader');
  const pages = async (bytes: Uint8Array, password?: string) => {
    const handle = await loader().open(bytes, password === undefined ? {} : { password });
    await loader().close(handle);
    return handle;
  };
  const code = (promise: Promise<unknown>): Promise<EngineErrorCode | 'resolved'> =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (isEngineError(e) ? e.code : 'internal'),
    );

  beforeAll(async () => {
    engine = await createQpdfEngine({ load: loadQpdfRuntime });
  });
  afterAll(() => engine.dispose());

  it('reports qpdf 12.4.3', async () => {
    const r = await runQpdf(await loadQpdfRuntime(), { args: ['--version'], files: {} });
    expect(r.stdout).toContain('version 12.4.3');
    expect(engine.info.version).toContain('12.4.3');
  });

  describe('AES-256', () => {
    const report = () => corpus('text-report-en-1p');

    it('round trips with Unicode passwords: R6/AESv3, opens with either password, decrypts with either', async () => {
      const user = 'pässwörd-测试-٣';
      const owner = 'owner-pässwörd';
      const encrypted = await structure().encrypt(report(), {
        algorithm: 'aes-256',
        userPassword: user,
        ownerPassword: owner,
      });
      expect(await encryption(encrypted, user)).toMatchObject({
        encrypted: true,
        parameters: { R: 6, V: 5, bits: 256, method: 'AESv3' },
      });
      expect(await code(loader().open(encrypted))).toBe('password-required');
      expect(await code(loader().open(encrypted, { password: 'pässwörd' }))).toBe('wrong-password');
      for (const password of [user, owner]) {
        expect(await pages(encrypted, password)).toMatchObject({ pageCount: 1, encrypted: true });
        const plain = await structure().decrypt(encrypted, password);
        expect(await pages(plain)).toMatchObject({ pageCount: 1, encrypted: false });
      }
    });

    it('keeps permissions, and an empty user password opens without a prompt', async () => {
      const encrypted = await structure().encrypt(report(), {
        algorithm: 'aes-256',
        userPassword: '',
        ownerPassword: 'owner',
        permissions: { print: false, copy: false, modify: false, annotate: true },
      });
      expect(await pages(encrypted)).toMatchObject({ pageCount: 1, encrypted: true });
      expect(await encryption(encrypted)).toMatchObject({
        capabilities: {
          printhigh: false,
          extract: false,
          modifyother: false,
          modifyannotations: true,
        },
      });
    });

    it('re-encrypts an encrypted input given its password, and needs that password', async () => {
      const source = corpus('encrypted-aes-128-user-password');
      expect(
        await code(
          structure().encrypt(source, {
            algorithm: 'aes-256',
            userPassword: 'n',
            ownerPassword: 'm',
          }),
        ),
      ).toBe('password-required');
      const out = await structure().encrypt(source, {
        algorithm: 'aes-256',
        userPassword: 'new-user',
        ownerPassword: 'new-owner',
        password: 'bench-user',
      });
      expect(await encryption(out, 'new-user')).toMatchObject({ parameters: { R: 6 } });
      expect(await code(loader().open(out, { password: 'bench-user' }))).toBe('wrong-password');
    });

    it('linearises an encrypted file and keeps its encryption', async () => {
      const source = corpus('encrypted-aes-256-user-password');
      const out = await structure().linearize(source, { password: 'bench-user' });
      expect(await pages(out, 'bench-user')).toMatchObject({ pageCount: 1, encrypted: true });
      const r = await runQpdf(await loadQpdfRuntime(), {
        args: ['--check-linearization', '--password=bench-user', '/f.pdf'],
        files: { '/f.pdf': out },
      });
      expect(r.stdout).toContain('no linearization errors');
    });
  });

  it('decrypts every encrypted corpus file qpdf supports, including RC4 and 40-bit inputs', async () => {
    const entries = manifest.entries.filter((e) => e.file.startsWith('encrypted/'));
    expect(entries.length).toBeGreaterThanOrEqual(10);
    for (const entry of entries) {
      const source = corpus(entry.id);
      const expected = entry.expect ?? {};
      if (expected['errorClass'] === 'unsupported') {
        expect(await code(structure().decrypt(source, 'x')), entry.id).toBe('unsupported-feature');
        expect(await code(loader().open(source)), entry.id).toBe('unsupported-feature');
        continue;
      }
      const user = expected['userPassword'] as string;
      const owner = expected['ownerPassword'] as string;
      for (const password of [user, owner]) {
        const plain = await structure().decrypt(source, password);
        expect(
          await pages(plain),
          `${entry.id} with ${password === owner ? 'owner' : 'user'} password`,
        ).toMatchObject({
          pageCount: expected['pages'],
          encrypted: false,
        });
      }
      if (user !== '') {
        expect(await code(structure().decrypt(source, 'not-it')), entry.id).toBe('wrong-password');
      }
    }
  });

  describe('repair of the damaged corpus', () => {
    // [corpus id, outcome]: a page count means qpdf repairs it to a file with that many pages.
    // Every repaired file is also rewritten with a header at byte 0 and re-checked.
    const REPAIRED: readonly (readonly [string, number])[] = [
      ['damaged-bad-startxref', 3],
      ['damaged-broken-prev-chain', 3],
      ['damaged-corrupt-flate-stream', 3],
      ['damaged-decompression-bomb', 3],
      ['damaged-duplicate-object-numbers', 3],
      // PDFium cannot open this one (P0-03 §4); qpdf can, which is why repair is the fallback.
      ['damaged-garbage-before-header', 3],
      ['damaged-no-xref-table', 3],
      // No trailer at all: qpdf's rewrite lacks /Size, which the adapter adds (src/trailer.ts).
      ['damaged-objects-only-no-structure', 3],
      ['damaged-stream-length-wrong', 3],
      ['damaged-truncated-no-eof', 3],
      ['damaged-xref-offsets-shifted', 3],
      // Repaired, but not to the truth: the dangling page is dropped (truth: 3)…
      ['damaged-missing-page-object', 2],
      // …and the too deeply nested page is ignored (qpdf's parser-max-nesting limit; truth: 3).
      ['damaged-deep-nesting', 2],
      // The wrong /Count is corrected from the page tree.
      ['damaged-page-count-wrong', 3],
      ['damaged-zero-pages', 0],
    ];
    const FAILS: readonly (readonly [string, EngineErrorCode])[] = [
      ['damaged-no-header', 'damaged-file'],
      ['damaged-page-tree-cycle', 'damaged-file'],
      ['damaged-trailer-root-missing-object', 'damaged-file'],
      ['damaged-truncated-half', 'damaged-file'],
      ['damaged-xref-stream-bad-w', 'damaged-file'],
      ['damaged-empty-file', 'not-a-pdf'],
      ['damaged-not-a-pdf-html', 'not-a-pdf'],
      ['damaged-not-a-pdf-zip', 'not-a-pdf'],
    ];

    it('covers every damaged corpus file', () => {
      const listed = new Set([...REPAIRED, ...FAILS].map(([id]) => id));
      const damaged = manifest.entries
        .filter((e) => e.file.startsWith('damaged/'))
        .map((e) => e.id);
      expect([...listed].sort()).toEqual(damaged.sort());
    });

    for (const [id, expectedPages] of REPAIRED) {
      it(`repairs ${id}`, async () => {
        const result = await structure().repair(corpus(id));
        expect(new TextDecoder().decode(result.bytes.subarray(0, 5))).toBe('%PDF-');
        expect((await pages(result.bytes)).pageCount).toBe(expectedPages);
        expect(result.issues.every((i) => !i.message.includes('/in.pdf'))).toBe(true);
        // A rewritten file opens without reconstruction.
        const reopened = await structure().repair(result.bytes);
        expect(reopened.issues.filter((i) => /damaged|reconstruct/i.test(i.message))).toEqual([]);
      });
    }

    it('reports that garbage-before-header needed fixing, and checks clean afterwards', async () => {
      const source = corpus('damaged-garbage-before-header');
      const before = await structure().check(source);
      expect(before.issues.length).toBeGreaterThan(0);
      const result = await structure().repair(source);
      expect(result.changed).toBe(true);
      expect(await structure().check(result.bytes)).toEqual({ ok: true, issues: [] });
    });

    it('keeps the corrupt content stream of corrupt-flate-stream, and check still reports it', async () => {
      const result = await structure().repair(corpus('damaged-corrupt-flate-stream'));
      const report = await structure().check(result.bytes);
      expect(report.ok).toBe(false);
      expect(report.issues.some((i) => i.severity === 'error')).toBe(true);
    });

    for (const [id, expected] of FAILS) {
      it(`rejects ${id} with ${expected}, and check reports it`, async () => {
        const source = corpus(id);
        expect(await code(structure().repair(source))).toBe(expected);
        if (expected === 'not-a-pdf') {
          expect(await code(structure().check(source))).toBe('not-a-pdf');
        } else {
          const report = await structure().check(source);
          expect(report.ok).toBe(false);
          expect(report.issues.some((i) => i.severity === 'error')).toBe(true);
        }
      });
    }
  });
});
