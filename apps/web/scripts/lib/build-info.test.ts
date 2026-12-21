import { describe, expect, it } from 'vitest';
import { commitFrom, readBuildInfo } from './build-info.ts';

const fail = (): string => {
  throw new Error('no git');
};

describe('build info', () => {
  it('prefers the host variable, shortened to 12 characters', () => {
    const sha = 'ABCDEF0123456789abcdef0123456789abcdef01';
    expect(commitFrom({ CF_PAGES_COMMIT_SHA: sha }, fail)).toBe('abcdef012345');
    expect(commitFrom({ GITHUB_SHA: sha.toLowerCase() }, fail)).toBe('abcdef012345');
  });

  it('falls back to git, then to unknown', () => {
    expect(commitFrom({}, () => '0123456789abcdef0123\n')).toBe('0123456789ab');
    expect(commitFrom({ GITHUB_SHA: 'not a sha' }, fail)).toBe('unknown');
    expect(commitFrom({}, () => 'fatal: not a git repository')).toBe('unknown');
  });

  it('reads the version from the web package', () => {
    expect(readBuildInfo().version).toMatch(/^\d+\.\d+\.\d+/);
  });
});
