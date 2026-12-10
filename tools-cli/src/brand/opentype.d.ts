// Minimal types for the parts of opentype.js 2.0 that generate-brand.mjs uses (the package ships
// no type declarations, and @types/opentype.js describes 1.x without variable-font options).
declare module 'opentype.js' {
  export interface BoundingBox {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }
  export interface Path {
    getBoundingBox(): BoundingBox;
    toPathData(decimalPlaces?: number): string;
  }
  export interface RenderOptions {
    kerning?: boolean;
    variation?: Record<string, number>;
  }
  type LocalizedNames = Partial<Record<string, Record<string, string> | undefined>>;
  export interface Font {
    unitsPerEm: number;
    names: { windows?: LocalizedNames; macintosh?: LocalizedNames } & LocalizedNames;
    getPath(text: string, x: number, y: number, fontSize: number, options?: RenderOptions): Path;
  }
  const opentype: { parse(buffer: ArrayBuffer): Font };
  export default opentype;
}
