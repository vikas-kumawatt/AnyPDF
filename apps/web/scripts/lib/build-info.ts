import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/**
 * What the diagnostics panel reports about the build (P1-23): the app's version from
 * apps/web/package.json and the commit it was built from. Compiled into the client bundle as
 * `__ANYPDF_BUILD__` (astro.config.ts `vite.define`; declared in src/features/diagnostics/build.d.ts).
 *
 * The commit comes from the host's variable when it sets one (Cloudflare Pages `CF_PAGES_COMMIT_SHA`,
 * GitHub Actions `GITHUB_SHA`), else from `git rev-parse`, else `unknown` (a build from a tarball).
 */
export interface BuildInfo {
  readonly version: string;
  /** 12 hex characters, or `unknown`. */
  readonly commit: string;
}

const COMMIT = /^[0-9a-f]{7,40}$/;

export function commitFrom(
  env: Readonly<Record<string, string | undefined>>,
  git: () => string,
): string {
  const candidates = [env['CF_PAGES_COMMIT_SHA'], env['GITHUB_SHA']];
  for (const value of candidates) {
    const sha = value?.trim().toLowerCase();
    if (sha !== undefined && COMMIT.test(sha)) return sha.slice(0, 12);
  }
  try {
    const sha = git().trim().toLowerCase();
    return COMMIT.test(sha) ? sha.slice(0, 12) : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function readBuildInfo(): BuildInfo {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    version?: unknown;
  };
  return {
    version: typeof pkg.version === 'string' ? pkg.version : '0.0.0',
    commit: commitFrom(process.env, () =>
      execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: new URL('../..', import.meta.url),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    ),
  };
}
