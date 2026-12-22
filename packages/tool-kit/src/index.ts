/**
 * @anypdf/tool-kit: the tool framework (P1-13, architecture §6.1). Main-thread entry, no React and
 * no engines: safe in Astro pages and islands. Worker side: `@anypdf/tool-kit/worker`. React parts
 * (options form, presets, result panel): `@anypdf/tool-kit/react`. Guide: packages/tool-kit/README.md.
 */
export * from './batch';
export * from './catalogue';
export * from './downloads';
export * from './handoff';
export * from './manifest';
export * from './naming';
export * from './options';
export * from './presets';
export * from './passwords';
export * from './runner';
export type { SpillStore, ToolInput, ToolJobResult, ToolOutputData, ToolWarning } from './worker';
export type { ZipEntry } from './zip';
