import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WORKER_POLICY_NAME,
  checkWorkerUrl,
  resetWorkerPolicyForTests,
  trustedWorkerUrl,
} from './trusted-types';

beforeEach(() => {
  vi.stubGlobal('location', { href: 'https://anypdf.example/en/viewer/' });
  resetWorkerPolicyForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetWorkerPolicyForTests();
});

describe('worker URLs', () => {
  it('accepts same-origin URLs, resolved against the page', () => {
    expect(checkWorkerUrl('/_astro/pdfium.worker.abc.js')).toBe(
      'https://anypdf.example/_astro/pdfium.worker.abc.js',
    );
    expect(checkWorkerUrl('w.js')).toBe('https://anypdf.example/en/viewer/w.js');
  });

  it.each([
    'https://evil.example/w.js',
    '//evil.example/w.js',
    'blob:https://anypdf.example/1234',
    'data:text/javascript,1',
    'javascript:1',
  ])('refuses %s', (url) => {
    expect(() => checkWorkerUrl(url)).toThrow(TypeError);
    expect(() => trustedWorkerUrl(url)).toThrow(TypeError);
  });

  it('goes through one Trusted Types policy where the API exists', () => {
    const createPolicy = vi.fn(
      (_name: string, rules: { createScriptURL: (s: string) => string }) => ({
        createScriptURL: (s: string) => ({ trusted: rules.createScriptURL(s) }),
      }),
    );
    vi.stubGlobal('trustedTypes', { createPolicy });
    expect(trustedWorkerUrl('/a.js')).toEqual({ trusted: 'https://anypdf.example/a.js' });
    expect(trustedWorkerUrl('/b.js')).toEqual({ trusted: 'https://anypdf.example/b.js' });
    expect(createPolicy).toHaveBeenCalledTimes(1);
    expect(createPolicy.mock.calls[0]?.[0]).toBe(WORKER_POLICY_NAME);
    expect(() => trustedWorkerUrl('https://evil.example/w.js')).toThrow(TypeError);
  });
});
