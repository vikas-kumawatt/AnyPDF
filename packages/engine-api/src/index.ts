/**
 * @anypdf/engine-api: engine capability interfaces, shared types, typed errors and the lazy
 * EngineRegistry (architecture §4.2, P1-09). No engine code lives here.
 *
 * Test-only entry points (never import them from product code):
 * - `@anypdf/engine-api/contract`: the contract suite every adapter runs against itself.
 * - `@anypdf/engine-api/testing`: an in-memory fake engine that passes the suite.
 */
export * from './abort';
export * from './engine';
export * from './errors';
export * from './registry';
export * from './roles';
export * from './types';
