import { describe, expect, it } from 'vitest';
import type { EncryptionAlgorithm } from '../roles';
import { FIXTURES, readFixture } from './fixtures';
import { role, withOpen, type ContractContext } from './context';
import { abortedSignal, expectEngineError } from './helpers';

const ALL_ALGORITHMS: readonly EncryptionAlgorithm[] = ['aes-256', 'aes-128', 'rc4-128'];

export function describeStructureContract(ctx: ContractContext): void {
  describe('structure', () => {
    const structure = () => role(ctx.engine(), 'structure');
    const open = (bytes: Uint8Array, password?: string) =>
      withOpen(ctx.verifier(), bytes, (h) => Promise.resolve(h), password);

    it('reports a clean file as ok, with no errors', async () => {
      const report = await structure().check(await readFixture(FIXTURES.report));
      expect(report.ok).toBe(true);
      expect(report.issues.filter((i) => i.severity === 'error')).toEqual([]);
    });

    it('reports a damaged file without throwing, and never as clean', async () => {
      const report = await structure().check(await readFixture(FIXTURES.damaged));
      expect(report.ok && report.issues.length === 0).toBe(false);
    });

    it('rejects a file that is not a PDF with not-a-pdf', async () => {
      await expectEngineError(structure().check(await readFixture(FIXTURES.notPdf)), 'not-a-pdf');
    });

    it('encrypts with every algorithm it lists, so the result needs the password', async () => {
      const source = await readFixture(FIXTURES.report);
      expect(structure().capabilities.encryptionAlgorithms.length).toBeGreaterThan(0);
      for (const algorithm of structure().capabilities.encryptionAlgorithms) {
        const out = await structure().encrypt(source, {
          algorithm,
          userPassword: 'contract-user',
          ownerPassword: 'contract-owner',
        });
        await expectEngineError(open(out), 'password-required');
        expect(await open(out, 'contract-user')).toMatchObject({ pageCount: 1, encrypted: true });
        expect(await open(out, 'contract-owner')).toMatchObject({ pageCount: 1, encrypted: true });
      }
    });

    it('rejects an algorithm it does not list with unsupported-feature', async () => {
      const unsupported = ALL_ALGORITHMS.find(
        (a) => !structure().capabilities.encryptionAlgorithms.includes(a),
      );
      if (unsupported === undefined) return;
      await expectEngineError(
        structure().encrypt(await readFixture(FIXTURES.report), {
          algorithm: unsupported,
          userPassword: 'u',
          ownerPassword: 'o',
        }),
        'unsupported-feature',
      );
    });

    it('decrypts with the user password and rejects a wrong one', async () => {
      const source = await readFixture(FIXTURES.encrypted);
      const out = await structure().decrypt(source, FIXTURES.encrypted.encrypted.userPassword);
      expect(await open(out)).toMatchObject({ pageCount: 1, encrypted: false });
      await expectEngineError(structure().decrypt(source, 'not-the-password'), 'wrong-password');
    });

    it('linearises without changing the pages, when it supports it', async () => {
      if (!structure().capabilities.linearize) return;
      const out = await structure().linearize(await readFixture(FIXTURES.mixedSizes));
      expect((await open(out)).pageCount).toBe(FIXTURES.mixedSizes.pages);
      expect((await structure().check(out)).ok).toBe(true);
    });

    it('repairs a damaged file into one that opens and checks clean, when it supports it', async () => {
      if (!structure().capabilities.repair) return;
      const result = await structure().repair(await readFixture(FIXTURES.damaged));
      expect((await open(result.bytes)).pageCount).toBe(FIXTURES.damaged.pages);
      expect((await structure().check(result.bytes)).ok).toBe(true);
      const clean = await structure().repair(await readFixture(FIXTURES.report));
      expect((await open(clean.bytes)).pageCount).toBe(1);
    });

    it('honours an aborted signal in every operation', async () => {
      const source = await readFixture(FIXTURES.report);
      const signal = abortedSignal();
      await expectEngineError(structure().check(source, { signal }), 'aborted');
      await expectEngineError(
        structure().encrypt(source, {
          algorithm: 'aes-256',
          userPassword: 'u',
          ownerPassword: 'o',
          signal,
        }),
        ['aborted', 'unsupported-feature'],
      );
      await expectEngineError(structure().decrypt(source, 'x', { signal }), 'aborted');
      await expectEngineError(structure().linearize(source, { signal }), 'aborted');
      await expectEngineError(structure().repair(source, { signal }), 'aborted');
    });

    it('does not modify its input', async () => {
      const source = await readFixture(FIXTURES.report);
      const copy = source.slice();
      await structure().check(source);
      await structure().repair(source);
      expect(source).toEqual(copy);
    });
  });
}
