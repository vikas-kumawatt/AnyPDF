import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { headersFor, parseHeaders, patternToRegExp } from './headers.ts';

const SAMPLE = `
# comment
/*
  X-A: one
  Cache-Control: no-cache

/_astro/*
  ! Cache-Control
  Cache-Control: immutable

/:locale/workspace/*
  X-Robots-Tag: noindex

/*.wasm
  Cache-Control: extra

https://:project.pages.dev/*
  X-Robots-Tag: noindex
`;

describe('_headers reader', () => {
  const rules = parseHeaders(SAMPLE);

  it('applies /* everywhere', () => {
    expect(headersFor(rules, '/en/').get('x-a')).toBe('one');
  });

  it('detaches with ! before setting', () => {
    expect(headersFor(rules, '/_astro/a.js').get('cache-control')).toBe('immutable');
  });

  it('joins values set by two matching rules', () => {
    expect(headersFor(rules, '/a.wasm').get('cache-control')).toBe('no-cache, extra');
  });

  it('matches :placeholders as one segment and * as zero or more characters', () => {
    expect(headersFor(rules, '/en/workspace/').get('x-robots-tag')).toBe('noindex');
    expect(headersFor(rules, '/zh-hans/workspace/').get('x-robots-tag')).toBe('noindex');
    expect(headersFor(rules, '/en/merge-pdf/').has('x-robots-tag')).toBe(false);
    expect(patternToRegExp('/:locale/workspace/*').test('/a/b/workspace/')).toBe(false);
  });

  it('skips absolute-URL rules locally', () => {
    expect(headersFor(rules, '/x/').has('x-robots-tag')).toBe(false);
  });
});

describe('apps/web/public/_headers', () => {
  const text = readFileSync(join(import.meta.dirname, '..', '..', 'public', '_headers'), 'utf8');
  const rules = parseHeaders(text);

  it('stays within the Cloudflare limits (100 rules, 2,000 characters a line)', () => {
    expect(rules.length).toBeLessThanOrEqual(100);
    for (const line of text.split('\n')) expect(line.length).toBeLessThanOrEqual(2000);
  });

  it('sets each security header exactly once on a public page and marks app routes noindex', () => {
    const page = headersFor(rules, '/en/merge-pdf/');
    const csp = page.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain(', ');
    expect(page.get('cross-origin-embedder-policy')).toBe('require-corp');
    expect(page.has('x-robots-tag')).toBe(false);
    for (const route of ['workspace', 'viewer', 'workflows', 'settings']) {
      expect(headersFor(rules, `/en/${route}/`).get('x-robots-tag')).toBe('noindex');
    }
  });
});
