/**
 * @anypdf/engine-qpdf: the qpdf adapter (P1-12). Fills the `structure` role (check, AES encrypt,
 * decrypt, linearise, repair) and a structural `loader` (page count, sizes, rotation, encryption).
 * The qpdf module itself comes from the engine pack; see README.md.
 */
export { createQpdfEngine, QPDF_VERSION, type QpdfEngineOptions } from './engine';
export type { QpdfModule, QpdfModuleFactory, QpdfModuleOptions, QpdfRuntime } from './runtime';
