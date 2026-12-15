/**
 * Turns src/site/theme-boot.js into the text inlined in <head> (P1-02): block comments and
 * indentation removed, so every page carries the same bytes and the CSP needs one hash. Pure, so
 * src/site/theme.ts (through Vite's ?raw) and scripts/size.ts (from disk) derive the same text.
 */
export function inlineBootScript(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s+/gm, '')
    .trim();
}
