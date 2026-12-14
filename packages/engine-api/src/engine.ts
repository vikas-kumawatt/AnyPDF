/**
 * An engine adapter: one engine (PDFium, pdf-lib, qpdf, …) and the roles it fills.
 */
import type {
  Assembler,
  Converter,
  ImageCodec,
  Loader,
  OcrEngine,
  Renderer,
  StructureOps,
  TextExtractor,
} from './roles';

/** The interface behind each role key. Adding a role means adding a key here. */
export interface RoleImplementations {
  loader: Loader;
  renderer: Renderer;
  text: TextExtractor;
  assembler: Assembler;
  structure: StructureOps;
  ocr: OcrEngine;
  converter: Converter;
  codec: ImageCodec;
}

export type RoleKey = keyof RoleImplementations;

export const ROLE_KEYS = [
  'loader',
  'renderer',
  'text',
  'assembler',
  'structure',
  'ocr',
  'converter',
  'codec',
] as const satisfies readonly RoleKey[];

export interface EngineInfo {
  /** Stable id, e.g. `pdfium`, `pdflib`, `qpdf`. Matches the registry descriptor id. */
  readonly id: string;
  /** Upstream library and version, e.g. `@embedpdf/engine-runtime-wasm32 3.6.0`, for diagnostics. */
  readonly version: string;
  /** SPDX expression of what the adapter ships (ADR-0003). Informational; the gate is `pnpm run licenses`. */
  readonly licence: string;
}

export interface EngineAdapter {
  readonly info: EngineInfo;
  /** The roles this engine fills. Roles of one adapter share its open handles. */
  readonly roles: Readonly<Partial<RoleImplementations>>;
  /** Frees the engine (WASM instance, fonts). Open handles become invalid. */
  dispose(): Promise<void>;
}
