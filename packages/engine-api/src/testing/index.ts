/**
 * Test doubles for engines. Test-only: never import from product code.
 * `fakeCorpusDocuments` reads the benchmark corpus from disk (Node only); the fake engine itself
 * runs anywhere.
 */
export {
  createFakeEngine,
  serializeFakeDocument,
  sha256Hex,
  type FakeDocument,
  type FakeEngineOptions,
  type FakePage,
} from './fake-engine';
export { fakeCorpusDocuments } from './fake-corpus';
