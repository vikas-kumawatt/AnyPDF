import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addSources, cspHash, findInline } from './csp.ts';

describe('findInline', () => {
  it('finds executable inline scripts and skips src and JSON data blocks', () => {
    const html = [
      '<script>a()</script>',
      '<script type="module">b()</script>',
      '<script src="/x.js"></script>',
      '<script type="application/ld+json">{"@type":"FAQPage"}</script>',
      '<script type="importmap">{}</script>',
    ].join('');
    expect(findInline(html).scripts).toEqual(['a()', 'b()', '{}']);
  });

  it('finds inline <style> bodies', () => {
    expect(findInline('<style>astro-island{display:contents}</style>').styles).toEqual([
      'astro-island{display:contents}',
    ]);
  });

  it('flags style attributes on tags but not the text "style=" in scripts or content', () => {
    const html =
      '<p>style="x" in text</p><script>el.setAttribute("a"," style=1")</script><div class="a" style="color:red">x</div>';
    expect(findInline(html).styleAttributes).toEqual(['<div class="a" style="color:red">']);
  });
});

describe('cspHash', () => {
  it('is the base64 sha256 of the exact body', () => {
    const body = 'console.log(1)';
    const expected = createHash('sha256').update(body).digest('base64');
    expect(cspHash(body)).toBe(`'sha256-${expected}'`);
  });
});

describe('addSources', () => {
  const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'";

  it('appends sorted, de-duplicated sources to one directive', () => {
    expect(addSources(csp, 'script-src', ["'sha256-b'", "'sha256-a'", "'sha256-b'"])).toBe(
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-a' 'sha256-b'; style-src 'self'",
    );
  });

  it('is idempotent', () => {
    const once = addSources(csp, 'style-src', ["'sha256-a'"]);
    expect(addSources(once, 'style-src', ["'sha256-a'"])).toBe(once);
  });

  it('refuses unsafe-inline and missing directives', () => {
    expect(() => addSources(csp, 'script-src', ["'unsafe-inline'"])).toThrow(/unsafe-inline/);
    expect(() => addSources(csp, 'font-src', ["'sha256-a'"])).toThrow(/no font-src/);
  });
});
