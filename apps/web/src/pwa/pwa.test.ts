import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PRECACHE_CACHE_PREFIX,
  PRECACHE_PREFIX,
  SW_MESSAGE,
  SW_SCOPE,
  SW_TRUSTED_TYPES_POLICY,
  SW_URL,
} from './config.ts';

describe('PWA settings', () => {
  it('names the Workbox precache so clear-all keeps it (ADR-0004 §6)', () => {
    expect(PRECACHE_CACHE_PREFIX).toBe(PRECACHE_PREFIX);
  });

  it('the inline registration script uses the same URL, scope, policy and message as config.ts', () => {
    const boot = readFileSync(join(import.meta.dirname, '..', 'site', 'pwa-boot.js'), 'utf8');
    expect(boot).toContain(`'${SW_URL}'`);
    expect(boot).toContain(`scope: '${SW_SCOPE}'`);
    expect(boot).toContain(`'${SW_TRUSTED_TYPES_POLICY}'`);
    expect(boot).toContain(`'${SW_MESSAGE.cacheUrls}'`);
  });
});
