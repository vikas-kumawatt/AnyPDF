import { expect } from 'vitest';
import type { EngineAdapter, RoleImplementations, RoleKey } from '../engine';
import type { PdfHandle } from '../roles';
import { FIXTURES, readFixture, type CorpusFixture } from './fixtures';

/** Roles that have a contract suite today. */
export const CONTRACT_ROLES = ['loader', 'renderer', 'text', 'assembler', 'structure'] as const;
export type ContractRole = (typeof CONTRACT_ROLES)[number];

export interface EngineContractSubject {
  /** Shown in test names. */
  readonly name: string;
  /** Roles the adapter claims. The suite runs the contract of each and checks the adapter provides them. */
  readonly roles: readonly ContractRole[];
  /** Creates a fresh adapter. Called once per suite; disposed after it. */
  readonly create: () => Promise<EngineAdapter>;
  /**
   * An engine with a `loader` that opens what the subject writes (assembler and structure outputs),
   * e.g. the PDFium adapter for qpdf. Default: the subject itself. Disposed after the suite.
   */
  readonly verifier?: () => Promise<EngineAdapter>;
  /** Highest character error rate allowed on the text fixture. Default 0.05. */
  readonly maxTextErrorRate?: number;
}

/** Live state shared by the role suites. Only valid inside tests (after `beforeAll`). */
export interface ContractContext {
  readonly subject: EngineContractSubject;
  engine(): EngineAdapter;
  verifier(): EngineAdapter;
}

export function role<R extends RoleKey>(adapter: EngineAdapter, key: R): RoleImplementations[R] {
  const implementation = adapter.roles[key];
  expect(implementation, `${adapter.info.id} does not provide the "${key}" role`).toBeDefined();
  return implementation as RoleImplementations[R];
}

/** Opens a fixture with an engine's loader and runs `body`, always closing the handle. */
export async function withOpen<T>(
  adapter: EngineAdapter,
  fixture: CorpusFixture | Uint8Array,
  body: (handle: PdfHandle) => Promise<T>,
  password?: string,
): Promise<T> {
  const loader = role(adapter, 'loader');
  const bytes = fixture instanceof Uint8Array ? fixture : await readFixture(fixture);
  const handle = await loader.open(bytes, password === undefined ? {} : { password });
  try {
    return await body(handle);
  } finally {
    await loader.close(handle);
  }
}

export { FIXTURES };
