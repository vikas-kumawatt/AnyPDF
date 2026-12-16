/** `virtual:anypdf/engines` (scripts/lib/engines.ts): URLs of the engines served under /engines/. */
declare module 'virtual:anypdf/engines' {
  export interface ServedEngine {
    readonly version: string;
    /** Content-hashed URL of the JS glue (an ES module loaded by the worker). */
    readonly glue: string;
    /** Content-hashed URL of the `.wasm`. */
    readonly wasm: string;
    /** Licence files shipped with the engine. */
    readonly licences: readonly string[];
  }
  export const engines: { readonly pdfium: ServedEngine };
}
