/**
 * The engine contract suite (architecture §4.2: "Tests run the same contract suite against every
 * engine that implements a capability"). Test-only: it imports vitest and reads the benchmark
 * corpus from disk. Never import it from product code.
 *
 * Use from an adapter package's test file:
 *
 * ```ts
 * import { describeEngineContract } from '@anypdf/engine-api/contract';
 * describeEngineContract({
 *   name: 'pdfium',
 *   roles: ['loader', 'renderer', 'text'],
 *   create: () => createPdfiumEngine(),
 * });
 * ```
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineAdapter } from '../engine';
import { describeAssemblerContract } from './assembler.contract';
import type { ContractContext, ContractRole, EngineContractSubject } from './context';
import { describeLoaderContract } from './loader.contract';
import { describeRendererContract } from './renderer.contract';
import { describeStructureContract } from './structure.contract';
import { describeTextContract } from './text.contract';

const ROLE_SUITES: Record<ContractRole, (ctx: ContractContext) => void> = {
  loader: describeLoaderContract,
  renderer: describeRendererContract,
  text: describeTextContract,
  assembler: describeAssemblerContract,
  structure: describeStructureContract,
};

export function describeEngineContract(subject: EngineContractSubject): void {
  describe(`engine contract: ${subject.name}`, () => {
    let engine: EngineAdapter | undefined;
    let verifier: EngineAdapter | undefined;

    beforeAll(async () => {
      engine = await subject.create();
      verifier = subject.verifier === undefined ? engine : await subject.verifier();
    });

    afterAll(async () => {
      if (verifier !== undefined && verifier !== engine) await verifier.dispose();
      await engine?.dispose();
    });

    const ctx: ContractContext = {
      subject,
      engine: () => {
        if (engine === undefined) throw new Error('The engine is only available inside tests.');
        return engine;
      },
      verifier: () => {
        if (verifier === undefined) throw new Error('The verifier is only available inside tests.');
        return verifier;
      },
    };

    it('provides every role it claims, with capabilities', () => {
      for (const key of subject.roles) {
        const implementation = ctx.engine().roles[key];
        expect(implementation, `missing role "${key}"`).toBeDefined();
        expect(implementation?.capabilities, `role "${key}" has no capabilities`).toBeDefined();
      }
      expect(ctx.engine().info.id).not.toBe('');
      if (subject.roles.some((r) => r === 'assembler' || r === 'structure')) {
        expect(ctx.verifier().roles.loader, 'the verifier needs a loader').toBeDefined();
      }
    });

    for (const key of subject.roles) ROLE_SUITES[key](ctx);
  });
}

export { CONTRACT_ROLES, type ContractRole, type EngineContractSubject } from './context';
export {
  FIXTURES,
  readFixture,
  readTruthText,
  type CorpusFixture,
  type FixtureName,
} from './fixtures';
export { characterErrorRate, expectEngineError, normaliseText } from './helpers';
