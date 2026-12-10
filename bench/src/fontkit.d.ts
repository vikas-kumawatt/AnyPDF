/** fontkit 3 ships no type declarations; gen/font.ts describes the parts it uses. */
declare module 'fontkit' {
  export function create(buffer: Uint8Array): unknown;
}
